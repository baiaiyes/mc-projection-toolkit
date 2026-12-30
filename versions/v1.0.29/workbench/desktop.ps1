$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$env:LM_DESKTOP='1'
$out=Join-Path (Split-Path $PSScriptRoot -Parent) '导出'
& "$PSScriptRoot/runtime/node.exe" server.mjs @args | ForEach-Object {
 $line=[string]$_
 if($line -match '^LM_OPEN ([0-9a-f-]{36}) (root|LM_1\.0\.\d+_\d+)$'){
   $key=$Matches[1];$leaf=$Matches[2]
   $target=if($leaf -eq 'root'){$out}else{Join-Path $out $leaf}
   $answer='no'
   try{
    $item=Get-Item -LiteralPath $target
    if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw '无法识别导出目录'}
    $env:LM_FOLDER=$item.FullName
    & "$PSScriptRoot/open.ps1"
    if($LASTEXITCODE -eq 0){$answer='ok'}else{Write-Host "未确认资源管理器窗口，返回 $LASTEXITCODE"}
   }catch{Write-Host $_.Exception.Message}
   [IO.File]::WriteAllText((Join-Path $out ('.open-'+$key)), $answer)
 }elseif($line -match '^LM_URL (http://127\.0\.0\.1:\d+/[0-9a-f-]{36}/)$'){
    $url=$Matches[1];Write-Host "工作台地址 $url"
    try{Start-Process -FilePath $url}catch{Write-Host '请复制上面的工作台地址到浏览器'}
 }else{Write-Host $line}
}
