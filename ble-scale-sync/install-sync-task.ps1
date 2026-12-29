# Run once in PowerShell as Administrator after BLE Scale Sync works with `npm start`.
# Starts BLE Scale Sync hidden at every login, using the restart loop in start-sync.cmd.
$ErrorActionPreference = "Stop"
$dir = Join-Path $env:LOCALAPPDATA "ble-scale-sync"
Copy-Item (Join-Path $PSScriptRoot "start-sync.cmd") $dir -Force
$cmd = Join-Path $dir "start-sync.cmd"
$action   = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-WindowStyle Hidden -NoProfile -Command `"& '$cmd'`""
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "BLE Scale Sync" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "BLE Scale Sync"
Write-Host "BLE Scale Sync is running in the background. Log: $dir\sync.log"
