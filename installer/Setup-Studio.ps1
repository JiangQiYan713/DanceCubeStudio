param([string]$Repository='', [string]$InstallDirectory='', $Port='8964')
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Launch-Studio.ps1')
function Download-Official([string]$Url,[string]$Destination,[string]$Proxy){$args=@{Uri=$Url;OutFile=$Destination;UseBasicParsing=$true;TimeoutSec=180;Headers=@{'User-Agent'='DanceCube-Studio-Setup'}};if($Proxy){$args.Proxy=$Proxy};Invoke-WebRequest @args}
try {
    Write-Host 'Opening installation options...'
    if(-not $Repository){throw '未提供 GitHub 仓库地址，请使用完整构建的安装器。'}
    if(-not(Test-RepositoryUrl $Repository)){throw '仓库地址格式应为 https://github.com/所有者/仓库名'}
    # The EXE supplies its native NSIS directory page result. No hidden owner / Shell dialog.
    if(-not $InstallDirectory){throw '未提供安装目录，请从 EXE 的原生目录页选择路径。'}
    $expanded=[Environment]::ExpandEnvironmentVariables($InstallDirectory.Trim())
    if(-not [IO.Path]::IsPathRooted($expanded)){throw '安装目录必须是完整的本地路径。'}
    $target=[IO.Path]::GetFullPath($expanded)
    if($target.TrimEnd('\','/') -eq [IO.Path]::GetPathRoot($target).TrimEnd('\','/')){throw '不能将磁盘根目录作为安装目录，请选择独立文件夹。'}
    if(Test-Path -LiteralPath $target){if(-not(Test-Path -LiteralPath $target -PathType Container)){throw '安装路径指向文件，请选择文件夹。'}}else{$null=New-Item -ItemType Directory -Path $target -Force}
    Write-Host ('Installation directory: '+$target)
    if(@(Get-ChildItem -LiteralPath $target -Force).Count){throw '目标文件夹必须为空，请重新运行安装器并选择空文件夹。'}
    $portText=$Port
    $port=0;if(-not [int]::TryParse($portText,[ref]$port) -or $port -lt 1024 -or $port -gt 65535){throw '端口应为 1024–65535 的整数。'}
    $probe=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port);try{$probe.Start()}catch{throw '所选端口已被占用，请重新选择。'}finally{$probe.Stop()}
    Write-Host 'Checking GitHub and available local proxies...'
    $proxy=Enable-StudioNetwork
    $gitCommand=Get-Command git -ErrorAction SilentlyContinue
    if($gitCommand){$git=$gitCommand.Source}else{
        Write-Host 'Downloading official Portable Git (no system installation)...'
        $request=@{Uri='https://api.github.com/repos/git-for-windows/git/releases/latest';UseBasicParsing=$true;TimeoutSec=30;Headers=@{'User-Agent'='DanceCube-Studio-Setup'}};if($proxy){$request.Proxy=$proxy}
        $release=Invoke-RestMethod @request;$asset=$release.assets | Where-Object {$_.name -match '^PortableGit-.*-64-bit\.7z\.exe$'} | Select-Object -First 1
        if(-not $asset -or $asset.browser_download_url -notmatch '^https://github\.com/git-for-windows/git/releases/download/'){throw '无法找到官方便携 Git，请先安装 Git for Windows 后重试。'}
        if($asset.digest -notmatch '^sha256:([a-f0-9]{64})$'){throw '官方便携 Git 未提供可验证的 SHA-256，请先安装 Git for Windows 后重试。'};$expected=$Matches[1]
        $gitArchive=Join-Path $env:TEMP ('DanceCube-Git-'+[guid]::NewGuid().ToString('N')+'.exe')
        try{Download-Official $asset.browser_download_url $gitArchive $proxy;$actual=(Get-FileHash -LiteralPath $gitArchive -Algorithm SHA256).Hash.ToLowerInvariant();if($actual -ne $expected){throw '便携 Git 校验失败，未执行下载文件。'};$gitRoot=Join-Path $target 'git';$process=Start-Process -FilePath $gitArchive -ArgumentList @('-y',('-o"'+$gitRoot+'"')) -Wait -PassThru;if($process.ExitCode -ne 0){throw '便携 Git 解压失败。'};$git=Join-Path $gitRoot 'cmd/git.exe';if(-not(Test-Path $git)){throw '便携 Git 文件不完整。'}}finally{Remove-Item -LiteralPath $gitArchive -Force -ErrorAction SilentlyContinue}
    }
    Write-Host ('Downloading website from '+$Repository+' ...')
    $source=Join-Path $target 'source';Sync-StudioRepository $git $Repository $source
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Launch-Studio.ps1') -Destination (Join-Path $target 'Launch-Studio.ps1')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'launcher.html') -Destination (Join-Path $target 'launcher.html')
    @{repository=$Repository;port=$port;git=$git} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $target 'studio-config.json') -Encoding UTF8
    '@echo off'+"`r`n"+'cd /d "%~dp0"'+"`r`n"+'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Launch-Studio.ps1"'+"`r`n" | Set-Content -LiteralPath (Join-Path $target 'Start-DanceCube.bat') -Encoding ASCII
    @"
DanceCube Studio 安装器 · 卸载说明

1. 关闭 DanceCube Studio 的本地启动器窗口，停止网页服务。
2. 如需保留歌曲、谱面或设置，请先在网页中导出备份。
3. 直接删除本安装目录即可卸载（包含 source、可选便携 Git、配置和启动器）。
   本次安装目录：$target
4. 如果创建了桌面快捷方式，请手动删除桌面的 DanceCube Studio 快捷方式。

不需要运行卸载程序。不会删除电脑上原有的 Git。
删除安装目录不会清除浏览器中的本地歌曲和缓存；如需清除，请在浏览器中删除对应 localhost 端口的站点数据。
"@ | Set-Content -LiteralPath (Join-Path $target '卸载说明.txt') -Encoding UTF8
    Write-Host "安装完成：$target"
    Write-Host "本地端口：$port。请从安装器完成页启动，或双击 Start-DanceCube.bat。"
} catch {throw}
