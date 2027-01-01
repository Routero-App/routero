# Routero's daily backup on a Windows PC. "Set up Routero backup.cmd" opens it; it needs no administrator.
#   (no arguments)  Setup: asks for the Supabase connection, database password and secret key, installs everything in Folder, makes the
#                   first backup and schedules one a day. Safe to run again: it keeps the passphrase.
#   -Run            The daily run, started by Task Scheduler. Silent if all goes well; a window says so if it doesn't.
# The copies go to Copies, on disk D. Everything else stays in Folder, on disk C, so that the run can still say so when D is unplugged.
# The three secrets are kept in Folder\secrets.xml, encrypted by Windows for this user on this PC. Only ASCII in this file: Windows
# PowerShell 5.1 misreads anything else. How it all works: docs/OPERATOR_MANUAL.md, "Backups".
param(
  [switch]$Run,
  [switch]$FunctionsOnly,
  [string]$Folder = (Join-Path $env:USERPROFILE 'Routero backup'),
  [string]$Copies = 'D:\Routero Backup\Database'
)
$ErrorActionPreference = 'Stop'
$Project = 'nmecjumlqrandgsraisx'
$TaskName = 'Routero backup'
$Scripts = 'backup.js', 'backup-lib.js', 'restore-backup.js', 'backup-daily.js', 'backup-windows.ps1'

function Get-Text([securestring]$Secret) { (New-Object System.Net.NetworkCredential('', $Secret)).Password }
function Get-Secret([string]$Text) { ConvertTo-SecureString $Text -AsPlainText -Force }

function Save-Secrets([string]$Url, [string]$Key, [string]$Passphrase) {
  New-Object PSObject -Property @{ Url = (Get-Secret $Url); Key = (Get-Secret $Key); Passphrase = (Get-Secret $Passphrase) } |
    Export-Clixml (Join-Path $Folder 'secrets.xml')
}

# What Supabase shows has [YOUR-PASSWORD] where the password goes; signs in the password must be written as %XX in an address.
function Join-Connection([string]$Shown, [string]$Password) {
  $Shown.Trim().Replace('[YOUR-PASSWORD]', [uri]::EscapeDataString($Password))
}

function New-Passphrase {
  $letters = 'abcdefghjkmnpqrstuvwxyz23456789'
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $one = New-Object byte[] 1
  $text = ''
  while ($text.Length -lt 24) {
    $random.GetBytes($one)
    if ($one[0] -lt 248) { $text += $letters[$one[0] % 31] } # 248 = 31 * 8: every letter equally likely
  }
  $text -replace '(.{6})(?!$)', '$1-'
}

function Invoke-Daily([string]$SupabaseUrl) {
  $saved = Import-Clixml (Join-Path $Folder 'secrets.xml')
  $env:ROUTERO_BACKUP_DB_URL = Get-Text $saved.Url
  $env:ROUTERO_BACKUP_SUPABASE_URL = $SupabaseUrl
  $env:ROUTERO_BACKUP_STORAGE_KEY = Get-Text $saved.Key
  $env:ROUTERO_BACKUP_PASSPHRASE = Get-Text $saved.Passphrase
  try {
    $p = Start-Process node -ArgumentList ('"{0}" "{1}" "{2}"' -f (Join-Path $Folder 'backup-daily.js'), $Folder, $Copies) -NoNewWindow -Wait -PassThru
    return $p.ExitCode
  } finally {
    Remove-Item Env:ROUTERO_BACKUP_DB_URL, Env:ROUTERO_BACKUP_STORAGE_KEY, Env:ROUTERO_BACKUP_PASSPHRASE
  }
}

function Show-Problem([string]$Text) {
  (New-Object -ComObject WScript.Shell).Popup($Text, 0, 'Routero backup', 48) | Out-Null
}

