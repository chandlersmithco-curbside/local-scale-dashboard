# Cleanly restarts BLE Scale Sync (the restart loop would otherwise bring back anything stopped by hand).
Stop-ScheduledTask -TaskName "BLE Scale Sync"
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*ble-scale-sync*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-ScheduledTask -TaskName "BLE Scale Sync"
Write-Host "Restarted."
