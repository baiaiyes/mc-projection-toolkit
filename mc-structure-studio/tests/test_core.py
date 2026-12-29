import os,sys,json
sys.path.insert(0,os.path.dirname(os.path.dirname(__file__)))
from app.core import engine
from app.core.nbt_io import NbtError
ROOT=os.path.dirname(os.path.dirname(__file__))
def sample(name): return engine.load_file(os.path.join(ROOT,'samples',name))
def test_three_readers():
    assert sample('bedrock_house_10x10x10.mcstructure')['size']==[10,10,10]
    assert len(sample('java_house_10x10x10.nbt')['blocks'])==490
    s=sample('skycity.litematic'); assert s['size']==[111,115,111] and len(s['regions'])==1
def test_3x4x5_roundtrip_and_transform(tmp_path):
    pal=[{'index':0,'id':'minecraft:stone','states':{}},{'index':1,'id':'minecraft:oak_stairs','states':{'facing':'east','half':'bottom'}}]
    c=engine.canonical('cube','x.nbt','java_nbt','test',[3,4,5],pal,[{'pos':[0,0,0],'paletteIndex':1},{'pos':[2,3,4],'paletteIndex':0}],[],[])
    mc,_=engine.convert(c,'mcstructure',{}); engine.write_mcstructure(mc,str(tmp_path/'a.mcstructure')); b=engine.load_file(str(tmp_path/'a.mcstructure')); assert b['size']==[3,4,5]
    moved,_=engine.convert(b,'java_nbt',{'rotation':90}); assert moved['size']==[5,4,3]
    assert sorted(tuple(x['pos']) for x in moved['blocks'])==[(0,3,2),(4,0,0)]
    back,_=engine.convert(b,'java_nbt',{}); assert {x['pos'][0] for x in back['blocks']}=={0,2}
def test_unknown_not_silent():
    pal=[{'index':0,'id':'example:mystery','states':{}}]; c=engine.canonical('x','x','java_nbt','test',[1,1,1],pal,[{'pos':[0,0,0],'paletteIndex':0}],[],[])
    out,_=engine.convert(c,'mcstructure',{'unknown':'skip'}); assert out['unknownBlocks']==['example:mystery'] and not out['blocks']
    ph,_=engine.convert(c,'mcstructure',{'unknown':'placeholder'}); assert ph['palette'][ph['blocks'][0]['paletteIndex']]['id']=='minecraft:magenta_concrete'
    try: engine.convert(c,'mcstructure',{'unknown':'error'}); raise AssertionError()
    except ValueError as e: assert 'UNKNOWN_BLOCK' in str(e)
def test_bad_file_rejected():
    try: engine.load_file(os.path.join(ROOT,'requirements.txt')); raise AssertionError()
    except NbtError: pass

def piece(name,id,blocks,size=[2,1,2]):
    c=engine.canonical(name,name+'.mcstructure','mcstructure','test',size,[{'index':0,'id':id,'states':{}}],[{'pos':list(p),'paletteIndex':0} for p in blocks],[],[])
    return {'name':name,'canonical':c,'offset':[0,0,0]}

def test_multi_piece_assemble_order_and_overlap():
    a=piece('A','minecraft:stone',[(0,0,0),(1,0,0)]); b=piece('B','minecraft:gold_block',[(0,0,0),(0,0,1)])
    a['offset']=[10,2,-3]; b['offset']=[12,2,-3]; c=engine.assemble_parts([a,b])
    assert c['size']==[4,1,2] and len(c['blocks'])==4
    assert sorted(tuple(x['pos']) for x in c['blocks'])==[(0,0,0),(1,0,0),(2,0,0),(2,0,1)]
    b['offset']=[11,2,-3]
    try: engine.assemble_parts([a,b]); raise AssertionError()
    except ValueError as e: assert 'PIECE_OVERLAP' in str(e)
    c=engine.assemble_parts([a,b],overlap='last'); pos=(1,0,0); bl=next(x for x in c['blocks'] if tuple(x['pos'])==pos); assert c['palette'][bl['paletteIndex']]['id']=='minecraft:gold_block'
