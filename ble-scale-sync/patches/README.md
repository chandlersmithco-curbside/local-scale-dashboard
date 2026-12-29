# Patches for BLE Scale Sync

These small changes are for [BLE Scale Sync](https://github.com/KristianP26/ble-scale-sync)
(tested on version 1.46.1). Like BLE Scale Sync, they are licensed **GPL-3.0**.

| Patch | What it does | Needed for |
|---|---|---|
| `01-qn-export-segment-impedance.patch` | When the scale sends its own body composition, also export the measured impedance of each arm, leg and the trunk (20 and 100 kHz) | "Lean mass by region" panel |
| `02-qn-segments-for-other-users.patch` | Export the same impedances for weigh-ins where the scale's own composition is not used (second person, guest) | Regions and electrode-based body fat for everyone except the scale's registered user |
| `03-cap-retry-wait-5s.patch` | Cap the wait between scans at 5 s instead of 60 s | Catching the scale quickly after hours of no weigh-ins |

Apply from the BLE Scale Sync folder (Git for Windows, or WSL):

```
git apply path\to\patches\*.patch
```

Or copy the changed lines by hand: each patch is only a few lines. Keep backups of the
original files. These are workarounds until (or unless) the changes land upstream.
