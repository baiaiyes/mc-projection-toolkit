"""Canonical model, three readers, mapping, transforms, writers and reports."""
import gzip, hashlib, os, re
from collections import Counter
from .nbt_io import *

FACING={'north':0,'east':1,'south':2,'west':3}
def unid(n): return n.split(':',1)[-1]
def props(c):
    return (c.get('Properties') or {}) if isinstance(c,dict) else {}
def counts_blocks(blocks): return len(blocks)

def canonical(name,filename,fmt,version,size,palette,blocks,entities,regions,**extra):
    c={'schemaVersion':1,'name':name,'source':{'filename':filename,'format':fmt,'formatVersion':version,'detectedBy':'gzip magic + NBT root fields','sha256':extra.get('sha256','')},'size':size,'coordinateSystem':'local integer cells, origin [0,0,0]','palette':palette,'blocks':blocks,'entities':entities,'regions':regions,'warnings':extra.get('warnings',[]),'unknownBlocks':[],'blockEntityCount':sum(1 for b in blocks if b.get('nbt')),'createdAt':extra.get('createdAt','')}
    return c

def read_java(data,filename):
    v,le,_=detect_and_decode(data); size=[int(x) for x in v['size']]; sx,sy,sz=size
    pal=[{'index':i,'id':p['Name'],'states':dict(props(p))} for i,p in enumerate(v.get('palette',[]))]
    blocks=[]
    for b in v.get('blocks',[]):
        x,y,z=map(int,b['pos']); pi=int(b['state'])
        item={'pos':[x,y,z],'paletteIndex':pi}
        if 'nbt' in b: item['nbt']=b['nbt']
        blocks.append(item)
    ents=[{'id':e.get('nbt',{}).get('id','unknown'),'pos':[float(x) for x in e.get('pos',[0,0,0])],'blockPos':[int(x) for x in e.get('blockPos',[0,0,0])],'nbt':e.get('nbt',{})} for e in v.get('entities',[])]
    return canonical(filename.rsplit('.',1)[0],filename,'java_nbt',f"DataVersion {v.get('DataVersion','unknown')}",size,pal,blocks,ents,[],sha256=hashlib.sha256(data).hexdigest(),warnings=[])

