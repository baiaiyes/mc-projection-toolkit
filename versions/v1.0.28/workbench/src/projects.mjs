import {restorePrint} from './recover.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import z from 'node:zlib';
import {fromPacks,parse,validId,label,unfreeze,digest} from './frozen.mjs';
export function project(j){
 return z.gzipSync(JSON.stringify({format:'lmproject',version:1,catalog:j}),{level:4})
}
export function info(j){
 return {mode:j.hot?.mode,names:Object.keys(j.structures),revision:j.revision,id:j.hot?.id,rows:Object.entries(j.structures).map(([id,s])=>({id,title:s.displayName||id,size:s.size,count:s.frozen?s.blockCount:s.cells.length,recovered:!!s.frozen?.recovered,hasPrintIndex:!!s.frozen?.print,baked:!!s.frozen}))}
}
function validate(j,template){
 assert(j.schema===1&&Number.isInteger(j.revision)&&j.revision>=0&&j.revision<65535,'工程版本不支持');
 const list=Object.entries(j.structures||{});assert(list.length>0&&list.length<=127,'空工程或超出容量');
 for(const [id,s] of list){
  validId(id);assert(s.name===id&&Array.isArray(s.size)&&s.size.length===3&&s.size.every(x=>Number.isInteger(x)&&x>=1&&x<=4096),'结构尺寸或 ID 无效 '+id);s.displayName=label(s.displayName||id);
  if(s.frozen){
   const {item,images}=unfreeze(s);assert(s.baseAtlasPng===digest(JSON.stringify([s.frozen.model,images]))&&item.blockCount>0,'预制模型校验失败 '+id);
  }else{
   assert(Array.isArray(s.palette)&&Array.isArray(s.cells)&&s.cells.length&&s.cells.length<=200000&&s.palette.length<=65536&&Array.isArray(s.tiles)&&s.baseAtlasPng&&Array.isArray(s.atlasTiles),'缺少结构源数据 '+id);
   assert(s.cells.every(c=>c.length===4&&c.every((v,i)=>Number.isInteger(v)&&v>=0&&v<(i===3?s.palette.length:s.size[i]))),'坐标超出范围 '+id);
   assert(s.palette.every(p=>p.source&&typeof p.source.name==='string'&&typeof p.source.states==='object'&&Number.isInteger(p.tileIndex)&&p.tileIndex>=0&&p.tileIndex<s.atlasTiles.length),'材质索引不完整 '+id)
  }
 }
 return {...template,structures:j.structures,revision:j.revision,hot:j.hot,updatedAt:new Date().toISOString()};
}
export async function inspect(form,template){
 const one=form.get('project');
 if(one&&one.size){
  const raw=Buffer.from(await one.arrayBuffer());let j;
  if(one.name.toLowerCase().endsWith('.lmproject')){
   const h=parse(z.gunzipSync(raw,{maxOutputLength:256*1024*1024}));
   assert(h.format==='lmproject'&&h.version===1,'不支持的工程格式');j=h.catalog;
  }else j=parse(raw);
  return validate(j,template);
 }
 const files=[];
 for(const file of form.getAll('pack'))if(file.size)files.push({buf:Buffer.from(await file.arrayBuffer())});
 const paths=form.getAll('rel'),folder=new Map();
 for(const [i,f] of form.getAll('entry').entries()){
  const key=paths[i];assert(typeof key==='string'&&!key.includes('..')&&!key.startsWith('/')&&!folder.has(key),'目录路径异常或重复');
  const buf=Buffer.from(await f.arrayBuffer());folder.set(key,()=>buf);
 }
 if(folder.size)files.push({folder});
 assert(files.length,'请选择 LM 双包 ZIP，或分别指定行为包、资源包。');
 return validate(fromPacks(files,template),template)
}
export function editProject(j,changes){
 assert(Array.isArray(changes)&&changes.length===Object.keys(j.structures).length,'列表已变化，请刷新');
 const next={},seen=new Set();let modified=false;
 for(const e of changes){
  assert(Object.hasOwn(j.structures,e.old)&&!seen.has(e.old),'源 ID 重复或已变化');seen.add(e.old);
  if(e.remove){modified=true;continue}
  validId(e.id);const title=label(e.title);assert(!Object.hasOwn(next,e.id),'重复的投影 ID '+e.id);
  const s=j.structures[e.old];if(e.id!==e.old||title!==(s.displayName||e.old))modified=true;
  next[e.id]={...s,name:e.id,displayName:title};
 }
 assert(Object.keys(next).length,'请至少保留一座建筑');
 return {...j,structures:next,updatedAt:new Date().toISOString(),hot:modified?undefined:j.hot};
}
export function manager(app,out){
 const file=path.join(out,'library.json'),base=path.join(app,'base/catalog.json'),read=()=>parse(fs.readFileSync(fs.existsSync(file)?file:base));
 let pending=null;
 return {
  get:()=>project(read()),
  async inspect(form){pending=null;const template=parse(fs.readFileSync(base)),j=restorePrint(await inspect(form,template),[template,read()]);pending={value:j,key:crypto.randomUUID()};return {key:pending.key,...info(j)}},
  cancel(){pending=null},
  apply(req){
   if(req.key)assert(pending&&req.key===pending.key,'预览已失效，请重新读取');
   const current=read(),j=editProject(req.key?pending.value:current,req.changes);
   assert(req.revision===current.revision&&req.identity===current.hot?.id,'当前工程已变化，请刷新');
   const dir=path.join(out,'工程备份');fs.mkdirSync(dir,{recursive:true});
   const backup=path.join(dir,'r'+current.revision+'_'+Date.now()+'.lmproject');fs.writeFileSync(backup,project(current),{flag:'wx'});
   fs.writeFileSync(file+'.new',JSON.stringify(j));fs.renameSync(file+'.new',file);pending=null;
   return {backup,library:info(j)}
  }
 }
}
