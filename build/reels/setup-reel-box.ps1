# One-time setup of a computer that only makes reels (the OptiPlex). See docs/reels.md, "Moving it to the reel box".
# Run in the site folder, in PowerShell opened with "Run as administrator" (needed once, to install the font):
#   powershell -ExecutionPolicy Bypass -File .\build\reels\setup-reel-box.ps1
# Re-running it is safe. Undo the start-with-Windows part with:  ... -File .\build\reels\setup-reel-box.ps1 -RemoveStartup
param([switch]$RemoveStartup)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$setup = 'G:\My Drive\Reels\Setup'
$work = 'C:\Reel Maker'
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Reel maker.lnk'
function Say($m) { Write-Host "  $m" }
function Stop-Setup($m) { Write-Host ""; Write-Host "  STOPPED: $m" -ForegroundColor Yellow; exit 1 }

if ($RemoveStartup) { Remove-Item $lnk -ErrorAction SilentlyContinue; Say 'The reel maker no longer starts with Windows.'; exit 0 }
Write-Host ''; Write-Host '  Setting up the reel maker on this computer' -ForegroundColor Cyan

# 1. Node 20 or newer
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Stop-Setup 'Node.js is not installed. Install the LTS version from nodejs.org, then run this again.' }
$v = (& node --version).TrimStart('v').Split('.')[0]
if ([int]$v -lt 20) { Stop-Setup "Node.js is version $v; it needs 20 or newer (LTS from nodejs.org)." }
Say "Node.js $(& node --version): ok"

# 2. Google Drive signed in, with the Reels folder
if (-not (Test-Path 'G:\My Drive\Reels')) { Stop-Setup 'Cannot see G:\My Drive\Reels. Sign in to Google Drive for desktop with the Ardor account and wait for it to show up.' }
Say 'Google Drive Reels folder: ok'

# 3. ffmpeg (copied from Reels\Setup on Drive, the same build the office computer uses)
New-Item -ItemType Directory -Force (Join-Path $work 'ffmpeg') | Out-Null
foreach ($f in 'ffmpeg.exe', 'ffprobe.exe') {
  $dst = Join-Path $work "ffmpeg\$f"
  if (-not (Test-Path $dst)) {
    $src = Join-Path $setup "ffmpeg\$f"
    if (-not (Test-Path $src)) { Stop-Setup "$src is missing (Drive may still be syncing it)." }
    Copy-Item $src $dst
  }
}
Say "ffmpeg in $work\ffmpeg: ok"

# 4. Barlow Condensed for the words on screen (installed for all users, so the renderer finds it)
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
foreach ($f in 'BarlowCondensed-Bold.ttf', 'BarlowCondensed-Regular.ttf') {
  $dst = Join-Path $env:WINDIR "Fonts\$f"
  if (-not (Test-Path $dst)) {
    if (-not $admin) { Stop-Setup 'The font needs installing once: open PowerShell with "Run as administrator" and run this again.' }
    Copy-Item (Join-Path $setup "fonts\$f") $dst
    $name = if ($f -match 'Bold') { 'Barlow Condensed Bold (TrueType)' } else { 'Barlow Condensed (TrueType)' }
    New-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts' -Name $name -Value $f -PropertyType String -Force | Out-Null
  }
}
Say 'Barlow Condensed font: ok'

# 5. The image library the reel maker draws with (sharp, from npm)
Push-Location $repo
if (-not (Test-Path 'node_modules\sharp')) { Say 'Installing the image library (npm ci)...'; & npm ci --no-audit --no-fund; if ($LASTEXITCODE) { Pop-Location; Stop-Setup 'npm ci failed (see above).' } }
Say 'Image library: ok'

# 6. Quick self-test: ffmpeg runs, and the font is really found
& node build\reels\selftest.js
if ($LASTEXITCODE) { Pop-Location; exit 1 }
Pop-Location

# 7. Never sleep while plugged in (a reel box is no use asleep)
& powercfg /change standby-timeout-ac 0
& powercfg /change hibernate-timeout-ac 0
Say 'Sleep when plugged in: off'

# 8. Start with Windows (minimised), and start now
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = Join-Path $repo 'build\reels\Start reel maker.cmd'
$s.WorkingDirectory = $repo
$s.WindowStyle = 7
$s.Description = 'Reel maker: makes reels from Google Drive > Reels'
$s.Save()
Say 'Starts with Windows: ok'
Start-Process $lnk
Write-Host ''
Write-Host '  Done. The reel maker is running (minimised). Work files and the log are in C:\Reel Maker.' -ForegroundColor Green
Write-Host '  Last step, if not done yet: turn on automatic sign-in, so it comes back by itself after a restart.'
Write-Host ''
