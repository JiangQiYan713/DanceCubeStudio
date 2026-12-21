param([string]$ConfigPath = (Join-Path $PSScriptRoot 'studio-config.json'), [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$StudioRepository = 'https://github.com/JiangQiYan713/DanceCubeStudio'
function Write-StudioLog([string]$Message){Write-Host ('['+(Get-Date -Format 'HH:mm:ss')+'] '+$Message)}
function Get-LocalProxy {
    $candidates = [Collections.Generic.List[string]]::new()
    foreach ($key in @('HTTPS_PROXY','HTTP_PROXY','ALL_PROXY')) { $value=[Environment]::GetEnvironmentVariable($key); if($value){$candidates.Add($value)} }
    try { $reg=Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'; if($reg.ProxyEnable -eq 1 -and $reg.ProxyServer){foreach($entry in ($reg.ProxyServer -split ';')){$value=$entry -replace '^https?=','';if($value -notmatch '^[a-z]+://'){$value='http://'+$value};$candidates.Add($value)}} } catch {}
    # Bounded loopback discovery only; never scan LAN addresses or change system proxy.
    foreach($port in @(7890,7897,10809,8080,1080)){$candidates.Add("http://127.0.0.1:$port")}
    foreach($value in ($candidates | Select-Object -Unique)){
        try {$uri=[uri]$value;if($uri.UserInfo -or $uri.Scheme -ne 'http' -or $uri.Host -notin @('127.0.0.1','localhost','[::1]','::1')){continue};Write-StudioLog ('检测本机代理端口：'+$uri.Host+':'+$uri.Port);$tcp=[Net.Sockets.TcpClient]::new();$task=$tcp.ConnectAsync($uri.Host,$uri.Port);$ok=$task.Wait(250) -and $tcp.Connected;$tcp.Dispose();if(-not $ok){continue}
            $probe=Invoke-WebRequest -Uri 'https://api.github.com/rate_limit' -Proxy $uri.AbsoluteUri -UseBasicParsing -TimeoutSec 6 -Headers @{'User-Agent'='DanceCube-Studio-Setup'}
            if($probe.StatusCode -eq 200){return $uri.AbsoluteUri}
        } catch {}
    }
    return $null
}
function Enable-StudioNetwork {
    [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
    $proxy=Get-LocalProxy
    if($proxy){$env:HTTPS_PROXY=$proxy;$env:HTTP_PROXY=$proxy;Write-Host "Using validated local proxy: $proxy";return $proxy}
    # Prevent inherited, invalid proxy settings from blocking this launcher.
    $env:HTTPS_PROXY=$null;$env:HTTP_PROXY=$null;$env:ALL_PROXY=$null
    Write-StudioLog '未找到可用代理，尝试直接连接 GitHub…'
    try {Invoke-WebRequest 'https://api.github.com/rate_limit' -UseBasicParsing -TimeoutSec 8 -Headers @{'User-Agent'='DanceCube-Studio-Setup'} | Out-Null;return $null}
    catch {throw 'Cannot connect to GitHub. Enable a local HTTP proxy or check the network, then retry.'}
}
function Test-RepositoryUrl([string]$Url){return $Url -cmatch '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?$'}
function Invoke-StudioGit([string]$Git,[string[]]$GitArgs){
    # Only fixed arguments and validated repository/local paths are passed here.
    $quoted=@('-c','credential.interactive=never','-c','http.lowSpeedLimit=1000','-c','http.lowSpeedTime=20')+$GitArgs
    $info=[Diagnostics.ProcessStartInfo]::new();$info.FileName=$Git;$info.UseShellExecute=$false;$info.RedirectStandardError=$true
    $info.Arguments=($quoted | ForEach-Object {'"'+($_ -replace '(\\*)"','$1$1\"' -replace '(\\+)$','$1$1')+'"'}) -join ' '
    $process=[Diagnostics.Process]::new();$process.StartInfo=$info
    Write-Progress -Activity 'Git 下载 / 更新' -Status '正在连接…'
    try {$null=$process.Start();while(-not $process.StandardError.EndOfStream){$line=$process.StandardError.ReadLine();if($line -match '(\d{1,3})%'){$percent=[Math]::Min(100,[int]$Matches[1]);Write-Progress -Activity 'Git 下载 / 更新' -Status $line -PercentComplete $percent;Write-StudioLog ('['+('#'*[int]($percent/5)).PadRight(20,'-')+"] $percent% "+$line)}elseif($line){Write-StudioLog $line}};$process.WaitForExit();if($process.ExitCode -ne 0){throw 'Git 操作失败；保留已有本地文件。'}}finally{Write-Progress -Activity 'Git 下载 / 更新' -Completed;$process.Dispose()}
}
function Read-StudioVersion([string]$Path){foreach($name in @('VERSION','version')){$file=Join-Path $Path $name;if(Test-Path -LiteralPath $file){$value=(Get-Content -Raw -LiteralPath $file).Trim().TrimStart([char]0xFEFF).Trim();if($value -match '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$'){return $value}}};return ''}
function Test-NewerVersion([string]$Remote,[string]$Local){
    if(-not $Local){return $true};$r=$Remote -split '-',2;$l=$Local -split '-',2
    $cmp=([version]$r[0]).CompareTo([version]$l[0]);if($cmp -ne 0){return $cmp -gt 0}
    if($r.Count -eq 1 -and $l.Count -gt 1){return $true};return $false
}
function Get-RemoteStudioVersion([string]$Repository,[string]$Proxy){
    $slug=($Repository -replace '^https://github.com/','' -replace '\.git$','').TrimEnd('/')
    foreach($name in @('VERSION','version')){
        $args=@{Uri="https://api.github.com/repos/$slug/contents/$name";UseBasicParsing=$true;TimeoutSec=10;Headers=@{'User-Agent'='DanceCubeStudio-Launcher';'Accept'='application/vnd.github+json'}};if($Proxy){$args.Proxy=$Proxy}
        try {$item=Invoke-RestMethod @args;$text=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($item.content)).Trim().TrimStart([char]0xFEFF).Trim();if($text -notmatch '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$'){throw '仓库 VERSION 内容无效'};return $text}catch{if($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404){continue};throw}
    };throw '仓库根目录未找到 VERSION / version 文件'
}
function Sync-StudioRepository([string]$Git,[string]$Repository,[string]$Path,[switch]$Initial){
    if(-not(Test-RepositoryUrl $Repository)){throw 'Only an HTTPS GitHub repository URL is accepted.'}
    $available=Test-Path (Join-Path $Path 'dist/index.html')
    Write-StudioLog '该软件完全免费，由 JiangQiYan 使用 GPT 与 Claude 作成。'
    Write-StudioLog ('GitHub 开源地址：'+$Repository)
    try {$proxy=Enable-StudioNetwork}catch{Write-StudioLog ('GitHub 无法连接，跳过更新：'+$_.Exception.Message);if($available){return};throw '没有本地站点，首次安装需要网络。'}
    if(-not(Test-Path (Join-Path $Path '.git'))){
        if((Test-Path $Path) -and @(Get-ChildItem -Force $Path).Count){throw 'The source directory is not empty and is not a Git checkout.'}
        $stage=$Path+'.incoming-'+[guid]::NewGuid().ToString('N')
        try {Invoke-StudioGit $Git @('clone','--progress','--',$Repository,$stage);if(-not(Test-Path (Join-Path $stage 'dist/index.html')) -or -not(Read-StudioVersion $stage)){throw '下载的仓库缺少 dist/index.html 或有效的根目录 VERSION'};if(Test-Path $Path){Remove-Item -LiteralPath $Path};Move-Item -LiteralPath $stage -Destination $Path}finally{if(Test-Path $stage){Remove-Item -LiteralPath $stage -Recurse -Force}}
    }else{
        $origin=(& $Git -C $Path config --get remote.origin.url | Out-String).Trim()
        if($LASTEXITCODE -ne 0 -or $origin.TrimEnd('/').Replace('.git','') -ne $Repository.TrimEnd('/').Replace('.git','')){throw 'Repository origin differs from the configured URL; no files were changed.'}
        try {
            $local=Read-StudioVersion $Path;Write-StudioLog ('本地 VERSION：'+$(if($local){$local}else{'未知'}))
            Write-StudioLog '正在读取 GitHub 仓库根目录 VERSION…';$remote=Get-RemoteStudioVersion $Repository $proxy;Write-StudioLog ('GitHub VERSION：'+$remote)
            if(-not(Test-NewerVersion $remote $local)){Write-StudioLog '无需更新，启动本地版本。';return}
            $answer=Read-Host "可更新 $local → $remote，是否更新？[y/n]";if($answer.Trim().ToLowerInvariant() -ne 'y'){Write-StudioLog '已跳过更新。';return}
            $changes=(& $Git -C $Path status --porcelain | Out-String).Trim();if($changes){throw '本地源码存在修改，未覆盖。请先保存或提交后再更新。'}
            Invoke-StudioGit $Git @('-C',$Path,'fetch','--progress','--prune','origin')
            $tracking=(& $Git -C $Path rev-parse --abbrev-ref '@{u}' | Out-String).Trim();if($LASTEXITCODE -ne 0){throw 'No upstream branch is configured.'}
            Invoke-StudioGit $Git @('-C',$Path,'merge','--ff-only',$tracking)
            Write-StudioLog ('更新完成，根目录 VERSION：'+(Read-StudioVersion $Path))
        }catch{Write-StudioLog ('更新未完成，继续使用本地版本：'+$_.Exception.Message);if(-not $available){throw}}
    }
    if(-not(Test-Path (Join-Path $Path 'dist/index.html'))){throw 'The repository does not contain dist/index.html.'}
}
function Read-HttpLine($Stream){$bytes=[Collections.Generic.List[byte]]::new();while($bytes.Count -lt 8192){$b=$Stream.ReadByte();if($b -eq -1){return $null};if($b -eq 10){return [Text.Encoding]::ASCII.GetString($bytes.ToArray()).TrimEnd("`r")};$bytes.Add([byte]$b)};throw 'HTTP header is too long.'}
function Start-StudioServer([string]$Root,[int]$Port,[bool]$OpenBrowser){
    if($Port -lt 1024 -or $Port -gt 65535){throw 'Port must be 1024..65535.'}
    $rootPath=[IO.Path]::GetFullPath($Root).TrimEnd('\','/')+[IO.Path]::DirectorySeparatorChar
    $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$Port)
    try {$listener.Start()}catch{throw "Port $Port is in use. Edit studio-config.json and select another port."}
    Write-Host "DanceCube Studio http://localhost:$Port/ (keep this window open; Ctrl+C to stop)"
    if($OpenBrowser){Start-Process "http://localhost:$Port/__launcher"}
    $types=@{'.html'='text/html; charset=utf-8';'.js'='text/javascript; charset=utf-8';'.css'='text/css; charset=utf-8';'.json'='application/json; charset=utf-8';'.md'='text/markdown; charset=utf-8';'.png'='image/png';'.jpg'='image/jpeg';'.jpeg'='image/jpeg';'.gif'='image/gif';'.webp'='image/webp';'.svg'='image/svg+xml';'.ogg'='audio/ogg';'.mp3'='audio/mpeg';'.wav'='audio/wav';'.zip'='application/zip';'.woff2'='font/woff2';'.flac'='audio/flac';'.m4a'='audio/mp4'}
    try {while($true){$client=$listener.AcceptTcpClient();try{$stream=$client.GetStream();$stream.ReadTimeout=5000;$stream.WriteTimeout=5000;$first=Read-HttpLine $stream;$headers=@{};for($i=0;$i -lt 80;$i++){$line=Read-HttpLine $stream;if([string]::IsNullOrEmpty($line)){break};$kv=$line -split ':',2;if($kv.Length -eq 2){$headers[$kv[0].ToLowerInvariant()]=$kv[1].Trim()}}
        $parts=$first -split ' ';$method=$parts[0];$code='200 OK';$body=$null;$file=$null;$start=0L;$length=0L;$extra='';$mime='text/plain; charset=utf-8'
        if($method -notin @('GET','HEAD') -or $parts.Length -lt 2){$code='405 Method Not Allowed';$body=[Text.Encoding]::UTF8.GetBytes('GET / HEAD only')}
        else{try{$relative=[uri]::UnescapeDataString(($parts[1] -split '\?')[0]).Replace('/',[IO.Path]::DirectorySeparatorChar).TrimStart('\','/');if($relative -match '[:\x00]'){throw 'Invalid path'};if(-not $relative){$relative='index.html'};if($relative -eq '__launcher'){$landing=Join-Path $PSScriptRoot 'launcher.html';$body=[IO.File]::ReadAllBytes($landing);$mime='text/html; charset=utf-8';$relative='index.html'};$target=[IO.Path]::GetFullPath((Join-Path $rootPath $relative));if(-not $target.StartsWith($rootPath,[StringComparison]::OrdinalIgnoreCase)){throw 'Invalid path'};if(-not [IO.File]::Exists($target)){$code='404 Not Found';$body=[Text.Encoding]::UTF8.GetBytes('Not found')}elseif(-not $body){$file=[IO.File]::OpenRead($target);$length=$file.Length;$ext=[IO.Path]::GetExtension($target).ToLowerInvariant();if($types.ContainsKey($ext)){$mime=$types[$ext]}else{$mime='application/octet-stream'};if($headers.ContainsKey('range')){if($headers['range'] -match '^bytes=(\d*)-(\d*)$' -and ($Matches[1] -or $Matches[2])){if(-not $Matches[1]){$start=[Math]::Max(0L,$length-[long]$Matches[2]);$end=$length-1}else{$start=[long]$Matches[1];$end=if($Matches[2]){[Math]::Min($length-1,[long]$Matches[2])}else{$length-1}};if($start -ge $length -or $end -lt $start){$code='416 Range Not Satisfiable';$extra="Content-Range: bytes */$length`r`n";$length=0}else{$code='206 Partial Content';$extra="Content-Range: bytes $start-$end/$length`r`n";$length=$end-$start+1;$file.Position=$start}}else{$code='416 Range Not Satisfiable';$length=0}}}}catch{$code='400 Bad Request';$body=[Text.Encoding]::UTF8.GetBytes('Invalid path')}}
        if($body){$length=$body.Length};$response="HTTP/1.1 $code`r`nContent-Type: $mime`r`nContent-Length: $length`r`nAccept-Ranges: bytes`r`nCache-Control: no-cache`r`nX-Content-Type-Options: nosniff`r`nConnection: close`r`n$extra`r`n";$buffer=[Text.Encoding]::ASCII.GetBytes($response);$stream.Write($buffer,0,$buffer.Length)
        if($method -ne 'HEAD'){if($body){$stream.Write($body,0,$body.Length)}elseif($file){$buffer=New-Object byte[] 65536;$remaining=$length;while($remaining -gt 0){$count=$file.Read($buffer,0,[int][Math]::Min($remaining,$buffer.Length));if($count -le 0){break};$stream.Write($buffer,0,$count);$remaining-=$count}}}
    }catch{Write-Verbose $_.Exception.Message}finally{if($file){$file.Dispose();$file=$null};$client.Dispose()}}}finally{$listener.Stop()}
}
# Setup imports the functions without starting a server.
if($MyInvocation.InvocationName -ne '.'){
    try {$config=Get-Content -Raw -LiteralPath $ConfigPath | ConvertFrom-Json;$git=[string]$config.git;if(-not(Test-Path $git)){$command=Get-Command git -ErrorAction SilentlyContinue;$git=if($command){$command.Source}else{''}};$repoPath=Join-Path $PSScriptRoot 'source';if($git){Sync-StudioRepository $git $config.repository $repoPath}else{Write-StudioLog 'Git 不可用，跳过更新并尝试本地副本。'};if(-not(Test-Path (Join-Path $repoPath 'dist/index.html'))){throw '本地站点不存在，请重新运行安装器。'};Start-StudioServer (Join-Path $repoPath 'dist') ([int]$config.port) (-not $NoBrowser)}catch{Write-Host $_.Exception.Message -ForegroundColor Red;Read-Host 'Press Enter to close';exit 1}
}
