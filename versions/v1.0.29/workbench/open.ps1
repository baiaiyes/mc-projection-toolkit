$ErrorActionPreference='Stop'
$folder=(Get-Item -LiteralPath $env:LM_FOLDER).FullName.TrimEnd('\')
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class LMWindow{
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("shell32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr ShellExecute(IntPtr parent,string action,string path,string parameters,string cwd,int show);
}'
$shell=New-Object -ComObject Shell.Application
function Find-LmWindow {
 try{$wins=$shell.Windows()}catch{return $null}
 for($j=$wins.Count-1;$j -ge 0;$j--){
  try {
   $w=$wins.Item($j)
   if($w.LocationName -ne (Split-Path -Leaf $folder) -and $w.LocationURL -notlike '*%E5%AF%BC%E5%87%BA*'){continue}
   if($w.Document.Folder.Self.Path.TrimEnd('\') -eq $folder){$w.Visible=$true;return [IntPtr]([long]$w.HWND)}
  }catch{}
 }
}
$h=Find-LmWindow
if(!$h){
 $result=[LMWindow]::ShellExecute([IntPtr]::Zero,'open',$folder,$null,$null,1)
 if($result.ToInt64() -le 32){exit 3}
}
for($i=0;$i -lt 10 -and !$h;$i++){Start-Sleep -Milliseconds 300;$h=Find-LmWindow}
if(!$h){exit 5}
[void][LMWindow]::ShowWindowAsync($h,9)
[void][LMWindow]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 250
if(![LMWindow]::IsWindowVisible($h) -or [LMWindow]::IsIconic($h)){exit 4}
exit 0


