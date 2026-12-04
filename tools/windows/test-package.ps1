$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$installer = @(Get-ChildItem (Join-Path $root 'release\*_windows_x64_setup.exe'))
if ($installer.Count -ne 1) { throw 'Expected exactly one Windows installer.' }

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\PocketWeb'
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Programs')) 'PocketWeb.lnk'
$application = Join-Path $installDir 'pocketweb.exe'
$uninstaller = Join-Path $installDir 'unins000.exe'
if ((Test-Path $installDir) -or (Test-Path $shortcutPath)) { throw 'The installer test requires a clean Windows profile.' }

try {
    $setup = Start-Process $installer[0].FullName '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -Wait -PassThru
    if ($setup.ExitCode -ne 0) { throw "Setup exited with code $($setup.ExitCode)." }
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
    if (-not (Test-Path $shortcutPath) -or $shortcut.TargetPath -ne $application -or $shortcut.Arguments -ne '--open') {
        throw 'The Start menu shortcut is missing or invalid.'
    }
    $version = (& $application --version).Split(' ')[1]
    if ($installer[0].Name -ne "pocketweb_${version}_windows_x64_setup.exe") { throw 'The installed version does not match the installer name.' }
    if (-not (Test-Path (Join-Path $installDir 'licenses\PocketWeb-MIT.txt'))) { throw 'The license notices were not installed.' }

    Start-Process $shortcutPath
    $healthy = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        try {
            $health = Invoke-RestMethod 'http://127.0.0.1:4317/api/health' -NoProxy -TimeoutSec 1
            $healthy = $health.app -eq 'pocketweb' -and $health.status -eq 'ok'
        } catch {
            Start-Sleep -Seconds 1
        }
        if ($healthy) { break }
    }
    if (-not $healthy) { throw 'PocketWeb did not start from its shortcut.' }

    Push-Location $root
    try {
        $env:CHROME_PATH = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
        npm run test:e2e
    } finally {
        Pop-Location
    }
} finally {
    Get-Process -Name pocketweb -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $application } | Stop-Process
    if (Test-Path $uninstaller) {
        $removal = Start-Process $uninstaller '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -Wait -PassThru
        if ($removal.ExitCode -ne 0) { throw "Uninstall exited with code $($removal.ExitCode)." }
    }
}

if ((Test-Path $application) -or (Test-Path $shortcutPath)) { throw 'The application or shortcut remained after uninstall.' }
Write-Output 'Verified per-user installation, Start menu launch, browser workflows, and uninstall.'
