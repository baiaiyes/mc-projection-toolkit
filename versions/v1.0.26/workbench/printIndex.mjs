import {recipe,bucket} from './base/lm/scripts/printRules.js';
import {inflate,parse} from './src/frozen.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export function compile(s){
 if(s.frozen){
  if(!s.frozen.print)return null;
  const index=parse(inflate(s.frozen.print)),r=parse(inflate(s.frozen.runtime));
  assert(Array.isArray(index.palette)&&index.palette.length<=65536&&index.count<=s.blockCount&&index.count>0,'打印索引异常');
  const expected=new Map();
  for(const c of r.pickCells||[])expected.set(c.length===2?c[0]:(c[0]*s.size[1]+c[1])*s.size[2]+c[2],c[c.length-1]);
  let count=0;
  for(const [key,bin] of Object.entries(index.bins)){
   const xyz=key.split(',').map(Number);
   assert(xyz.length===3&&xyz.every(n=>Number.isInteger(n)&&n>=0)&&xyz.join()===key&&Array.isArray(bin)&&bin.length<=64,'打印分区无效');
   for(const v of bin){
    assert(Number.isInteger(v)&&v>=0&&v<index.palette.length*64,'打印编号无效');
    const pos=xyz.map((a,i)=>a*4+((v>>(4-i*2))&3)),pi=v>>>6;
    const flat=(pos[0]*s.size[1]+pos[1])*s.size[2]+pos[2];
    assert(pos.every((a,i)=>a<s.size[i])&&expected.get(flat)===pi&&index.palette[pi]?.name===r.paletteNames[pi],'打印数据与投影不匹配');
    expected.delete(flat);count++;
   }
  }
  assert(count===index.count,'打印数量不匹配');return index;
 }
 const palette=s.palette.map(p=>recipe(p.source,{mirror:'none',rotation:0})?p.source:null);
 const bins={},blocked=new Set(s.parserMeta?.printerBlocked||[]);
 if(s.parserMeta?.extraLayerValues&&!blocked.size)return null;
 let count=0;
 for(const [x,y,z,i] of s.cells){
  if(!palette[i]||blocked.has((x*s.size[1]+y)*s.size[2]+z))continue;
  (bins[bucket(x,y,z)]??=[]).push(i*64+(x%4)*16+(y%4)*4+(z%4));count++;
 }
 return count?{palette,bins,count}:null;
}
export function printIndex(cat,source,prev,hot){
 const hashes={},data={};
 for(const [id,s] of Object.entries(source.structures)){
  const index=compile(s);
  if(index)data[id]=index;
  hashes[id]=createHash('sha256').update(JSON.stringify(index)).digest('hex');
  if(hot&&prev?.printHashes?.[id])assert.equal(hashes[id],prev.printHashes[id],'打印数据变化，需完整更新 '+id);
  console.log('打印候选',id,index?.count||0,'/',cat.structures[id].blockCount);
 }
 cat.printData=data;source.hot.printHashes=hashes;
}
