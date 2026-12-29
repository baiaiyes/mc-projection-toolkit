"""Small non-elevated launcher: configures Chromium compatibility before Electron boots."""
import os, subprocess, sys
from pathlib import Path
def main():
    base=Path(sys.executable).resolve().parent
    target=base/'MCStructureStudio-Electron-win-x64'/'MC Structure Studio.exe'
    if not target.exists():
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0,'找不到 Electron 运行目录：\n'+str(target),'MC Structure Studio',0x30)
        except Exception: pass
        return
    env=os.environ.copy()
    env.pop('ELECTRON_RUN_AS_NODE',None); env['ELECTRON_DISABLE_SANDBOX']='1'; env['ELECTRON_ENABLE_LOGGING']='1'
    import tempfile, uuid
    ud=base/('runtime-'+uuid.uuid4().hex[:10]); ud.mkdir(parents=True,exist_ok=True)
    flags=[str(target),'--user-data-dir='+str(ud),'--no-sandbox','--disable-gpu','--disable-crash-reporter','--disable-breakpad','--disable-software-rasterizer']
    try:
        child=subprocess.Popen(flags,cwd=str(target.parent),env=env,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'DETACHED_PROCESS',0)|getattr(subprocess,'CREATE_NEW_PROCESS_GROUP',0),close_fds=True)
        (base/'launcher-debug.txt').write_text('pid='+str(child.pid)+' target='+str(target)+' ud='+str(ud),encoding='utf-8')
    except Exception as exc:
        try:
            import traceback
            (base/'launcher-error.txt').write_text(traceback.format_exc(),encoding='utf-8')
            import ctypes
            ctypes.windll.user32.MessageBoxW(0,'启动失败：'+str(exc),'MC Structure Studio',0x30)
        except Exception: pass
if __name__=='__main__': main()