def read_mcstructure(data,filename):
    v,le,_=detect_and_decode(data); st=v['structure']; size=[int(x) for x in v['size']]; sx,sy,sz=size
    if v.get('compression')==1 and isinstance(st,list):
        st=decode(zlib.decompress(bytes(x&255 for x in st)),True)
    rawpal=st['palette']['default']['block_palette']; pal=[{'index':i,'id':p.get('name','minecraft:unknown'),'states':dict(p.get('states') or {})} for i,p in enumerate(rawpal)]
    inds=st.get('block_indices',[]); primary=inds[0] if inds else []; warnings=[]
    if len(inds)>1 and any(x!=-1 for x in inds[1]): warnings.append('次级 layer 中的 waterlogging/额外值已读取但未作为独立方块导出')
    blocks=[]
    for i,pi in enumerate(primary):
        pi=int(pi)
        if pi<0: continue
        if pi>=len(pal): raise NbtError(f'BAD_PALETTE_INDEX: {pi}')
        z=i%sz; y=(i//sz)%sy; x=i//(sz*sy); blocks.append({'pos':[x,y,z],'paletteIndex':pi})
    pd=st['palette']['default'].get('block_position_data') or {}
    bypos={tuple(b['pos']):b for b in blocks}
    for key,entry in pd.items():
        i=int(key); z=i%sz; y=(i//sz)%sy; x=i//(sz*sy)
        if entry.get('block_entity_data'): bypos.get((x,y,z),{} )['nbt']=entry['block_entity_data']
    ents=[]
    for e in st.get('entities',[]):
        ents.append({'id':e.get('identifier',e.get('id','unknown')),'pos':[float(x) for x in e.get('pos',[0,0,0])],'nbt':e})
    out=canonical(filename.rsplit('.',1)[0],filename,'mcstructure',f"format_version {v.get('format_version',1)}",size,pal,blocks,ents,[],sha256=hashlib.sha256(data).hexdigest(),warnings=warnings)
    if isinstance(v.get('structure_world_origin'),list): out['source']['worldOrigin']=[int(x) for x in v['structure_world_origin']]
    return out

def _read_lit_region(r,limits=None):
    pal=[]
    for e in r['BlockStatePalette']:
        pal.append((e['Name'],{k:str(v) for k,v in (e.get('Properties') or {}).items()}))
    sx,sy,sz=[abs(int(r['Size'][k])) for k in ('x','y','z')]; vol=sx*sy*sz
    bits=max(2,(len(pal)-1).bit_length()) if len(pal)>1 else 2; mask=(1<<bits)-1; longs=r['BlockStates']; out={}
    for i in range(vol):
        bit=i*bits; wi=bit>>6; sh=bit&63; val=(longs[wi]&((1<<64)-1))>>sh
        if sh+bits>64: val|=(longs[wi+1]&((1<<64)-1))<<(64-sh)
        pi=val&mask
        if pi>=len(pal): raise NbtError(f'BAD_PALETTE_INDEX: region palette index {pi}')
        if unid(pal[pi][0]) in ('air','cave_air','void_air'): continue
        x=i%sx; z=(i//sx)%sz; y=i//(sx*sz); out[(x,y,z)]=pi
    return pal,out,(sx,sy,sz)

def list_litematic_regions(data):
    v,le,_=detect_and_decode(data); out=[]
    for name,r in v.get('Regions',{}).items():
        out.append({'name':name,'position':[int(r['Position'][k]) for k in 'xyz'],'signedSize':[int(r['Size'][k]) for k in 'xyz'],'paletteCount':len(r.get('BlockStatePalette',[])),'entities':len(r.get('Entities',[]))})
    return out

def read_litematic(data,filename,region=None):
    v,le,_=detect_and_decode(data); regs=v.get('Regions',{}); names=list(regs)
    if region and region in regs: names=[region]
    if not names: raise NbtError('BAD_LITEMATIC: no Regions')
    info=[]; unionmin=[10**12]*3; unionmax=[-10**12]*3; prepared=[]
    for name in names:
        r=regs[name]; pos=[int(r['Position'][k]) for k in 'xyz']; signed=[int(r['Size'][k]) for k in 'xyz']; dims=[abs(x) for x in signed]; mn=[pos[i]+signed[i]+1 if signed[i]<0 else pos[i] for i in range(3)]; mx=[mn[i]+dims[i]-1 for i in range(3)]
        for i in range(3): unionmin[i]=min(unionmin[i],mn[i]); unionmax[i]=max(unionmax[i],mx[i])
        prepared.append((name,mn,r)); info.append({'name':name,'position':pos,'signedSize':signed,'blocks':0})
    size=[unionmax[i]-unionmin[i]+1 for i in range(3)]; pal=[]; pmap={}; cells={}; ents=[]; warnings=[]
    for idx,(name,mn,r) in enumerate(prepared):
        lp,local,dims=_read_lit_region(r); info[idx]['blocks']=len(local); remap=[]
        for nm,st in lp:
            key=(nm,tuple(sorted(st.items())))
            if key not in pmap: pmap[key]=len(pal); pal.append({'index':pmap[key],'id':nm,'states':st})
            remap.append(pmap[key])
        for (x,y,z),pi in local.items():
            gp=[mn[0]+x-unionmin[0],mn[1]+y-unionmin[1],mn[2]+z-unionmin[2]]; cells[tuple(gp)]=remap[pi]  # later non-air region wins
        for e in r.get('Entities',[]):
            p=e.get('Pos'); ep=[float(x) for x in p[:3]] if isinstance(p,list) and len(p)>=3 else [0,0,0]
            ents.append({'id':e.get('id',e.get('Id','unknown')),'pos':ep,'nbt':e})
    blocks=[{'pos':list(k),'paletteIndex':v} for k,v in cells.items()]
    if len(names)>1: warnings.append(f'已合并 {len(names)} 个 Region；后写非空气覆盖先前方块，空气不擦除；坐标归一到并集最小角')
    if ents: warnings.append(f'{len(ents)} 个源实体将保留在项目数据中；是否写入目标由“包含实体”决定')
    return canonical(filename.rsplit('.',1)[0],filename,'litematic',f"Litematica v{v.get('Version')} / DataVersion {v.get('MinecraftDataVersion')}",size,pal,blocks,ents,info,sha256=hashlib.sha256(data).hexdigest(),warnings=warnings)

def load_file(path,region=None):
    data=open(path,'rb').read(); v,le,_=detect_and_decode(data)
    if 'Regions' in v: return read_litematic(data,os.path.basename(path),region)
    if 'DataVersion' in v and 'blocks' in v: return read_java(data,os.path.basename(path))
    return read_mcstructure(data,os.path.basename(path))

# ---- mapping -------------------------------------------------------------
JAVA2BED={'grass_block':'grass_block','snow':'snow_layer','dirt_path':'dirt_path','cobweb':'web','torch':'torch','wall_torch':'torch','soul_torch':'soul_torch','redstone_torch':'redstone_torch','redstone_wall_torch':'redstone_torch','chain':'chain','end_rod':'end_rod','lantern':'lantern','soul_lantern':'soul_lantern','water':'water','nether_portal':'portal','oak_planks':'oak_planks','spruce_planks':'spruce_planks','dark_oak_planks':'dark_oak_planks','warped_planks':'warped_planks','stone_bricks':'stone_bricks','glass':'glass','white_stained_glass':'white_stained_glass','brown_stained_glass':'brown_stained_glass','sea_lantern':'sea_lantern'}
SKIP={'air','cave_air','void_air','structure_void','barrier','light','moving_piston','lava','flowing_lava','flowing_water','bubble_column'}
def map_java(name,st):
    b=unid(name); s=dict(st)
    if not str(name).startswith('minecraft:'): return None,'non-vanilla namespace'
    if b in ('water',) and str(s.get('level','0'))!='0': return None,'flowing water skipped'
    if b in SKIP: return None,'skipped'
    known=set(JAVA2BED)|{'stone','cobblestone','dirt','sand','gravel','oak_log','spruce_log','dark_oak_log','warped_stem','stripped_oak_log','stripped_spruce_log','stripped_dark_oak_log','stripped_warped_stem','quartz_block','quartz_stairs','quartz_slab','smooth_quartz_slab','white_concrete','brown_carpet','cyan_carpet','white_carpet','yellow_carpet','cobblestone_wall','iron_bars','glowstone','gold_block','anvil','chest','bell','composter','observer','sticky_piston','piston_head','stone_button','repeater','daylight_detector','redstone_lamp','redstone_wire','sea_pickle','honey_block','obsidian','polished_granite','rose_bush','lilac','peony','vine','kelp','kelp_plant','seagrass','fire_coral','horn_coral','bubble_coral','brain_coral','tube_coral_fan','potted_blue_orchid','potted_poppy','potted_cactus','oak_leaves','oak_trapdoor','spruce_trapdoor','dark_oak_trapdoor','warped_trapdoor','warped_door','oak_door','spruce_door','oak_fence','dark_oak_fence','spruce_fence','warped_fence','warped_fence_gate','dark_oak_fence_gate','spruce_stairs','dark_oak_stairs','warped_stairs','spruce_slab','warped_slab','warped_stairs','dark_oak_planks'}
    if b not in known and not b.endswith(('_stairs','_slab','_door','_trapdoor','_fence','_fence_gate','_wall','_planks')):
        return None,'unmapped Java block ID'
    target=JAVA2BED.get(b,b)
    # common state translations
    out={}
    if b.endswith('_slab'):
        if s.get('type')=='double': target=b[:-5]+'_double_slab'
        elif s.get('type')=='top': out['minecraft:vertical_half']='top'
    if b.endswith('_stairs'):
        f=s.get('facing','north'); out['weirdo_direction']={'east':0,'west':1,'south':2,'north':3}.get(f,3); out['upside_down_bit']=1 if s.get('half')=='top' else 0
    if b.endswith('_door'):
        if 'facing' in s: out['minecraft:cardinal_direction']=s['facing']
        if 'open' in s: out['open_bit']=1 if str(s['open']).lower() in ('true','1') else 0
        if 'half' in s: out['upper_block_bit']=1 if s.get('half')=='upper' else 0
        if 'hinge' in s: out['door_hinge_bit']=1 if s.get('hinge')=='right' else 0
    if b.endswith('_trapdoor'):
        if 'facing' in s: out['direction']={'west':0,'east':1,'north':2,'south':3}.get(s['facing'],0)
        if 'open' in s: out['open_bit']=1 if str(s['open']).lower() in ('true','1') else 0
        if 'half' in s: out['upside_down_bit']=1 if s.get('half')=='top' else 0
    if b.endswith(('_log','_wood')) or b in ('log','wood','bamboo_block'):
        if 'axis' in s: out['pillar_axis']=s['axis']
    if target=='portal': out={'portal_axis':s.get('axis','z')}
    if target=='water': out={'liquid_depth':0}
    return ('minecraft:'+target,out),None

def map_bedrock(name,st):
    b=unid(name); s=dict(st)
    if b in ('air','cave_air','void_air','barrier','structure_void','light','light_block'): return None,'skipped'
    if b in ('water','flowing_water') and int(s.get('liquid_depth',0))!=0: return None,'flowing water skipped'
    if b=='water': return ('minecraft:water',{'level':'0'}),None
    target=b; out={}
    rev={v:k for k,v in JAVA2BED.items()}; target=rev.get(b,b)
    if b.endswith('_double_slab'): target=b[:-12]+'_slab'; out['type']='double'
    elif b.endswith('_slab'): target=b[:-5]+'_slab'; out['type']='top' if s.get('minecraft:vertical_half')=='top' or s.get('vertical_half')=='top' else 'bottom'
    if b.endswith('_stairs'):
        target=b[:-7]+'_stairs'; out['facing']={0:'east',1:'west',2:'south',3:'north'}.get(int(s.get('weirdo_direction',0)),'north'); out['half']='top' if s.get('upside_down_bit') else 'bottom'; out['shape']='straight'
    if b.endswith('_door'):
        target=b[:-5]+'_door'; out['facing']=s.get('minecraft:cardinal_direction',s.get('cardinal_direction','north')); out['half']='upper' if s.get('upper_block_bit') else 'lower'; out['open']='true' if s.get('open_bit') else 'false'; out['hinge']='right' if s.get('door_hinge_bit') else 'left'
    if b.endswith('_trapdoor'):
        target=b[:-9]+'_trapdoor'; out['facing']={0:'west',1:'east',2:'north',3:'south'}.get(int(s.get('direction',0)),'north'); out['half']='top' if s.get('upside_down_bit') else 'bottom'; out['open']='true' if s.get('open_bit') else 'false'
    if b.endswith(('_log','_wood','_stem')) or b in ('log','wood'): 
        if 'pillar_axis' in s: out['axis']=s['pillar_axis']
    if b=='portal': target='nether_portal'; out['axis']=s.get('portal_axis','z')
    return ('minecraft:'+target,out),None

def transformed_coords(size,rot,mirror):
    sx,sy,sz=size
    def tf(p):
        x,y,z=p
        if mirror=='x': x=sx-1-x
        elif mirror=='z': z=sz-1-z
        if rot==90: nx,nz=sz-1-z,x
        elif rot==180: nx,nz=sx-1-x,sz-1-z
        elif rot==270: nx,nz=z,sx-1-x
        else: nx,nz=x,z
        return [nx,y,nz]
    ns=[sz,sy,sx] if rot in (90,270) else [sx,sy,sz]
    return tf,ns

def convert(c,target,opts=None,preset=None):
    opts=opts or {}; preset=preset or {}; warnings=list(c.get('warnings',[])); entities=[]
    def mapid(i):
        pid=i.get('id',''); st=i.get('states',{})
        if pid in preset:
            v=preset[pid]
            if isinstance(v,str): return (v if ':' in v else 'minecraft:'+v),{}
            return v.get('id',pid),v.get('states',{})
        if target=='mcstructure':
            return map_java(pid,st) if c['source']['format']!='mcstructure' else ((pid,st) if unid(pid) not in SKIP else (None,None))
        if target=='java_nbt':
            return map_bedrock(pid,st) if c['source']['format']=='mcstructure' else ((pid,st) if unid(pid) not in SKIP else (None,None))
        return (pid,st),None
    # transform + target palette
    rot=int(opts.get('rotation',0)); mirror=opts.get('mirror','none'); tf,newsize=transformed_coords(c['size'],rot,mirror)
    if target=='mcproj':
        import copy; out=copy.deepcopy(c); out['name']=opts.get('name',c['name']); out['size']=newsize; out['blocks']=[{'pos':tf(b['pos']),'paletteIndex':b['paletteIndex'],**({'nbt':b['nbt']} if opts.get('includeBlockEntities',True) and 'nbt' in b else {})} for b in out['blocks']]; out['entities']=[{**e,'pos':[float(x) for x in tf([int(v) for v in e.get('pos',[0,0,0])])]} for e in out['entities']] if opts.get('includeEntities',True) else []; return out,warnings
    pal=[]; pmap={}; blocks=[]; unknown=[]
    for old in c['palette']:
        res,reason=mapid(old);
        if res is None:
            if unid(old['id']) in SKIP or reason: warnings.append(f"{old['id']}：{reason or 'skipped'}") ; mapped=None
            else: mapped=None
        else: mapped=res
        if mapped is None:
            unknown.append(old['id'])
            if opts.get('unknown','skip')=='error': raise ValueError(f"UNKNOWN_BLOCK: {old['id']}")
            if opts.get('unknown')=='placeholder': mapped=('minecraft:magenta_concrete',{})
            else: pmap[old['index']]=None; continue
        key=(mapped[0],tuple(sorted(mapped[1].items()))); 
        if key not in pmap: pmap[key]=len(pal); pal.append({'index':len(pal),'id':mapped[0],'states':mapped[1]})
        pmap[old['index']]=pmap[key]
    for b in c['blocks']:
        ni=pmap.get(b['paletteIndex'])
        if ni is None: continue
        nb={'pos':tf(b['pos']),'paletteIndex':ni}
        if opts.get('includeBlockEntities',True) and 'nbt' in b: nb['nbt']=b['nbt']
        blocks.append(nb)
    if opts.get('includeEntities',True):
        for e in c.get('entities',[]):
            ne=dict(e); ne['pos']=[float(x) for x in tf([int(v) for v in e.get('pos',[0,0,0])])]; entities.append(ne)
    out=canonical(opts.get('name',c['name']),c['source']['filename'],target,'canonical export',newsize,pal,blocks,entities,c.get('regions',[]),warnings=warnings,sha256=c['source'].get('sha256','')); out['unknownBlocks']=sorted(set(unknown)); out['mappingStats']={'inputPalette':len(c['palette']),'mappedPalette':len(pal),'unknown':len(set(unknown))}; return out,warnings

def write_java(c,path):
    rawpal=[]; states={}
    for p in c['palette']:
        rawpal.append({'Name':p['id'],'Properties':{k:str(v) for k,v in p['states'].items()}})
    blocks=[]
    for b in c['blocks']:
        q={'pos':b['pos'],'state':b['paletteIndex']}
        if 'nbt' in b: q['nbt']=b['nbt']
        blocks.append(q)
    ents=[{'pos':[float(x) for x in e.get('pos',[0,0,0])],'blockPos':[int(v) for v in e.get('blockPos',[0,0,0])] if 'blockPos' in e else [int(v) for v in e.get('pos',[0,0,0])],'nbt':e.get('nbt',{'id':e['id']})} for e in c.get('entities',[])]
    root={'DataVersion':4325,'size':c['size'],'palette':rawpal,'blocks':blocks,'entities':ents}
    data=gzip.compress(encode(root,False),mtime=0); open(path,'wb').write(data)

def write_mcstructure(c,path):
    sx,sy,sz=c['size']; vol=sx*sy*sz; pal=[{'name':'minecraft:air','states':{},'version':18153473}]; idxmap={}; array=[-1]*vol
    for p in c['palette']:
        key=(p['id'],tuple(sorted(p['states'].items()))); 
        if key not in idxmap: idxmap[key]=len(pal); pal.append({'name':p['id'],'states':{k:v for k,v in p['states'].items()},'version':18153473})
    posdata={}
    for b in c['blocks']:
        x,y,z=b['pos']; i=(x*sy+y)*sz+z; array[i]=idxmap[(c['palette'][b['paletteIndex']]['id'],tuple(sorted(c['palette'][b['paletteIndex']]['states'].items())))]
        if 'nbt' in b: posdata[str(i)]={'block_entity_data':b['nbt']}
    root={'format_version':1,'size':c['size'],'structure_world_origin':[0,0,0],'structure':{'block_indices':[array,[-1]*vol],'entities':[e.get('nbt',{'identifier':e['id'],'pos':e.get('pos',[0,0,0])}) for e in c.get('entities',[])],'palette':{'default':{'block_palette':pal,'block_position_data':posdata}}}}
    open(path,'wb').write(encode(root,True))

def stats(c):
    cnt=Counter(c['palette'][b['paletteIndex']]['id'] for b in c['blocks']); layers=Counter(b['pos'][1] for b in c['blocks']); return {'blocks':len(c['blocks']),'palette':len(c['palette']),'entities':len(c['entities']),'unknown':len(c.get('unknownBlocks',[])),'layers':dict(sorted(layers.items())),'topBlocks':cnt.most_common(30)}

def assemble_parts(parts,name='assembled',overlap='error'):
    """Assemble canonical pieces. offsets are integer world offsets chosen in UI.
    Bounds include each piece's declared (including empty margin) size; chunks are
    normalized so the merged bounding box starts at [0,0,0]. Non-air overlap is
    detected in list order: later wins or raises, never silently merged."""
    if not parts: raise ValueError('EMPTY_ASSEMBLY: 至少添加一个结构片')
    mins=[10**15,10**15,10**15]; maxs=[-10**15,-10**15,-10**15]
    for i,p in enumerate(parts):
        off=p.get('offset',[0,0,0])
        if len(off)!=3 or not all(isinstance(v,int) for v in off): raise ValueError(f'BAD_OFFSET: 第{i+1}片偏移必须是整数XYZ')
        for a in range(3):
            mins[a]=min(mins[a],off[a]); maxs[a]=max(maxs[a],off[a]+p['canonical']['size'][a])
    origin=mins; size=[maxs[a]-mins[a] for a in range(3)]; pal=[]; pmap={}; cells={}; warnings=[]; regions=[]; ents=[]
    for i,part in enumerate(parts):
        c=part['canonical']; off=part.get('offset',[0,0,0]); localOrigin=[off[a]-origin[a] for a in range(3)]; remap=[]
        for p in c['palette']:
            key=(p['id'],tuple(sorted((p.get('states') or {}).items())))
            if key not in pmap: pmap[key]=len(pal); pal.append({'index':pmap[key],'id':p['id'],'states':dict(p.get('states') or {})})
            remap.append(pmap[key])
        conflicts=0
        for b in c['blocks']:
            pos=[localOrigin[a]+b['pos'][a] for a in range(3)]; key=tuple(pos)
            if key in cells:
                conflicts+=1
                if overlap=='error': raise ValueError(f'PIECE_OVERLAP: 第{i+1}片「{part["name"]}」与已放置方块重叠于 {pos}；可后退或改用后放覆盖')
                if overlap=='first': continue
            nb={'pos':pos,'paletteIndex':remap[b['paletteIndex']]}
            if 'nbt' in b: nb['nbt']=b['nbt']
            cells[key]=nb
        if conflicts: warnings.append(f'第{i+1}片 {part["name"]}：{conflicts} 个非空气方块重叠，策略 {overlap}')
        regions.append({'name':part['name'],'position':off,'signedSize':c['size'],'assembledOrigin':localOrigin,'blocks':len(c['blocks'])})
        for e in c.get('entities',[]):
            ne=dict(e); ne['pos']=[float(localOrigin[a]+e.get('pos',[0,0,0])[a]) for a in range(3)]; ents.append(ne)
    blocks=list(cells.values()); out=canonical(name,'multiple pieces','assembled',f'{len(parts)} pieces',size,pal,blocks,ents,regions,warnings=warnings); out['assembly']={'pieceCount':len(parts),'order':[p['name'] for p in parts],'overlapPolicy':overlap,'normalizationOffset':[-v for v in origin]}; return out

def export_canonical(c,target,path,opts=None):
    os.makedirs(os.path.dirname(os.path.abspath(path)),exist_ok=True); tmp=path+'.tmp'
    if target=='mcproj':
        import json; open(tmp,'w',encoding='utf-8').write(json.dumps(c,ensure_ascii=False,indent=2))
    elif target=='java_nbt': write_java(c,tmp)
    elif target=='mcstructure': write_mcstructure(c,tmp)
    else: raise ValueError('UNSUPPORTED_TARGET: litematic export is not implemented in phase 1')
    os.replace(tmp,path); return {'ok':True,'path':path,'bytes':os.path.getsize(path),'warnings':c.get('warnings',[]),'unknownBlocks':c.get('unknownBlocks',[]),'stats':stats(c)}
