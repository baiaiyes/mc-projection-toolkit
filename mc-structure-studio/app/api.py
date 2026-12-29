"""pywebview bridge for MC Structure Studio."""
import json, os, sys, tempfile, time, traceback
from pathlib import Path
from .core import engine
from .core.nbt_io import NbtError

APP='MCStructureStudio'
def data_dir():
    bases=[os.environ.get('APPDATA'),os.environ.get('LOCALAPPDATA'),tempfile.gettempdir()]
    for base in bases:
        if not base: continue
        p=Path(base)/APP
        try:
            p.mkdir(parents=True,exist_ok=True); probe=p/'.write-probe'; probe.write_text('ok'); probe.unlink(); return p
        except OSError: continue
    raise PermissionError('没有可写的应用数据目录')
def recent_path(): return data_dir()/'recent.json'
def preset_path(): return data_dir()/'mappings.json'

class Api:
    def __init__(self): self._window=None; self._current=None; self._current_path=None; self._parts=[]; self._part_seq=0; self._origin_ref=None
    def _parts_summary(self): return [{'id':p['id'],'name':p['name'],'size':p['canonical']['size'],'blocks':len(p['canonical']['blocks']),'offset':p['offset'],'origin':p['canonical'].get('source',{}).get('worldOrigin'),'footprint':sorted({(b['pos'][0],b['pos'][2]) for b in p['canonical']['blocks']})} for p in self._parts]
    def add_part(self,path):
        try:
            c=engine.load_file(path); self._part_seq+=1; pid=f'part{self._part_seq}'; origin=c.get('source',{}).get('worldOrigin')
            if origin:
                if self._origin_ref is None: self._origin_ref=origin
                offset=[origin[a]-self._origin_ref[a] for a in range(3)]
            else:
                # No world origin: append to the right of the current row.
                offset=[max((p['offset'][0]+p['canonical']['size'][0] for p in self._parts),default=0)+1,0,0]
            self._parts.append({'id':pid,'name':os.path.basename(path).rsplit('.',1)[0],'canonical':c,'offset':offset}); return {'ok':True,'parts':self._parts_summary()}
        except Exception as e: return {'ok':False,'error':str(e)}
    def parts(self): return self._parts_summary()
    def update_part(self,pid,offset):
        if len(offset)!=3: return {'ok':False,'error':'偏移必须为XYZ三个整数'}
        for p in self._parts:
            if p['id']==pid: p['offset']=[int(x) for x in offset]; return {'ok':True,'parts':self._parts_summary()}
        return {'ok':False,'error':'未找到结构片'}
    def reorder_part(self,pid,delta):
        i=next((i for i,p in enumerate(self._parts) if p['id']==pid),-1)
        if i<0: return {'ok':False,'error':'未找到结构片'}
        j=max(0,min(len(self._parts)-1,i+int(delta))); self._parts[i],self._parts[j]=self._parts[j],self._parts[i]; return {'ok':True,'parts':self._parts_summary()}
    def remove_part(self,pid):
        self._parts=[p for p in self._parts if p['id']!=pid]; return {'ok':True,'parts':self._parts_summary()}
    def clear_parts(self): self._parts=[]; self._origin_ref=None; return {'ok':True,'parts':[]}
    def assemble(self,payload):
        try:
            if not self._parts: return {'ok':False,'error':'请先添加至少一个结构片'}
            c=engine.assemble_parts(self._parts,payload.get('name') or 'assembled',payload.get('overlap','error')); self._current=c; self._current_path=None; st=engine.stats(c)
            return {'ok':True,'canonical':c,'stats':st}
        except Exception as e: return {'ok':False,'error':str(e)}
    def _dialog(self,kind,ft=None,save=None):
        import webview
        return self._window.create_file_dialog(webview.FileDialog.OPEN if kind=='open' else (webview.FileDialog.FOLDER if kind=='folder' else webview.FileDialog.SAVE),file_types=ft,allow_multiple=False,save_filename=save)
    def recent(self):
        try: return json.loads(recent_path().read_text('utf-8'))
        except Exception: return []
    def bootstrap(self):
        return {'recent':self.recent(),'presets':self.load_presets(),'logDir':str(data_dir()/'logs'),'outputDir':str(Path.home()/'Documents'),'version':'1.0.0'}
    def choose_file(self):
        r=self._dialog('open',('Minecraft structures (*.mcstructure;*.nbt;*.litematic;*.mcproj)','*.mcstructure;*.nbt;*.litematic;*.mcproj'))
        return r[0] if isinstance(r,(list,tuple)) else r
    def choose_output_dir(self):
        r=self._dialog('folder'); return r[0] if isinstance(r,(list,tuple)) else r
    def choose_save_file(self,name,ext):
        r=self._dialog('save',ft=f'(*.{ext})',save=name+'.'+ext); return r[0] if isinstance(r,(list,tuple)) else r
    def open_folder(self,path):
        if path and os.path.exists(path):
            if os.path.isfile(path): path=os.path.dirname(path)
            os.startfile(path); return True
        return False
    def list_regions(self,path):
        try: return {'ok':True,'regions':engine.list_litematic_regions(open(path,'rb').read())}
        except Exception as e: return {'ok':False,'error':str(e)}
    def load_path(self,path,region=None):
        try:
            if not path: return {'ok':False,'error':'未选择文件'}
            if path.lower().endswith('.mcproj'):
                c=json.loads(open(path,'r',encoding='utf-8').read()); fmt='mcproj'
            else: c=engine.load_file(path,region); fmt=c['source']['format']
            if fmt in ('java_nbt','litematic','mcstructure'):
                try:
                    _pv,_pw=engine.convert(c,'java_nbt' if fmt=='mcstructure' else 'mcstructure',{'unknown':'skip'}); c['unknownBlocks']=_pv.get('unknownBlocks',[]); c['mappingPreviewWarnings']=_pv.get('warnings',[])
                except Exception: pass
            st=engine.stats(c); self._current=c; self._current_path=path
            rec=self.recent(); rec=[x for x in rec if x.get('path')!=path]; rec.insert(0,{'path':path,'name':c['name'],'format':fmt,'time':time.strftime('%Y-%m-%d %H:%M')}); recent_path().write_text(json.dumps(rec[:12],ensure_ascii=False,indent=2),'utf-8')
            regions=engine.list_litematic_regions(open(path,'rb').read()) if path.lower().endswith('.litematic') else []
            return {'ok':True,'canonical':c,'stats':st,'regions':regions}
        except Exception as e: return {'ok':False,'error':str(e),'trace':traceback.format_exc()}
    def load_presets(self):
        try: return json.loads(preset_path().read_text('utf-8'))
        except Exception: return {'默认（内置）':{}}
    def save_preset(self,name,rules):
        p=self.load_presets(); p[name]=rules; preset_path().write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf-8'); return {'ok':True,'presets':p}
    def export_preset(self,name):
        p=self.load_presets(); rules=p.get(name,{}); r=self._dialog('save',save=name+'.json')
        if not r: return None
        path=r[0] if isinstance(r,(list,tuple)) else r; open(path,'w',encoding='utf-8').write(json.dumps(rules,ensure_ascii=False,indent=2)); return path
    def import_preset(self):
        r=self._dialog('open',('JSON (*.json)','*.json'))
        if not r: return None
        path=r[0] if isinstance(r,(list,tuple)) else r; rules=json.loads(open(path,'r',encoding='utf-8').read()); name=os.path.basename(path).rsplit('.',1)[0]; self.save_preset(name,rules); return {'ok':True,'name':name,'rules':rules}
    def convert(self,payload):
        try:
            c=self._current
            if not c: return {'ok':False,'error':'请先加载结构'}
            target=payload.get('target'); outdir=payload.get('outDir'); fname=payload.get('fileName') or c['name']
            if not outdir: return {'ok':False,'error':'请选择输出目录'}
            if not engine.re.fullmatch(r'[^\\/:*?"<>|]+',fname): return {'ok':False,'error':'文件名包含非法字符'}
            ext={'mcstructure':'.mcstructure','java_nbt':'.nbt','mcproj':'.mcproj'}[target]
            out=os.path.join(outdir,fname+ext)
            if self._current_path and os.path.abspath(out)==os.path.abspath(self._current_path): return {'ok':False,'error':'拒绝覆盖原始输入文件'}
            opts=payload.get('options',{}); presetname=payload.get('preset','默认（内置）'); rules=self.load_presets().get(presetname,{})
            logs=[]
            def step(s): logs.append(s)
            step('验证目标格式与文件名…'); conv,warn=engine.convert(c,target,opts,rules); step(f'已生成目标 canonical：{len(conv["blocks"])} 方块 / {len(conv["palette"])} 调色板项')
            logs.append('应用映射和未识别策略…'); res=engine.export_canonical(conv,target,out,opts); step('写入输出文件并校验大小…')
            report={'ok':True,'target':target,'path':out,'bytes':res['bytes'],'logs':logs,'warnings':warn,'unknownBlocks':res['unknownBlocks'],'stats':res['stats'],'elapsedMs':0}
            open(os.path.join(outdir,fname+'.report.json'),'w',encoding='utf-8').write(json.dumps(report,ensure_ascii=False,indent=2)); return report
        except Exception as e: return {'ok':False,'error':str(e),'trace':traceback.format_exc()}
