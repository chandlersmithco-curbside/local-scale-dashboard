// Sends ~90 days of FAKE weigh-ins for both people to the running server, to test
// the dashboard and the auto-assignment. Run the server with a test data folder first:
//   PowerShell:  $env:SCALE_DATA_DIR="C:\scale-data-test"; node server.js
//   then, in a second window:  node tools\seed-fake-data.js
// Delete C:\scale-data-test afterward. Real data in C:\scale-data is untouched.

const PORT = process.env.SCALE_PORT || 8787;
const URL = `http://localhost:${PORT}/ingest`;
const rand = (a, b) => a + Math.random() * (b - a);

const people = [
  { id: 'person-a', startLb: 212, endLb: 204, startFat: 25, endFat: 23, water: 55 },
  { id: 'person-b', startLb: 160, endLb: 156, startFat: 31, endFat: 30, water: 50 },
];

async function send(body) {
  const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

(async () => {
  const days = 90;
  let n = 0;
  for (let d = days; d >= 0; d--) {
    for (const p of people) {
      if (Math.random() < 0.2 && d !== days) continue; // skip some days
      const f = 1 - d / days;
      const lb = p.startLb + (p.endLb - p.startLb) * f + rand(-1.5, 1.5);
      const fat = p.startFat + (p.endFat - p.startFat) * f + rand(-0.6, 0.6);
      const t = new Date(Date.now() - d * 864e5);
      t.setHours(p.id === 'person-a' ? 6 : 7, Math.floor(rand(0, 50)), 0, 0);
      const body = {
        timestamp: t.toISOString(),
        weight: +(lb / 2.2046226218).toFixed(2), // kg, like most scales send
        fat: +fat.toFixed(1),
        water: +(p.water + rand(-1, 1)).toFixed(1),
        muscleMass: +((lb * (1 - fat / 100) * 0.92) / 2.2046226218).toFixed(2),
        impedance: Math.round(rand(430, 520)),
      };
      if (d === days) body.user = p.id; // first reading names the person, the rest are auto-assigned
      await send(body);
      n++;
    }
  }
  // a guest: should land in "needs a person"
  await send({ timestamp: new Date().toISOString(), weight: 54.4 });
  console.log(`Sent ${n + 1} fake weigh-ins (including 1 guest). Open http://localhost:${PORT}`);
})().catch(e => { console.error('Is the server running?', e.message); process.exit(1); });
