// Scale dashboard server: receives weigh-ins, files them under the right person,
// stores them locally, and serves the dashboard. No internet access needed (charts are bundled).
// Requires Node.js 18+ (no npm packages).

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const CFG_FILE = fs.existsSync(path.join(ROOT, 'config.json')) ? 'config.json' : 'config.example.json';
if (CFG_FILE !== 'config.json') console.warn('No config.json found: using config.example.json. Copy it to config.json and edit your people.');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, CFG_FILE), 'utf8'));
// Default: %LOCALAPPDATA%\\scale-data on Windows (writable even with Controlled Folder Access on), else ./data
const DATA_DIR = process.env.SCALE_DATA_DIR || cfg.dataDir ||
  (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'scale-data') : path.join(ROOT, 'data'));
const PORT = Number(process.env.SCALE_PORT || cfg.port || 8787);
const HOST = cfg.host || '0.0.0.0';
const KG_TO_LB = 2.2046226218;

fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, 'readings.json');
const RAW_LOG = path.join(DATA_DIR, 'raw-log.jsonl');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return { users: {} }; }
}
function saveSettings(st) {
  const tmp = SETTINGS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(st, null, 1));
  fs.renameSync(tmp, SETTINGS_FILE);
}

// ---------- storage ----------
function loadDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { readings: [] }; }
}
let db = loadDb();
function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, DB_FILE);
}
const byTime = (a, b) => new Date(a.time) - new Date(b.time);

// ---------- parsing (tolerant of different field names) ----------
function flatten(obj, prefix = '', out = {}) {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix] = obj;
  }
  return out;
}
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
function pickNum(flat, candidates) {
  for (const c of candidates) {
    for (const [k, v] of Object.entries(flat)) {
      if (norm(k.split('.').pop()) === c && v !== null && v !== '' && !isNaN(Number(v))) return Number(v);
    }
  }
  return null;
}
function pickStr(flat, candidates) {
  for (const c of candidates) {
    for (const [k, v] of Object.entries(flat)) {
      if (norm(k.split('.').pop()) === c && v !== null && v !== '') return String(v);
    }
  }
  return null;
}
const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const massToLb = v => (v == null ? null : cfg.incomingWeightUnit === 'lb' ? v : v * KG_TO_LB);

function parsePayload(body) {
  const flat = flatten(body);
  let weightLb = pickNum(flat, ['weightlb', 'weightlbs', 'weightpounds']);
  if (weightLb == null) {
    const kg = pickNum(flat, ['weightkg']);
    if (kg != null) weightLb = kg * KG_TO_LB;
  }
  if (weightLb == null) weightLb = massToLb(pickNum(flat, ['weight', 'mass', 'bodyweight']));

  const r = {
    weightLb: round(weightLb, 1),
    bodyFatPct: pickNum(flat, ['bodyfatpercent', 'bodyfatpercentage', 'bodyfat', 'fatpercent', 'fatpercentage', 'fatratio', 'bodyfatrate', 'fat']),
    waterPct: pickNum(flat, ['waterpercent', 'waterpercentage', 'bodywaterpercent', 'bodywater', 'water', 'hydration']),
    musclePct: pickNum(flat, ['musclepercent', 'musclepercentage', 'musclerate']),
    muscleMassLb: round(massToLb(pickNum(flat, ['musclemass', 'musclemasskg', 'muscle', 'skeletalmuscle', 'skeletalmusclemass'])), 1),
    boneMassLb: round(massToLb(pickNum(flat, ['bonemass', 'bonemasskg', 'bone'])), 1),
    visceralFat: pickNum(flat, ['visceralfat', 'visceralfatrating', 'visceral', 'visceralfatlevel']),
    bmr: pickNum(flat, ['bmr', 'basalmetabolicrate', 'metabolicrate']),
    skeletalMusclePct: pickNum(flat, ['skeletalmusclepercent', 'skeletalmusclepercentage', 'skeletalmusclerate']),
    metabolicAge: pickNum(flat, ['metabolicage', 'bodyage']),
    physiqueRating: pickNum(flat, ['physiquerating', 'bodyshape']),
    impedance: pickNum(flat, ['impedance', 'impedance50', 'impedancelow', 'resistance', 'imp']),
    seg: (() => {
      const g = {};
      for (const [k, name] of [['la', 'leftarm'], ['ra', 'rightarm'], ['ll', 'leftleg'], ['rl', 'rightleg'], ['tr', 'trunk']]) {
        for (const f of ['20', '100']) {
          const v = pickNum(flat, [`impedance${name}${f}khz`]);
          if (v != null && v > 0 && v < 6553) g[`${k}${f}`] = v;
        }
      }
      return Object.keys(g).length ? g : null;
    })(),
    hintUser: pickStr(flat, ['user', 'userid', 'username', 'profile', 'person']),
    time: pickStr(flat, ['timestamp', 'time', 'datetime', 'measuredat', 'date']),
  };
  return r;
}

