# Local scale dashboard

Track weight and body composition from a Bluetooth smart scale **without the vendor's app or cloud**.
Weigh-ins go from the scale over Bluetooth to a spare Windows laptop (or any always-on computer),
are stored only on that machine, and show up on a dashboard you can open from your phone on home Wi-Fi.

Built and tested with an **Arboleaf CS10-series 8-electrode (hand + foot) scale** using
[BLE Scale Sync](https://github.com/KristianP26/ble-scale-sync) to talk to the scale.
Other scales that BLE Scale Sync supports should work for the basics (weight, body fat, trends).

```
Scale --Bluetooth--> BLE Scale Sync --webhook--> server.js --> readings.json (local)
                                                     |
                                     dashboard: http://<computer-ip>:8787
```

## Features
- Weight, body fat, muscle, water, visceral fat, BMR, bone, skeletal muscle and metabolic age, with trends
- Automatic "who stepped on" by weight for a household, with a queue for readings that don't match anyone
- A reusable **guest** profile: set height, birth year and sex, then claim a recent weigh-in
- "Where you stand" range bars (BMI from WHO/NIH, body fat by age and sex from Gallagher et al. 2000)
- Editable goals with progress, 30-day pace and projected date; fat vs. lean change over time
- **Estimated lean mass by body region** (arms, legs, trunk) and left/right balance, from the scale's
  per-segment electrode readings (needs the included BLE Scale Sync patches)
- Body fat for people other than the scale's registered user is estimated from their own electrode
  readings (Sun et al. 2003 equations) instead of a BMI guess
- No npm packages, no internet needed (Chart.js is bundled), CSV export

## Quick start
See **[docs/SETUP-WINDOWS.md](docs/SETUP-WINDOWS.md)** for the full walkthrough, including the
Windows pitfalls we hit and how to get past them.

## Privacy
Nothing leaves your computer unless you configure BLE Scale Sync to send it somewhere.
`config.json`, readings and settings are git-ignored. Don't commit your own data.

## Accuracy and disclaimer
Home BIA scales give **estimates**, and single readings move with hydration. The regional lean mass
and the electrode-based body fat here are further estimates (region constants were calibrated
against one person's vendor-app report). Use them for trends, not diagnosis.
**This is not a medical device and nothing here is medical advice.**

## Credits and licenses
- This project: MIT (see `LICENSE`).
- [BLE Scale Sync](https://github.com/KristianP26/ble-scale-sync) by KristianP26 does the Bluetooth
  work; the patches in `ble-scale-sync/patches/` are GPL-3.0 like that project.
- [Chart.js](https://www.chartjs.org/) (MIT) is bundled in `public/`.
