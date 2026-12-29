@echo off
rem Runs BLE Scale Sync and restarts it within ~10 s if it ever exits.
rem Put this file in %LOCALAPPDATA%\ble-scale-sync (next to package.json).
cd /d %~dp0
:loop
call npm start >> sync.log 2>&1
ping -n 11 127.0.0.1 >nul
goto loop
