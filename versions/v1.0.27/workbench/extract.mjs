import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import {N,TAG,encodeNbt} from './src/nbt.mjs';

export function extract(bytes,id){
 const log=bytes.toString(bytes[0]===255||bytes[1]===0?'utf16le':'utf8'),jobs=new Map();
 for(const match of log.matchAll(/LMBOX1\|([a-z0-9_]+)\|(\d+)\|(\d+)\|([a-f0-9]+)\|([^|\r\n]{1,540})\|END/g)){
  const [,key,index,count,sum,data]=match;
  if(id&&id!==key)continue;
  assert(+count>0&&+count<=20000&&+index<+count,'分片编号错误');
  const j=jobs.get(key)??{count:+count,sum,parts:new Map()};
  assert(j.count===+count&&j.sum===sum&&(!j.parts.has(+index)||j.parts.get(+index)===data),'日志分片冲突');
  j.parts.set(+index,data);jobs.set(key,j);
 }
 assert(jobs.size,'未找到 LMBOX1 导出记录，请检查控制台日志或编号。');
 const [key,j]=[...jobs].at(-1);
 assert(j.parts.size===j.count,'导出不完整 '+key+'，收到 '+j.parts.size+'/'+j.count+' 片。请重新获取完整日志。');
 const data=Array.from({length:j.count},(_,i)=>j.parts.get(i)).join('');
 let h=0;for(let i=0;i<data.length;i++)h=(Math.imul(h,31)+data.charCodeAt(i))>>>0;
 assert(h.toString(16)===j.sum,'校验失败，请重新导出');
 const {name,size,lo,palette,cells,carts=[],wet=[]}=JSON.parse(decodeURIComponent(data));
 assert(/^[a-z][a-z0-9_]{0,31}$/.test(name)&&!['star_rail_express','constructor','prototype'].includes(name),'名称不合法');
 assert(size.length===3&&size.every((v,i)=>Number.isInteger(v)&&v>=1&&v<=[512,384,512][i])&&lo.length===3&&lo.every(Number.isInteger));
 assert(palette.length<=4096&&cells.length>0&&cells.length<=400000&&cells.length%2===0);
 const indices=new Int32Array(size.reduce((a,b)=>a*b));
 for(let i=0;i<cells.length;i+=2){
  const a=cells[i],b=cells[i+1];
  assert(Number.isInteger(a)&&a>=0&&a<indices.length&&!indices[a]&&Number.isInteger(b)&&b>=0&&b<palette.length);
  indices[a]=b+1;
 }
 const pal=[['minecraft:air',{}],...palette].map(([name,states])=>{
   assert(typeof name==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(name));
   const entries=Object.entries(states).map(([k,v])=>{
     assert(!['__proto__','constructor','prototype'].includes(k)&&['number','string','boolean'].includes(typeof v));
     return [k,typeof v==='boolean'?N.byte(Number(v)):typeof v==='number'?N.int(v):N.string(v)];
   });
   return N.compound({name,states:N.compound(Object.fromEntries(entries)),version:N.int(18153473)});
 });
 assert(Array.isArray(carts)&&carts.length<=128&&Array.isArray(wet)&&wet.length<=cells.length/2&&wet.every(i=>Number.isInteger(i)&&indices[i]>0),'矿车或含水标记无效');
 const records=carts.map(([identifier,pos,yaw])=>{
  assert(/^minecraft:(?:(?:chest|hopper|tnt|furnace|command_block|spawner)_)?minecart$/.test(identifier)&&Array.isArray(pos)&&pos.length===3&&pos.every((n,i)=>Number.isFinite(n)&&n>=lo[i]&&n<=lo[i]+size[i])&&Number.isFinite(yaw));
  return N.compound({identifier,Pos:N.list(TAG.FLOAT,pos),Rotation:N.list(TAG.FLOAT,[yaw,0])});
 });
 const inner=N.compound({lm_wet:N.intArray(wet),block_indices:N.list(TAG.INT_ARRAY,[N.intArray(indices),...(indices.length<=2097152?[N.intArray(new Int32Array(indices.length).fill(-1))]:[])]),entities:N.list(TAG.COMPOUND,records),palette:N.compound({default:N.compound({block_palette:N.list(TAG.COMPOUND,pal),block_position_data:N.compound({})})})});
 const packed=zlib.deflateSync(encodeNbt(inner,{littleEndian:true}));
 const root=N.compound({format_version:N.int(2),compression:N.int(1),size:N.list(TAG.INT,size),structure_world_origin:N.list(TAG.INT,lo),structure:N.byteArray(packed)});
 return {name,key,size,count:cells.length/2,bytes:encodeNbt(root,{littleEndian:true})};
}
