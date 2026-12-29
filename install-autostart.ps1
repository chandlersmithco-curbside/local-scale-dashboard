# Run once in PowerShell **as Administrator** from this folder:
#   powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1
# It (1) starts the scale dashboard automatically when you log in, and
# (2) lets your phone reach it on your home Wi-Fi (private networks only).

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = (Get-Command node).Source

$action   = New-ScheduledTaskAction -Execute $node -Argument "`"$here\server.js`"" -WorkingDirectory $here
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "Scale Dashboard" -Action $action -Trigger $trigger -Settings $settings `
            -Description "Local body-composition dashboard" -Force | Out-Null

if (-not (Get-NetFirewallRule -DisplayName "Scale Dashboard" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "Scale Dashboard" -Direction Inbound -Protocol TCP -LocalPort 8787 `
    -Action Allow -Profile Private | Out-Null
}

Start-ScheduledTask -TaskName "Scale Dashboard"
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -match "Wi-Fi|Ethernet" -and $_.IPAddress -notmatch "^169\." } | Select-Object -First 1).IPAddress
Write-Host "Done. On this laptop: http://localhost:8787"
Write-Host "On your phone (home Wi-Fi): http://$ip`:8787"
Write-Host "Make sure your home Wi-Fi is set to 'Private network' in Windows settings."
