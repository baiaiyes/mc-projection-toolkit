import {decodePng,encodePng} from './png.mjs';
// Bake only repeating surfaces needed by dense layer runs. Keep actor and layer IDs stable.
export function repeatSet(s){
 const counts=new Map();
 for(const c of s.cells){const p=s.palette[c[3]];if(p.shape.kind==='cube')counts.set(p.tileIndex,(counts.get(p.tileIndex)||0)+1)}
 return new Set([...counts].filter(([i,n])=>n>=96&&!Object.keys(s.atlasTiles[i].layers||{}).length).sort((a,b)=>b[1]-a[1]).slice(0,32).map(x=>x[0]));
}
export function repeatAtlas(base,geos){
 const ids=new Set();
 for(const g of geos)if(!g.lod)for(const c of g.cubes)if(c.repeat)ids.add(c.tileIndex);
 if(!ids.size)return base;
 const width=Math.max(64,base.width),cols=Math.floor(width/64),height=base.height+Math.ceil(ids.size/cols)*64;
 if(height>4096)throw Error('重复纹理区超出图集大小');
 const src=decodePng(base.png,128*1024*1024).rgba,buf=Buffer.alloc(width*height*4);
 for(let y=0;y<base.height;y++)src.copy(buf,y*width*4,y*base.width*4,(y+1)*base.width*4);
 let i=0;
 for(const id of ids){
 const tile=base.tiles[id],x=i%cols*64,y=base.height+Math.floor(i++/cols)*64;tile.repeat=[x,y];
 for(let j=0;j<64;j++){const from=((tile.y+j%16)*base.width+tile.x)*4;for(let k=0;k<4;k++)src.copy(buf,((y+j)*width+x+k*16)*4,from,from+64)}
 }
 return {tiles:base.tiles,width,height,png:encodePng(width,height,buf)};
}
export function repeated(tile,c){
 const [x,y,z]=c.size,face=(a,b)=>({uv:tile.repeat,uv_size:[a,b]});
 return {north:face(x,y),south:face(x,y),west:face(z,y),east:face(z,y),up:face(x,z),down:face(x,z)};
}
