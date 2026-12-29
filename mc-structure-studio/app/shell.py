"""Offline Edge app-mode desktop shell with a loopback-only Python RPC."""
import base64, json, os, socket, subprocess, sys, tempfile, threading, time, traceback, uuid, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from .api import Api, data_dir
def resource(*parts):
    base=getattr(sys,'_MEIPASS',os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.path.join(base,'app','web',*parts)

def edge_path():
    candidates=[r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',r'C:\Program Files\Microsoft\Edge\Application\msedge.exe']
    for p in candidates:
        if os.path.exists(p): return p
    return None

def main():
    api=Api(); server=ThreadingHTTPServer(('127.0.0.1',0),Handler); server.api=api; server.daemon_threads=True
    threading.Thread(target=server.serve_forever,daemon=True).start(); port=server.server_address[1]
    try: (data_dir()/'port.txt').write_text(str(port),'ascii')
    except OSError: (Path(tempfile.gettempdir())/'mc-structure-studio-port.txt').write_text(str(port),'ascii')
    url=f'http://127.0.0.1:{port}/index.html'; edge=edge_path(); proc=None; server.last_ping=time.time(); server.seen_ping=False; started=time.time(); fallback_used=False
    def launch_log(message):
        try:
            with open(data_dir()/'launcher.log','a',encoding='utf-8') as f: f.write(time.strftime('%Y-%m-%d %H:%M:%S ')+message+'\n')
        except OSError: pass
    if edge:
        # Unique throw-away guest profile: never touch the user's Edge profile,
        # cookies, extensions, account session or sync data. Guest/InPrivate
        # plus disabling sign-in/first-run features prevents Edge account
        # prompts from covering the offline application UI.
        # Path must not pre-exist: Edge initializes a private InPrivate profile
        # itself. A pre-created mkdtemp directory can leave the app on a URL
        # title page that never runs the frontend.
        profile=os.path.join(tempfile.gettempdir(),'MCStudioEdge-'+uuid.uuid4().hex)
        flags=[edge,f'--app={url}','--user-data-dir='+profile,'--window-size=1440,900','--inprivate','--no-first-run','--no-default-browser-check','--disable-sync','--disable-extensions','--disable-background-mode','--disable-component-update','--disable-features=msEdgeFirstRunExperience,msEdgeSync,msImplicitSignin,msEdgeIdentityFRE,msEdgeAccountConsistency,msEdgeSignInOnStartup,msEdgeSidebarV2']
        if os.environ.get('MCSTUDIO_DEBUG_PORT'):
            flags.append('--remote-debugging-port='+os.environ['MCSTUDIO_DEBUG_PORT'])
        # Launch through the Windows shell, detached from this packaged
        # process. A direct Popen child inherited the PyInstaller process
        # context and Edge stayed on a non-executing URL title page.
        try:
            # CRITICAL: never inherit PyInstaller's extraction directory or
            # private environment. Edge's renderer otherwise crashes
            # (Inspector.targetCrashed). Launch from a neutral cwd with a
            # detached process group.
            clean_env={k:v for k,v in os.environ.items() if not k.startswith('_PYI') and k not in ('_MEIPASS','_MEIPASS2','MCSTUDIO_DEBUG_PORT')}
            flags=[x for x in flags if not x.startswith('--remote-debugging-port=')]
            if os.environ.get('MCSTUDIO_DEBUG_PORT'): flags.append('--remote-debugging-port='+os.environ['MCSTUDIO_DEBUG_PORT'])
            subprocess.Popen(['cmd.exe','/d','/s','/c','start "" '+subprocess.list2cmdline(flags)],cwd=tempfile.gettempdir(),env=clean_env,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        except Exception as exc:
            launch_log('Edge app launch failed: '+repr(exc)); os.startfile(url); fallback_used=True
    else:
        launch_log('Edge not found; using default browser'); os.startfile(url); fallback_used=True
    try:
        # Do not tie server lifetime to the Edge launcher process: Edge may
        # hand off to another process and exit immediately. The local page
        # sends a lightweight ping every 2s; stop after 25s without heartbeat.
        while time.time()-server.last_ping<25:
            # If the private Edge app did not load and send a heartbeat within
            # 12s (policy/AV/admin token/Edge unavailable), use the system's
            # default browser as a safe fallback. The same local UI opens.
            if not fallback_used and not server.seen_ping and time.time()-started>12:
                launch_log('No heartbeat from private Edge app; opening default browser'); os.startfile(url); fallback_used=True
            time.sleep(.4)
    except KeyboardInterrupt: pass
    server.shutdown()

def backend_main():
    """Pure stdlib backend for Electron: print loopback port, stay until killed."""
    api=Api(); server=ThreadingHTTPServer(('127.0.0.1',0),Handler); server.api=api; server.daemon_threads=True
    threading.Thread(target=server.serve_forever,daemon=True).start()
    sys.stdout.write(json.dumps({'port':server.server_address[1]})+'\n'); sys.stdout.flush()
    while True: time.sleep(1)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def send(self,data,ctype='application/json; charset=utf-8',code=200):
        if not isinstance(data,(bytes,bytearray)): data=json.dumps(data,ensure_ascii=False).encode('utf-8')
        self.send_response(code); self.send_header('Content-Type',ctype); self.send_header('Content-Length',str(len(data))); self.send_header('Cache-Control','no-store'); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        path=self.path.split('?')[0].lstrip('/')
        if path in ('','index.html'): path='index.html'
        if not any(path.endswith(x) for x in ('.html','.css','.js')) or '..' in path: return self.send({'error':'not found'},code=404)
        try:
            p=Path(resource(path)); data=p.read_bytes(); self.send(data,{'html':'text/html; charset=utf-8','css':'text/css; charset=utf-8','js':'text/javascript; charset=utf-8'}[p.suffix[1:]])
        except Exception: self.send({'error':'not found'},code=404)
    def do_POST(self):
        try:
            method=self.path.rsplit('/',1)[-1]; n=int(self.headers.get('Content-Length','0'))
            if n>64*1024*1024: return self.send({'ok':False,'error':'请求过大'})
            args=json.loads(self.rfile.read(n) or b'{}'); api=self.server.api
            if method=='ping':
                self.server.last_ping=time.time(); self.server.seen_ping=True; return self.send({'ok':True})
            if method=='upload':
                name=os.path.basename(args[0]); safe=re_safe(name); d=data_dir()/'imports'; d.mkdir(exist_ok=True); p=d/(str(int(time.time()*1000))+'_'+safe); p.write_bytes(base64.b64decode(args[1])); out=api.load_path(str(p)); return self.send(out)
            if method=='upload_part':
                name=os.path.basename(args[0]); safe=re_safe(name); d=data_dir()/'imports'; d.mkdir(exist_ok=True); p=d/(str(int(time.time()*1000))+'_'+safe); p.write_bytes(base64.b64decode(args[1])); return self.send(api.add_part(str(p)))
            if method=='choose_output_dir':
                import tkinter as tk
                from tkinter import filedialog
                root=tk.Tk(); root.withdraw(); root.attributes('-topmost',True); p=filedialog.askdirectory(initialdir=str(Path.home()/'Documents')); root.destroy(); return self.send(p or None)
            if method=='import_preset':
                import tkinter as tk
                from tkinter import filedialog
                root=tk.Tk(); root.withdraw(); root.attributes('-topmost',True); p=filedialog.askopenfilename(filetypes=[('JSON','*.json')]); root.destroy()
                if not p: return self.send(None)
                rules=json.loads(open(p,'r',encoding='utf-8').read()); name=os.path.basename(p).rsplit('.',1)[0]; api.save_preset(name,rules); return self.send({'ok':True,'name':name,'rules':rules})
            if method=='export_preset': return self.send({'rules':api.load_presets().get(args.get('name',''),{}),'name':args.get('name','preset')})
            if method in ('choose_file','choose_save_file'): return self.send(None)
            fn=getattr(api,method,None)
            if not callable(fn): return self.send({'ok':False,'error':'unknown RPC '+method})
            self.send(fn(*args))
        except Exception as e: self.send({'ok':False,'error':str(e),'trace':traceback.format_exc()})

def re_safe(name):
    return ''.join(c for c in name if c.isalnum() or c in '._-')[:120] or 'structure'

if __name__=='__main__': main()
