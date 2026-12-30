import {decodePng} from './png.mjs';
import {mapBlock} from './mapping.mjs';
import {makeBaseAtlas} from './atlas.mjs';

// Re-map pre-1.0.18 library entries, including the stock train, without
// re-importing the original schematic or changing cell/palette identifiers.
export function refreshMaterials(s,root){
 const tiles=new Map();
 for(const p of s.palette){
  const a=mapBlock(s.format,p.source.name,p.source.states);
  if(a.skip)continue;
  p.shape=a.shape;p.tile={key:a.tile.key,color:a.tile.color};
  tiles.set(a.tile.key,{...a.tile,placeholder:!!a.tile.placeholder});
 }
 s.tiles=[...tiles.values()].sort((a,b)=>a.key.localeCompare(b.key));
 const ids=new Map(s.tiles.map((t,i)=>[t.key,i]));
 for(const p of s.palette)p.tileIndex=ids.get(p.tile.key);
 const a=makeBaseAtlas(s,root);
 s.atlasTiles=a.positions;s.baseAtlasPng=a.png.toString('base64');s.baseAtlasSize={width:a.width,height:a.height};
 s.materialRevision=29;
 return {png:a.usedSources.length,fallback:s.tiles.length-a.usedSources.length};
}

// Coalesce opaque pixels into rectangles. Transparent openings in a trapdoor
// are real holes in both the model and its ray intersection data.
export function trapdoorRects(s){
 const img=decodePng(Buffer.from(s.baseAtlasPng,'base64')),out=new Map();
 for(const p of s.palette){
  if(p.shape.kind!=='trapdoor'||out.has(p.tileIndex))continue;
  const t=s.atlasTiles[p.tileIndex],a=new Uint8Array(256),rect=[];
  for(let i=0;i<256;i++)a[i]=+(img.rgba[((t.y+(i>>4))*img.width+t.x+(i%16))*4+3]>=32);
  for(let y=0;y<16;y++)for(let x=0;x<16;x++){
    if(!a[y*16+x])continue;
    let w=1,h=1;while(x+w<16&&a[y*16+x+w])w++;
    next:while(y+h<16){for(let i=0;i<w;i++)if(!a[(y+h)*16+x+i])break next;h++;}
    for(let j=y;j<y+h;j++)a.fill(0,16*j+x,16*j+x+w);
    rect.push([x,y,w,h]);
  }
  out.set(p.tileIndex,rect.length?rect:[[0,0,16,16]]);
 }
 return out;
}
export function doorBoxes(shape,box,rects){
 const horizontal=!shape.open,alongX=['north','south'].includes(shape.facing);
 return rects.map(([x,y,w,h])=>{
  const b=box.slice(),u=horizontal||alongX?0:2,v=horizontal?2:1;
  b[u]=x/16;b[u+3]=(x+w)/16;
  b[v]=1-(y+h)/16;b[v+3]=1-y/16;
  return b;
 });
}
export function faceUV(tile,b,trap){
 const [x,y,z,X,Y,Z]=b.map(n=>n*16);
 const face=(u,v,w,h)=>({uv:[tile.x+u,tile.y+v],uv_size:[w,h]});
 const front=face(x,16-Y,X-x,Y-y),side=face(z,16-Y,Z-z,Y-y),top=face(x,16-Z,X-x,Z-z);
 const uv={north:front,south:front,east:side,west:side,up:top,down:top};
 if(trap){
  const pair=!trap.open?['up','down']:['north','south'].includes(trap.facing)?['north','south']:['east','west'];
  for(const k of Object.keys(uv))if(!pair.includes(k)){
   const [w,h]=uv[k].uv_size;
   uv[k]=face(0,0,Math.min(w,16),Math.min(h,3));
  }
 }
 return uv;
}
