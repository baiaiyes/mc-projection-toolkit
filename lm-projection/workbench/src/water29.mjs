const enabled=v=>v===true||v===1||v==='true';
export function wetCells(s){
 const meta=s.parserMeta||{};
 const aux=new Set(meta.waterCells??(meta.extraLayerValues?[]:meta.printerBlocked??[]));
 const wet=new Set();
 for(const [x,y,z,pi] of s.cells){
  const key=(x*s.size[1]+y)*s.size[2]+z,src=s.palette[pi].source;
  if(enabled(src.states?.waterlogged)||aux.has(key))wet.add(key);
 }
 return wet;
}
export function waterTiles(s){
 if(!wetCells(s).size)return [];
 return [{key:'lm_water_layer',color:'#3986ed',candidates:['water_still','water_still_grey','water']}];
}
export function pickleBoxes(states){
 const count=Math.max(1,Math.min(4,Number(states.pickles??(Number(states.cluster_count||0)+1))||1));
 const points=count===1?[[6,6,7]]:[[2,3,7],[9,8,5],[9,2,6],[3,10,4]];
 return points.slice(0,count).map(([x,z,h])=>[x/16,0,z/16,(x+4)/16,h/16,(z+4)/16]);
}
// Partition the vacant volume into nonoverlapping cuboids, never draw water through a solid.
export function waterBoxes(solids,full=false){
 let pieces=[[0,0,0,1,full?1:14/16,1]];
 for(const solid of solids){
  const next=[];
  for(const box of pieces){
   const lo=[0,1,2].map(i=>Math.max(box[i],solid[i]));
   const hi=[0,1,2].map(i=>Math.min(box[i+3],solid[i+3]));
   if(lo.some((v,i)=>v>=hi[i])){next.push(box);continue}
   const center=box.slice();
   for(const i of [1,0,2]){
    if(center[i]<lo[i]){const part=center.slice();part[i+3]=lo[i];next.push(part);center[i]=lo[i]}
    if(center[i+3]>hi[i]){const part=center.slice();part[i]=hi[i];next.push(part);center[i+3]=hi[i]}
   }
  }
  pieces=next;
 }
 // Merge adjacent volumes sharing a complete face.
 for(const k of [0,2,1])for(let a=0;a<pieces.length;a++)for(let b=pieces.length-1;b>a;b--){
  const l=pieces[a],r=pieces[b];
  if((l[k]===r[k+3]||l[k+3]===r[k])&&l.every((v,i)=>i%3===k||v===r[i])){
   l[k]=Math.min(l[k],r[k]);l[k+3]=Math.max(l[k+3],r[k+3]);pieces.splice(b,1)
  }
 }
 // Leave a sub-pixel clearance at touching surfaces to avoid z-fighting.
 return pieces.map(b=>b.map((v,i)=>v+(i<3?1:-1)/1024)).filter(b=>b.slice(0,3).every((v,i)=>v<b[i+3]));
}
export function surfacePixel(k,x,y){
 if(k==='sea_pickle'){
  const f=(x*3+y*7+x*y)%9;
  return y<2?[179+f,225,125,255]:[62+f*4,91+f*5,32+f,255];
 }
 if(k!=='lm_water_layer')return;
 const f=(x*5+y*11+x*y)%11,crest=(y+Math.round(1.4*Math.sin(x*.7+y*.3)))%7===0;
 return crest?[76+f,176+f,241,146]:[27+f,101+f*2,206+f*3,121];
}