function Test-Tools {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is missing. Install it from https://nodejs.org and open this again.' }
  $node = [int]((& node -p 'process.versions.node') -split '\.')[0]
  if ($node -lt 20) { throw "Node.js $node is too old. Install the current one from https://nodejs.org and open this again." }
  $pg = Get-ChildItem (Join-Path $env:ProgramFiles 'PostgreSQL') -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^\d+$' -and [int]$_.Name -ge 17 } |
    Where-Object { $bin = Join-Path $_.FullName 'bin'; -not ('pg_dump', 'pg_restore', 'initdb', 'pg_ctl', 'postgres' | Where-Object { -not (Test-Path (Join-Path $bin "$_.exe")) }) }
  if (-not $pg) { throw 'PostgreSQL 17 or newer is missing or incomplete. Install it from https://www.postgresql.org/download/windows/ and open this again.' }
}

function Register-Daily {
  $script = Join-Path $Folder 'backup-windows.ps1'
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -Run -Folder "{1}" -Copies "{2}"' -f $script, $Folder, $Copies)
  $trigger = New-ScheduledTaskTrigger -Daily -At '1:00 PM'
  # StartWhenAvailable: a day the PC was off at 1 PM is made up for as soon as it is on again.
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
}

function Invoke-Setup {
  Write-Host "`nRoutero backup - setup (about 5 minutes)`n" -ForegroundColor Cyan
  Test-Tools
  if (-not (Test-Path (Split-Path -Qualifier $Copies))) { throw "Disk $(Split-Path -Qualifier $Copies) is not connected. Connect it and open this again." }
  New-Item -ItemType Directory -Force $Folder, $Copies | Out-Null
  foreach ($f in $Scripts) { Copy-Item (Join-Path $PSScriptRoot $f) $Folder -Force }

  Write-Host '1 of 3. Your browser opens Supabase. Choose "Session pooler", copy the connection string and paste it here as it is.'
  Start-Process "https://supabase.com/dashboard/project/$Project`?showConnect=true"
  $shown = Read-Host 'Connection string'
  Write-Host "`n2 of 3. The database password (nothing shows while you paste). If you don't have it, press `"Reset database password`" on"
  Write-Host "        https://supabase.com/dashboard/project/$Project/database/settings and copy the new one. The app does not use it."
  $password = Get-Text (Read-Host 'Database password' -AsSecureString)
  Write-Host "`n3 of 3. On the page that opens now, create a new SECRET key named `"backup`", copy it and paste it here."
  Start-Process "https://supabase.com/dashboard/project/$Project/settings/api-keys"
  $key = (Get-Text (Read-Host 'Secret key' -AsSecureString)).Trim()

  $kept = Join-Path $Folder 'secrets.xml'
  if (Test-Path $kept) { $passphrase = Get-Text (Import-Clixml $kept).Passphrase } else { $passphrase = New-Passphrase }
  Save-Secrets (Join-Connection $shown $password) $key $passphrase

  Write-Host "`nMaking the first backup and proving that it restores. This takes a minute or two..."
  if ((Invoke-Daily "https://$Project.supabase.co") -ne 0) { throw 'The backup did not work; the reason is above. Nothing was scheduled. Open this again to try once more.' }
  Register-Daily

  Write-Host "`nDone. From now on it runs every day at 1 PM, or as soon as the PC is on." -ForegroundColor Green
  Write-Host "Backups: $Copies"
  Write-Host "`nLAST STEP. Save this passphrase in your password manager. Without it, a backup can't be opened on another computer:`n"
  Write-Host "    $passphrase`n" -ForegroundColor Yellow
}

if ($FunctionsOnly) { return }
if ($Run) {
  try { $failed = (Invoke-Daily "https://$Project.supabase.co") -ne 0; $why = (Get-Content (Join-Path $Folder 'last-run.txt') -TotalCount 6) -join "`n" } catch { $failed = $true; $why = $_.Exception.Message }
  if ($failed) {
    Show-Problem "Today's backup of Routero did not work. Tell Claude, and send this file:`n$Folder\last-run.txt`n`n$why"
    exit 1
  }
  exit 0
}
try { Invoke-Setup } catch { Write-Host "`n$($_.Exception.Message)`n" -ForegroundColor Red }
Read-Host 'Press Enter to close'