// ---------- who stepped on? ----------
function referenceLb(user) {
  const mine = db.readings.filter(x => x.user === user.id).sort(byTime).slice(-(cfg.referenceReadings || 5));
  if (mine.length) return mine.reduce((s, x) => s + x.weightLb, 0) / mine.length;
  return user.seedLb || null;
}
function assignUser(weightLb, hint) {
  if (hint) {
    const h = norm(hint);
    const u = cfg.users.find(u => norm(u.id) === h || norm(u.name) === h);
    if (u) return { user: u.id, how: 'hint' };
  }
  const refs = cfg.users.map(u => ({ id: u.id, ref: referenceLb(u) })).filter(x => x.ref != null);
  if (!refs.length) return { user: null, how: 'no reference weights yet' };
  refs.sort((a, b) => Math.abs(weightLb - a.ref) - Math.abs(weightLb - b.ref));
  const best = refs[0];
  if (Math.abs(weightLb - best.ref) > (cfg.maxDeviationLb || 15)) return { user: null, how: 'not close to anyone' };
  return { user: best.id, how: 'auto' };
}

// ---------- body fat fallback (only if the scale sends impedance but no body fat) ----------
// Sun et al. 2003 fat-free mass equations (height cm, weight kg, resistance ohms). Approximate.
function estimateFatPct(user, weightLb, impedance) {
  if (!user || !impedance || !weightLb) return null;
  const hCm = user.heightIn * 2.54, wKg = weightLb / KG_TO_LB, r = impedance;
  const ffm = user.sex === 'male'
    ? -10.68 + 0.65 * (hCm * hCm) / r + 0.26 * wKg + 0.02 * r
    : -9.53 + 0.69 * (hCm * hCm) / r + 0.17 * wKg + 0.02 * r;
  const pct = ((wKg - ffm) / wKg) * 100;
  return pct > 2 && pct < 70 ? round(pct, 1) : null;
}
// ---------- people: household from config.json + one reusable guest ----------
const GUEST_ID = 'guest';
const OWNER_ID = cfg.scaleOwnerId || (cfg.users[0] && cfg.users[0].id); // the scale's registered user
function guestUser() {
  const g = (loadSettings().guest) || {};
  return { id: GUEST_ID, name: g.name || 'Guest', sex: g.sex === 'male' ? 'male' : 'female',
           birthYear: Number(g.birthYear) || 2000, heightIn: Number(g.heightIn) || 66, color: '#7c3aed', guest: true };
}
function allUsers() { return [...cfg.users, guestUser()]; }
function findUser(id) { return allUsers().find(u => u.id === id); }

function fillEstimates(rec) {
  const user = findUser(rec.user);
  if (rec.bodyFatPct == null || rec.fatSource === 'estimated') {
    const est = estimateFatPct(user, rec.weightLb, rec.impedance);
    if (est != null) { rec.bodyFatPct = est; rec.fatSource = 'estimated'; }
    else if (rec.fatSource === 'estimated') { rec.bodyFatPct = null; rec.fatSource = null; }
  }
}

// Fields as the scale / BLE Scale Sync sent them, kept so a reading can be moved
// between people and back without losing anything.
const RAW_FIELDS = ['bodyFatPct', 'fatSource', 'waterPct', 'musclePct', 'muscleMassLb', 'boneMassLb', 'visceralFat',
  'bmr', 'skeletalMusclePct', 'metabolicAge', 'physiqueRating', 'impedance'];
