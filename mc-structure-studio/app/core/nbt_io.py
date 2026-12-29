"""Small bounded NBT reader/writer for MC Structure Studio (pure Python)."""
import gzip, io, struct, zlib

END,BYTE,SHORT,INT,LONG,FLOAT,DOUBLE,BYTE_ARRAY,STRING,LIST,COMPOUND,INT_ARRAY,LONG_ARRAY=range(13)

class NbtError(Exception): pass

class Reader:
    def __init__(self,data,little=False,limits=None):
        self.d=data; self.p=0; self.le=little; self.nodes=0; self.lim=limits or {}; self.maxdepth=self.lim.get('maxDepth',128); self.maxnodes=self.lim.get('maxNodes',20000000); self.maxcol=self.lim.get('maxCollection',30000000)
    def need(self,n):
        if n<0 or self.p+n>len(self.d): raise NbtError('TRUNCATED_NBT: NBT data ended unexpectedly')
    def u(self,n,signed=False):
        self.need(n); v=int.from_bytes(self.d[self.p:self.p+n], 'little' if self.le else 'big', signed=signed); self.p+=n; return v
    def i(self,n): return self.u(n,True)
    def f(self,n):
        self.need(n); v=struct.unpack('<f' if self.le else '>f',self.d[self.p:self.p+n])[0] if n==4 else struct.unpack('<d' if self.le else '>d',self.d[self.p:self.p+n])[0]; self.p+=n; return v
    def string(self):
        n=self.u(2); self.need(n); s=self.d[self.p:self.p+n].decode('utf-8'); self.p+=n; return s
    def payload(self,t,depth=0):
        if depth>self.maxdepth: raise NbtError('NBT_LIMIT: nesting too deep')
        self.nodes+=1
        if self.nodes>self.maxnodes: raise NbtError('NBT_LIMIT: node count too large')
        if t==BYTE: return self.i(1)
        if t==SHORT: return self.i(2)
        if t==INT: return self.i(4)
        if t==LONG: return self.i(8)
        if t==FLOAT: return self.f(4)
        if t==DOUBLE: return self.f(8)
        if t==STRING: return self.string()
        if t==BYTE_ARRAY:
            n=self.u(4); self.need(n)
            if n>self.maxcol: raise NbtError('NBT_LIMIT: array too large')
            v=list(self.d[self.p:self.p+n]); self.p+=n; return v
        if t==INT_ARRAY:
            n=self.u(4); self.need(n*4)
            if n>self.maxcol: raise NbtError('NBT_LIMIT: array too large')
            v=[self.i(4) for _ in range(n)]; return v
        if t==LONG_ARRAY:
            n=self.u(4); self.need(n*8)
            if n>self.maxcol: raise NbtError('NBT_LIMIT: array too large')
            v=[self.i(8) for _ in range(n)]; return v
        if t==LIST:
            et=self.u(1); n=self.u(4)
            if n<0 or n>self.maxcol: raise NbtError('NBT_LIMIT: list too large')
            if n and et==END: raise NbtError('BAD_NBT: non-empty LIST with END')
            return [self.payload(et,depth+1) for _ in range(n)]
        if t==COMPOUND:
            out={}
            while True:
                ct=self.u(1)
                if ct==END: return out
                if ct>12: raise NbtError('BAD_NBT: unknown tag')
                name=self.string(); out[name]=self.payload(ct,depth+1)
        raise NbtError(f'BAD_NBT: unknown tag {t}')

def decode(data,little=False,limits=None):
    r=Reader(data,little,limits); t=r.u(1)
    if t!=COMPOUND: raise NbtError('BAD_NBT: root is not a compound')
    name=r.string(); val=r.payload(t)
    if r.p!=len(data): raise NbtError(f'TRAILING_NBT: {len(data)-r.p} trailing bytes')
    return val

def decompress(data,limit=512*1024*1024):
    if data[:2]==b'\x1f\x8b':
        try:
            with gzip.GzipFile(fileobj=io.BytesIO(data)) as f: out=f.read(limit+1)
        except Exception as e: raise NbtError(f'BAD_GZIP: {e}')
        if len(out)>limit: raise NbtError('NBT_LIMIT: decompressed data too large')
        return out,True
    return data,False

def detect_and_decode(data):
    raw,gz=decompress(data); errors=[]
    for little in (False,True):
        try:
            v=decode(raw,little)
            score=0
            if 'Regions' in v: score+=5
            if 'DataVersion' in v and 'palette' in v and 'blocks' in v: score+=5
            if 'format_version' in v and 'structure' in v: score+=5
            if score: return v,little,score
        except Exception as e: errors.append(str(e))
    raise NbtError('UNKNOWN_FORMAT: valid NBT root fields did not match a supported structure')

def _w(tag,value,le=False):
    e='little' if le else 'big'
    if tag==BYTE: return int(value).to_bytes(1,e,signed=True)
    if tag==SHORT: return int(value).to_bytes(2,e,signed=True)
    if tag==INT: return int(value).to_bytes(4,e,signed=True)
    if tag==LONG: return int(value).to_bytes(8,e,signed=True)
    if tag==FLOAT: return struct.pack('<f' if le else '>f',float(value))
    if tag==DOUBLE: return struct.pack('<d' if le else '>d',float(value))
    if tag==STRING:
        b=str(value).encode('utf-8'); return len(b).to_bytes(2,e)+b
    if tag in (BYTE_ARRAY,INT_ARRAY,LONG_ARRAY):
        w={BYTE_ARRAY:1,INT_ARRAY:4,LONG_ARRAY:8}[tag]; b=bytes((x&255) for x in value) if tag==BYTE_ARRAY else b''.join(_w(INT if tag==INT_ARRAY else LONG,x,le) for x in value)
        return len(b)//w.to_bytes if False else len(value).to_bytes(4,e)+b
    if tag==LIST:
        vals=list(value); et=list_tag(vals)
        return bytes([et])+len(vals).to_bytes(4,e)+b''.join(_w(et,x,le) for x in vals)
    if tag==COMPOUND:
        out=b''
        for k,v in value.items():
            t=guess_tag(v); out+=bytes([t])+_w(STRING,k,le)+_w(t,v,le)
        return out+b'\x00'
    raise NbtError(f'unknown write tag {tag}')

def list_tag(v):
    if not v: return END
    return guess_tag(v[0])

def guess_tag(v):
    if isinstance(v,bool): return BYTE
    if isinstance(v,int): return INT
    if isinstance(v,float): return DOUBLE
    if isinstance(v,str): return STRING
    if isinstance(v,dict): return COMPOUND
    if isinstance(v,list): return LIST
    raise NbtError(f'cannot infer NBT tag for {type(v).__name__}')

def encode(value,little=False,name=''):
    return b'\x0a'+len(name.encode()).to_bytes(2,'little' if little else 'big')+name.encode()+_w(COMPOUND,value,little)
