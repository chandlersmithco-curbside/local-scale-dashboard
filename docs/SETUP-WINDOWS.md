# Windows setup, step by step

Tested on Windows 11 with an old laptop left closed and plugged in, Node.js LTS, and an
Arboleaf CS10-series 8-electrode scale (it identifies as a "QN-Scale").

## 1. Laptop settings for always-on use
- Settings → System → Power: never sleep when plugged in.
- Control Panel → Power Options → "Choose what closing the lid does": **Do nothing** when plugged in.
- Device Manager → Bluetooth adapter → Power Management: untick "Allow the computer to turn off this device" (if that tab exists).
- Mark your home Wi-Fi as a **Private network** (needed to open the dashboard from a phone).
- Laptop battery care: Lenovo has "Conservation Mode" (caps charge at about 60%); other makers have similar settings.
- Use a USB-C charger that offers 15 V or 20 V (PD, 30 W or more). 5 V/9 V phone chargers often won't run a laptop.

## 2. PowerShell basics
- Run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or `npm` won't run.
- **Controlled Folder Access** (Windows Security → Ransomware protection) can block Node from writing
  to `C:\`. That's why data and BLE Scale Sync live under `%LOCALAPPDATA%`.

## 3. The dashboard
1. Install Node.js LTS. Put this repo at `C:\scale-dashboard` (outside OneDrive).
2. Copy `config.example.json` to `config.json` and edit the people (height, birth year, sex).
   The first person should be the scale's registered user (`scaleOwnerId`).
3. Optional test with fake data:
   `$env:SCALE_DATA_DIR="$env:LOCALAPPDATA\scale-data-test"; node server.js`, then in another window
   `node tools\seed-fake-data.js` (edit the ids in it to match your config). Delete that folder afterwards.
4. As Administrator: `powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1`
   (starts at login, opens port 8787 on private networks, prints the phone address).

## 4. BLE Scale Sync
1. Get BLE Scale Sync from its GitHub repository (at the time of writing it was not installable
   from the npm registry) and unpack it to `%LOCALAPPDATA%\ble-scale-sync`, then run `npm install` there.
   Errors about `@abandonware/noble` failing to build are fine; the prebuilt driver is used.
2. Copy `ble-scale-sync/config.example.yaml` to `%LOCALAPPDATA%\ble-scale-sync\config.yaml`.
   YAML is strict about indentation: two spaces per level.
3. `npm run scan` while stepping on the scale; put its address in `scale_mac`. `npm run validate`.
4. Apply the patches in `ble-scale-sync/patches` (optional but recommended).
5. Test with `npm start` in a window first. When readings arrive, close it and run
   `ble-scale-sync\install-sync-task.ps1` as Administrator to run it hidden at login.
   Restart it later with `ble-scale-sync\restart-sync.ps1`.

## 5. One-time vendor-app registration (Arboleaf / QN scales)
A brand-new scale has no registered user, refuses the profile BLE Scale Sync sends
("the scale did not accept the profile for user slot 1"), and sends no body composition.
Fix: install the vendor app once, create an account (a throwaway email works), add the FIRST
person from your config with **exactly** the same height, birth date and sex, weigh in once,
then close the app. After BLE Scale Sync works, you can delete the account and uninstall the app.
The registration stays in the scale.

## 6. Weighing in
Tap the scale to wake it, **wait until the scale shows its Bluetooth icon as connected**, then
step on barefoot and hold the handle until the display has shown all values. If you are already
standing on it when it connects, the scale finishes before the electrodes are measured and only
weight comes through.

## Things that went wrong, and why
| Symptom | Cause | Fix |
|---|---|---|
| Works, then stops after a few minutes idle | BLE Scale Sync's watchdog exits on purpose after 10 scans without the scale, expecting a supervisor | `watchdog_max_consecutive_failures: 0` and the restart loop in `start-sync.cmd` |
| Slow to connect after a night idle | Retry wait grows to 60 s | Patch 03 |
| `EPERM: operation not permitted, mkdir` | Controlled Folder Access | Keep data under `%LOCALAPPDATA%` |
| `npm.ps1 cannot be loaded` | PowerShell execution policy | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Body fat ~4 points off and "0 Ohm" in the log | You were already on the scale when it connected | Wait for the Bluetooth icon first |
| Two copies fighting over Bluetooth | Stopping a scheduled task doesn't stop the programs it started | `restart-sync.ps1` |