const SCALE_ONLY = ['waterPct', 'musclePct', 'muscleMassLb', 'boneMassLb', 'visceralFat', 'bmr', 'skeletalMusclePct', 'metabolicAge', 'physiqueRating'];

// Work out a reading's numbers for whoever it is filed under:
// - the scale's registered user, when the scale sent its own body composition: use the scale's values;
// - anyone else (second person, guest), or a BMI-guess reading: estimate from the electrode
//   readings with that person's height, sex and age (hand-to-foot impedance = right arm + trunk +
//   right leg, mean of 20 and 100 kHz), and drop values that belonged to another profile.
function recompute(rec) {
  if (!rec.orig) rec.orig = Object.fromEntries(RAW_FIELDS.map(k => [k, rec[k] ?? null]));
  Object.assign(rec, rec.orig);
  delete rec.estimatedFromElectrodes;
  const scaleOwn = rec.orig.skeletalMusclePct != null; // only present when the scale computed its own composition
  const useScale = scaleOwn && rec.user === OWNER_ID;
  if (!useScale && rec.seg) {
    const z = k => (rec.seg[k + '20'] != null && rec.seg[k + '100'] != null) ? (rec.seg[k + '20'] + rec.seg[k + '100']) / 2 : null;
    const parts = [z('ra'), z('tr'), z('rl')];
    if (parts.every(v => v != null)) {
      rec.impedance = round(parts.reduce((a, b) => a + b, 0), 1);
      rec.bodyFatPct = null; rec.fatSource = null;
      for (const k of SCALE_ONLY) rec[k] = null;
      rec.estimatedFromElectrodes = true;
    }
  } else if (scaleOwn && !useScale) {
    // scale's own numbers for another profile and no electrode data: don't show them as this person's
    for (const k of SCALE_ONLY) rec[k] = null;
    rec.bodyFatPct = null; rec.fatSource = null;
  }
  fillEstimates(rec);
}

function ingest(body) {
  const p = parsePayload(body);
  if (!p.weightLb || p.weightLb < 20 || p.weightLb > 600) throw new Error('No usable weight in payload');
  const t = p.time ? new Date(isNaN(Number(p.time)) ? p.time : Number(p.time) * (Number(p.time) < 1e12 ? 1000 : 1)) : new Date();
  const time = isNaN(t) ? new Date().toISOString() : t.toISOString();
  // ignore duplicates (same weight within 2 minutes)
  const dup = db.readings.find(x => Math.abs(new Date(x.time) - new Date(time)) < 120000 && Math.abs(x.weightLb - p.weightLb) < 0.3);
  if (dup) return { duplicate: true, reading: dup };
  const who = assignUser(p.weightLb, p.hintUser);
  const rec = {
    id: crypto.randomUUID(),
    time,
    user: who.user,
    assignedBy: who.how,
    weightLb: p.weightLb,
    bodyFatPct: p.bodyFatPct,
    fatSource: p.bodyFatPct != null ? 'scale' : null,
    waterPct: p.waterPct,
    musclePct: p.musclePct,
    muscleMassLb: p.muscleMassLb,
    boneMassLb: p.boneMassLb,
    visceralFat: p.visceralFat,
    bmr: p.bmr,
    skeletalMusclePct: p.skeletalMusclePct,
    metabolicAge: p.metabolicAge,
    physiqueRating: p.physiqueRating,
    impedance: p.impedance,
    seg: p.seg,
  };
  recompute(rec);
  db.readings.push(rec);
  db.readings.sort(byTime);
  saveDb();
  return { duplicate: false, reading: rec };
}

