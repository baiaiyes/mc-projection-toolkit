import {compile} from '../printIndex.mjs';
import {unfreeze,compressed} from './frozen.mjs';
// Only restore an index when the original source and every picker cell agree.
// Never infer a material, state or offset from a mesh or a display name.
export function restorePrint(j,libraries){
 const sources=new Map();
 for(const lib of libraries)for(const s of Object.values(lib.structures)){
  if(!s.frozen&&/^[a-f0-9]{64}$/.test(s.sourceSha256)&&s.cells&&s.palette&&!sources.has(s.sourceSha256))sources.set(s.sourceSha256,s);
 }
 for(const s of Object.values(j.structures)){
  if(!s.frozen||s.frozen.print)continue;
  const {item}=unfreeze(s),src=sources.get(item.sourceSha256);
  if(!src||src.size.join()!==s.size.join()||item.pickCells?.length!==src.cells.length||item.blockCount!==src.cells.length||item.paletteNames?.length!==src.palette.length)continue;
  if(!src.palette.every((p,i)=>p.source.name===item.paletteNames[i]))continue;
  const flat=(x,y,z)=>(x*s.size[1]+y)*s.size[2]+z;
  const table=new Map(src.cells.map(([x,y,z,i])=>[flat(x,y,z),i]));
  if(!item.pickCells.every(c=>{
   if(!Array.isArray(c)||![2,4].includes(c.length))return false;
   const key=c.length===2?c[0]:flat(...c);
   return table.get(key)===c.at(-1)&&table.delete(key);
  })||table.size)continue;
  const index=compile(src);if(!index)continue;
  s.frozen.print=compressed(JSON.stringify(index));s.frozen.recovered=true;
  j.hot=undefined;
 }
 return j;
}
