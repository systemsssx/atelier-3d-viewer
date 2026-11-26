$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$SetupExe = Join-Path $Root "dist\Atelier3D-Setup-1.0.0-x64.exe"
$TestInstallDir = Join-Path $Root "_test_install"

if (-not (Test-Path $SetupExe)) {
    throw "Installer not found: $SetupExe"
}

if (Test-Path $TestInstallDir) {
    Remove-Item -Recurse -Force $TestInstallDir
}

Write-Host "[1/4] Running silent admin install to $TestInstallDir (UAC prompt expected if not elevated) ..."
$proc = Start-Process -FilePath $SetupExe -ArgumentList "/S", "/D=$TestInstallDir" -Wait -PassThru
if ($proc.ExitCode -ne 0) {
    throw "Installer exited with code $($proc.ExitCode)"
}

$InstalledExe = Join-Path $TestInstallDir "Atelier3D.exe"
$UninstallerExe = Join-Path $TestInstallDir "Uninstall.exe"

function Assert-True($Cond, $Msg) {
    if ($Cond) {
        Write-Host "  [PASS] $Msg"
    } else {
        throw "[FAIL] $Msg"
    }
}

Assert-True (Test-Path $InstalledExe) "Installed executable exists: $InstalledExe"
Assert-True (Test-Path (Join-Path $TestInstallDir "www\index.html")) "Installed www\index.html exists"
Assert-True (Test-Path (Join-Path $TestInstallDir "samples\01_precision_flange_gear.stl")) "Installed sample STL exists"
Assert-True (Test-Path $UninstallerExe) "Uninstaller exists: $UninstallerExe"

Write-Host "[2/4] Checking 64-bit HKLM Windows registry entries ..."
$uninst = Get-ItemProperty "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Atelier3D" -ErrorAction SilentlyContinue
Assert-True ($null -ne $uninst -and $uninst.DisplayName -like "*观物 3D*") "Uninstall registry entry exists under HKLM"

$appPathVal = (Get-ItemProperty "HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\Atelier3D.exe" -ErrorAction SilentlyContinue).'(default)'
Assert-True ($appPathVal -eq $InstalledExe) "App Paths points to $InstalledExe"

$progIdCmd = (Get-ItemProperty "HKLM:\Software\Classes\Atelier3D.Model\shell\open\command" -ErrorAction SilentlyContinue).'(default)'
$expectedCmd = "`"$InstalledExe`" `"%1`""
Assert-True ($progIdCmd -eq $expectedCmd) "ProgID Atelier3D.Model open command == $expectedCmd"

$exts = @('.stl', '.obj', '.3mf', '.glb', '.gltf', '.ply', '.fbx', '.dae', '.off')
foreach ($ext in $exts) {
    $owp = Get-ItemProperty "HKLM:\Software\Classes\$ext\OpenWithProgids" -ErrorAction SilentlyContinue
    Assert-True ($null -ne $owp -and $owp.PSObject.Properties.Name -contains "Atelier3D.Model") "OpenWithProgids registered for $ext"

    $ctxMenu = (Get-ItemProperty "HKLM:\Software\Classes\SystemFileAssociations\$ext\shell\Atelier3DPreview" -ErrorAction SilentlyContinue).'(default)'
    Assert-True ($ctxMenu -eq "使用 观物 3D 预览模型") "Context menu label exact for $ext"
}

Write-Host "[3/4] Running silent uninstaller ..."
$unProc = Start-Process -FilePath $UninstallerExe -ArgumentList "/S" -Wait -PassThru
if ($unProc.ExitCode -ne 0) {
    throw "Uninstaller exited with code $($unProc.ExitCode)"
}

for ($i = 0; $i -lt 30; $i++) {
    if (-not (Test-Path $InstalledExe)) { break }
    Start-Sleep -Milliseconds 300
}
Start-Sleep -Milliseconds 800

Write-Host "[4/4] Verifying clean uninstall (zero leftover files and HKLM registry entries) ..."
Assert-True (-not (Test-Path $InstalledExe)) "Installed Atelier3D.exe removed"
Assert-True (-not (Test-Path "HKLM:\Software\Classes\Atelier3D.Model")) "ProgID HKLM:\Software\Classes\Atelier3D.Model cleaned"
Assert-True (-not (Test-Path "HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\Atelier3D.exe")) "App Paths cleaned"
Assert-True (-not (Test-Path "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Atelier3D")) "Uninstall entry cleaned"

foreach ($ext in $exts) {
    $owp = Get-ItemProperty "HKLM:\Software\Classes\$ext\OpenWithProgids" -ErrorAction SilentlyContinue
    $hasOwp = ($null -ne $owp) -and ($owp.PSObject.Properties.Name -contains "Atelier3D.Model")
    Assert-True (-not $hasOwp) "OpenWithProgids cleaned for $ext"
    Assert-True (-not (Test-Path "HKLM:\Software\Classes\SystemFileAssociations\$ext\shell\Atelier3DPreview")) "SystemFileAssociations cleaned for $ext"
}

if (Test-Path $TestInstallDir) { Remove-Item -Recurse -Force $TestInstallDir -ErrorAction SilentlyContinue }
Write-Host "ALL ADMIN INSTALLER & HKLM REGISTRY CHECKS PASSED!"