// ---------- http ----------
function send(res, code, data, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 200000) reject(new Error('too large')); });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}
function parseBody(text) {
  try { return JSON.parse(text); } catch { /* fall through */ }
  // Accept simple key=value or CSV-ish lines as a fallback
  const obj = {};
  for (const part of text.split(/[&\n,]/)) {
    const [k, v] = part.split(/[=:]/);
    if (k && v !== undefined) obj[k.trim()] = v.trim();
  }
  return obj;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'HEAD') { res.writeHead(200); return res.end(); } // BLE Scale Sync health check
  try {
    if (req.method === 'POST' && url.pathname === '/ingest') {
      const text = await readBody(req);
      fs.appendFileSync(RAW_LOG, JSON.stringify({ at: new Date().toISOString(), body: text }) + '\n');
      const result = ingest(parseBody(text));
      const r = result.reading;
      console.log(`${new Date().toLocaleString()}  ${r.weightLb} lb -> ${r.user || 'UNASSIGNED'} (${r.assignedBy})${result.duplicate ? ' [duplicate ignored]' : ''}`);
      return send(res, 200, result);
    }
    if (req.method === 'GET' && url.pathname === '/api/readings') {
      return send(res, 200, { users: allUsers().map(({ id, name, sex, birthYear, heightIn, color, guest }) => ({ id, name, sex, birthYear, heightIn, color, guest: !!guest })), readings: db.readings, settings: loadSettings() });
    }
    if (req.method === 'POST' && url.pathname === '/api/guest') {
      const b = JSON.parse(await readBody(req));
      const h = Number(b.heightIn), y = Number(b.birthYear);
      if (!(h >= 36 && h <= 96)) return send(res, 400, { error: 'height must be 36-96 inches' });
      if (!(y >= 1900 && y <= new Date().getFullYear() - 5)) return send(res, 400, { error: 'check the birth year' });
      const st = loadSettings();
      st.guest = { name: String(b.name || 'Guest').slice(0, 40), heightIn: h, birthYear: y, sex: b.sex === 'male' ? 'male' : 'female' };
      saveSettings(st);
      for (const r of db.readings) if (r.user === GUEST_ID) recompute(r); // profile changed: redo guest numbers
      saveDb();
      return send(res, 200, { ok: true, guest: guestUser() });
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const { user, goalLb, goalFatPct } = JSON.parse(await readBody(req));
      if (!findUser(user)) return send(res, 400, { error: 'unknown user' });
      const num = v => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
      const st = loadSettings();
      st.users = st.users || {};
      st.users[user] = { ...(st.users[user] || {}), goalLb: num(goalLb), goalFatPct: num(goalFatPct) };
      saveSettings(st);
      return send(res, 200, { ok: true, settings: st });
    }
    if (req.method === 'POST' && url.pathname === '/api/assign') {
      const { id, user } = JSON.parse(await readBody(req));
      const rec = db.readings.find(x => x.id === id);
      if (!rec) return send(res, 404, { error: 'not found' });
      if (user !== null && !findUser(user)) return send(res, 400, { error: 'unknown user' });
      rec.user = user; rec.assignedBy = 'manual';
      recompute(rec);
      saveDb();
      return send(res, 200, { ok: true, reading: rec });
    }
    if (req.method === 'POST' && url.pathname === '/api/delete') {
      const { id } = JSON.parse(await readBody(req));
      const before = db.readings.length;
      db.readings = db.readings.filter(x => x.id !== id);
      saveDb();
      return send(res, 200, { ok: true, deleted: before - db.readings.length });
    }
    if (req.method === 'GET' && url.pathname === '/api/last-raw') {
      let lines = [];
      try { lines = fs.readFileSync(RAW_LOG, 'utf8').trim().split('\n').slice(-5); } catch {}
      return send(res, 200, lines.map(l => JSON.parse(l)));
    }
    if (req.method === 'GET' && url.pathname === '/export.csv') {
      const cols = ['time', 'user', 'weightLb', 'bodyFatPct', 'fatSource', 'waterPct', 'musclePct', 'muscleMassLb', 'boneMassLb', 'visceralFat', 'bmr', 'skeletalMusclePct', 'metabolicAge', 'physiqueRating', 'impedance'];
      const csv = [cols.join(',')].concat(db.readings.map(r => cols.map(c => r[c] ?? '').join(','))).join('\n');
      res.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="scale-readings.csv"' });
      return res.end(csv);
    }
    if (req.method === 'GET' && url.pathname === '/chart.js') {
      return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'chart.umd.min.js'), 'utf8'), 'application/javascript');
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error('Error:', e.message);
    send(res, 400, { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Scale dashboard running: http://localhost:${PORT}`);
  console.log(`Data folder: ${DATA_DIR}`);
  console.log(`Send weigh-ins to: POST http://localhost:${PORT}/ingest`);
});
