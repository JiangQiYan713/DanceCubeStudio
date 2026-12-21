param([string]$Repository='', [string]$InstallDirectory='', [string]$Port='8964', [string]$LogPath='')
$ErrorActionPreference='Stop'
# setup.nsi packs the repository's VERSION file next to this script.
$versionFile=Join-Path $PSScriptRoot 'VERSION'
$version=if(Test-Path -LiteralPath $versionFile){(Get-Content -Raw -LiteralPath $versionFile).Trim()}else{'(unknown)'}
if(-not $LogPath){$LogPath=Join-Path $env:TEMP ('DanceCubeStudio-install-'+[guid]::NewGuid().ToString('N')+'.log')}
function Write-InstallLog([string]$Message){
    [IO.File]::AppendAllText($LogPath,$Message+[Environment]::NewLine,[Text.UTF8Encoding]::new($false))
    Write-Host $Message
}
try {
    $parent=Split-Path -Parent $LogPath
    if($parent -and -not(Test-Path -LiteralPath $parent)){$null=New-Item -ItemType Directory -Path $parent -Force}
    Write-InstallLog ('=== DanceCube Studio Installer '+$version+' / '+(Get-Date -Format o)+' ===')
    Write-InstallLog ('PowerShell: '+$PSVersionTable.PSVersion+' / '+[IntPtr]::Size+' byte process')
    Write-InstallLog ('Install directory: '+$InstallDirectory)
    $setup=Join-Path $PSScriptRoot 'Setup-Studio.ps1'
    if(-not(Test-Path -LiteralPath $setup)){throw 'The extracted Setup-Studio.ps1 is missing.'}
    # Catch errors during script parsing, imports, initialization and the deployment itself.
    & $setup -Repository $Repository -InstallDirectory $InstallDirectory -Port $Port *>&1 | ForEach-Object {
        $line=($_ | Out-String).TrimEnd();if($line){Write-InstallLog $line}
    }
    Write-InstallLog 'Installation completed successfully.'
    exit 0
} catch {
    $failure=$_
    $detail='INSTALL FAILED: '+$failure.Exception.Message+[Environment]::NewLine+$failure.InvocationInfo.PositionMessage+[Environment]::NewLine+$failure.ScriptStackTrace
    try{Write-InstallLog $detail}catch{[Console]::Error.WriteLine($detail)}
    [Console]::Error.WriteLine('Installation log: '+$LogPath)
    exit 1
}
