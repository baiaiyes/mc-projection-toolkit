import {decodePng,encodePng} from './png.mjs';
export function woodAxis(p){
 const name=p.source.name.split(':').pop(),s=p.source.states||{};
 if(!/(_log|^log2?|_wood)$/.test(name)&&(!s.pillar_axis||name.endsWith('chain')))return null;
 const axis=s.pillar_axis??s.axis??p.bedrock?.states?.pillar_axis??'y';
 return ['x','y','z'].includes(axis)?axis:null;
}
export function woodAtlas(s){
 const png=Buffer.from(s.baseAtlasPng,'base64'),tiles=s.atlasTiles.map(t=>({...t}));
 const ids=[...new Set(s.palette.filter(woodAxis).map(p=>p.tileIndex))];
 const {width,height:h}=s.baseAtlasSize;
 if(!ids.length)return {png,width,height:h,tiles};
 const height=h+16*Math.ceil(3*ids.length/(width/16)),buf=Buffer.alloc(width*height*4);
 if(height>4096)throw Error('原木图集过大');
 decodePng(png).rgba.copy(buf);
 let n=0;
 for(const i of ids){
  const tile=tiles[i];
  for(const key of ['end','vertical','horizontal']){
   const u=n*16%width,v=h+16*Math.floor(n++*16/width);
   tile[key]=[u,v];
   for(let y=0;y<16;y++)for(let x=0;x<16;x++){
    const a=key==='horizontal'?y:x,b=key==='horizontal'?x:y;
    const src=key==='end'&&tile.layers?.end?4*((tile.layers.end[1]+y)*width+tile.layers.end[0]+x):4*((tile.y+b)*width+tile.x+a),dst=4*((v+y)*width+u+x);
    const r=Math.max(Math.abs(x-7.5),Math.abs(y-7.5))-.5;
    const pillar=!/(_log|_wood|^log2?$)/.test(tile.key);const gain=key==='end'&&tile.layers?.end?1:key==='end'&&pillar?(r===7||r===4?.63:1.10):key==='end'?([.53,1.30,1.16,.65,1.29,1.10,.64,.45][r]):
      ([2,9,13].includes(a)?.69:[3,10,14].includes(a)?1.23:1);
    for(let c=0;c<3;c++)buf[dst+c]=Math.min(255,Math.round(buf[src+c]*gain));
    buf[dst+3]=255;
   }
  }
 }
 return {png:encodePng(width,height,buf),width,height,tiles};
}
export function woodUV(t,axis){
 const face=k=>({uv:[...t[k]],uv_size:[16,16]});
 const x=face(axis==='x'?'end':axis==='y'?'vertical':'horizontal');
 const y=face(axis==='y'?'end':axis==='x'?'horizontal':'vertical');
 const z=face(axis==='z'?'end':axis==='y'?'vertical':'horizontal');
 return {east:x,west:x,up:y,down:y,north:z,south:z};
}
