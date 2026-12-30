import fs from 'node:fs';
import path from 'node:path';
import z from 'node:zlib';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {decodePng} from './png.mjs';
const mb=1024*1024;
export const digest=x=>createHash('sha256').update(x).digest('hex');
export const parse=x=>JSON.parse(x.toString('utf8').replace(/^\uFEFF/,''),(k,v)=>{assert(!['__proto__','constructor','prototype'].includes(k),'文件含保留字段');return v});
export function validId(name){
 assert(typeof name==='string'&&/^[a-z][a-z0-9_]{0,31}$/.test(name)&&!/^(constructor|prototype|con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name),'无效或保留的投影 ID '+name);
}
export function label(s){
 assert(typeof s==='string'&&s.trim().length>0&&s.length<=64&&!/[\x00-\x1f§]/.test(s),'显示名需为 1–64 个可显示字符');return s.trim();
}
export function compressed(buf){return z.gzipSync(buf,{level:3}).toString('base64')}
export function inflate(s){return z.gunzipSync(Buffer.from(s,'base64'),{maxOutputLength:192*mb})}
export function unfreeze(s){
 const {runtime,model,images}=s.frozen;
 const item=parse(inflate(runtime)),geo=parse(inflate(model));
 assert(item.geoCount===geo['minecraft:geometry']?.length&&item.textureCount===images.length&&images.length===32&&item.blockCount===s.blockCount,'模型、纹理或结构信息不匹配');
 assert(item.size.join()===s.size.join()&&item.geoCount>0&&item.geoCount<=65536,'模型范围无效');
 return {item,geo,images};
}
export function bakeFrozen(s,name,geoBase,texBase,rp,globalTextures){
 validId(name);const {item:r,geo,images}=unfreeze(s);
 const shift=g=>{assert(Number.isInteger(g)&&g>=r.geometryBase&&g<r.geometryBase+r.geoCount,'旧包模型编号越界 '+name);return g-r.geometryBase+geoBase};
 for(const o of Object.values(r.orientations))for(const ax of Object.values(o.axes))for(const layer of ax.layers)for(const p of layer)p.geo=shift(p.geo);
 for(const k of Object.keys(r.borderGeo))r.borderGeo[k]=shift(r.borderGeo[k]);
 for(const sec of Object.values(r.sections||{})){sec.far=shift(sec.far);for(const p of sec.pieces)p[0]=shift(p[0])}
 let cubes=0;
 for(const [i,g] of geo['minecraft:geometry'].entries()){
  assert(g.description.identifier==='geometry.lm.g'+(r.geometryBase+i),'模型顺序不一致');
  g.description.identifier='geometry.lm.g'+(geoBase+i);
  for(const b of g.bones)cubes+=b.cubes?.length||0;
 }
 const dest=path.join(rp,'models/entity');fs.mkdirSync(dest,{recursive:true});
 fs.writeFileSync(path.join(dest,'lm_'+name+'.geometry.json'),JSON.stringify(geo));
 fs.mkdirSync(path.join(rp,'textures/lm',name),{recursive:true});
 for(const [i,img] of images.entries()){
  assert(/^[a-z]+_(25|40|60|80)$/.test(img.key),'材质标识不受支持');
  const rel='textures/lm/'+name+'/'+img.key,buf=Buffer.from(img.data,'base64');
  assert(buf.length<=8*mb&&buf.readUInt32BE(0)===0x89504e47,'无效的 PNG');
  fs.writeFileSync(path.join(rp,rel+'.png'),buf);globalTextures['t'+(texBase+i)]=rel;
 }
 Object.assign(r,{geometryBase:geoBase,textureBase:texBase,name,displayName:s.displayName});
 return {runtime:r,cubes};
}
// Read the ZIP directory in memory. Never extract or execute imported scripts.
function entries(buf,budget){
 let end=buf.length-22;while(end>=Math.max(0,buf.length-65557)&&buf.readUInt32LE(end)!==0x06054b50)end--;
 assert(end>=Math.max(0,buf.length-65557),'压缩包不完整或格式不支持');
 const n=buf.readUInt16LE(end+10),map=new Map();let pos=buf.readUInt32LE(end+16);
 assert(n&&n<=8192,'包内文件数量不受支持');
 for(let i=0;i<n;i++){
  assert(buf.readUInt32LE(pos)===0x02014b50,'无效 ZIP 目录');
  const u=j=>buf.readUInt32LE(pos+j),h=j=>buf.readUInt16LE(pos+j);
  const name=buf.toString('utf8',pos+46,pos+46+h(28)).replaceAll('\\','/').replace(/^\.\//,'');
  const at=u(42),method=h(10),size=u(24),packed=u(20),crc=u(16),flags=h(8);
  pos+=46+h(28)+h(30)+h(32);
  if(name.endsWith('/'))continue;
  assert(!name.startsWith('/')&&!name.split('/').includes('..')&&!name.includes(':')&&!map.has(name),'包内路径不安全或重复');
  assert(!(flags&1)&&[0,8].includes(method)&&size<=192*mb&&buf.readUInt32LE(at)===0x04034b50,'不支持加密包、超大文件或该压缩方式');
  const start=at+30+buf.readUInt16LE(at+26)+buf.readUInt16LE(at+28);
  map.set(name,()=>{budget.used+=size;assert(budget.used<=450*mb,'解包总量超出 450 MB');
   const bytes=buf.subarray(start,start+packed),v=method===8?z.inflateRawSync(bytes,{maxOutputLength:Math.max(1,size)}):bytes;
   assert(v.length===size&&z.crc32(v)===crc,'文件校验失败 '+name);return v});
 }
 return map;
}
function collect(files){
 const budget={used:0},packs={};
 function visit(map,depth){
  for(const [key,get] of map){
   if(depth<2&&/\.(brpak|mcpack)$/i.test(key)){visit(entries(get(),budget),depth+1);continue}
   if(!/(^|\/)manifest\.json$/i.test(key))continue;
   const m=parse(get()),prefix=key.slice(0,-13),id=m.header?.uuid;
   const type=id==='a847b3b0-2f5e-4fa3-9e1a-62d5b3c10001'?'bp':['a847b3b0-2f5e-4fa3-9e1a-62d5b3c10002','37cc9b53-bac2-4f4c-813a-b99ef70e669e','e14b1406-2070-450d-92f3-f92c1b790aac'].includes(id)?'rp':null;
   if(!type)continue;
   assert(!packs[type],'存在多套 LM 包，请只选择一对匹配的行为包和资源包');
   packs[type]={manifest:m,read:(name,optional=false)=>{const fn=map.get(prefix+name);if(!fn&&optional)return null;assert(fn,'缺少 '+name);return fn()}};
  }
 }
 for(const file of files){
  if(file.folder){visit(file.folder,0);continue}
  visit(entries(file.buf,budget),0);
 }
 assert(packs.bp&&packs.rp,'未识别完整的 LM 双包。请提供双包 ZIP，或同时选择 LM 行为包和资源包。');
 return packs;
}
export function fromPacks(files,template){
 const {bp,rp}=collect(files),text=bp.read('scripts/generated_catalog.js').toString('utf8').trim();
 assert(/^export\s+const\s+CATALOG\s*=/.test(text),'不是受支持的 LM 目录脚本');
 const cat=parse(text.slice(text.indexOf('=')+1).trim().replace(/;$/,''));
 const ver=rp.manifest.header.version;
 assert(cat.schema===1&&Number.isInteger(cat.revision)&&ver[0]===1&&ver[1]===0&&ver[2]===cat.revision,'资源包版本与投影库版本不一致');
 const index=rp.read('lm_project_index.json',true);
 if(index)assert(parse(index).id===cat.hot?.id,'行为包与资源包的工程标识不匹配');
 const client=parse(rp.read('entity/lm_ghost.entity.json'))['minecraft:client_entity'].description;
 const colors=cat.style.colors,op=cat.style.opacities,styles=colors.flatMap(c=>op.map(o=>c+'_'+o));
 assert(styles.length===32,'不支持该版本的投影配色');
 const result={...template,structures:{},revision:cat.revision,updatedAt:new Date().toISOString()};
 delete result.hot;
 let gc=0,tc=0;const hashes={};
 for(const [id,r] of Object.entries(cat.structures)){
  validId(id);assert(r.name===id&&r.geometryBase===gc&&r.textureBase===tc&&r.textureCount===32&&r.geoCount>0&&r.geoCount<=65536,'投影编号不连续或包不匹配 '+id);
  const model=rp.read('models/entity/lm_'+id+'.geometry.json'),geo=parse(model)['minecraft:geometry'];
  assert(geo?.length===r.geoCount,'模型数量不匹配 '+id);
  for(const [i,g] of geo.entries()){
   const ident='geometry.lm.g'+(gc+i);assert(g.description.identifier===ident&&client.geometry['g'+(gc+i)]===ident,'模型 ID 不匹配 '+id);
   const pick=r.pickGeos?.[i];if(pick?.length){
    const cubes=g.bones.flatMap(b=>b.cubes||[]);
    assert(cubes.length===pick.length&&cubes.every((c,j)=>c.origin.every((v,a)=>Math.abs(v-pick[j][a])<0.002)&&c.size.every((v,a)=>Math.abs(v-pick[j][a+3])<0.002)),'准星数据与资源包不匹配 '+id);
   }
  }
  const images=styles.map((key,i)=>{
   const rel='textures/lm/'+id+'/'+key;assert(client.textures['t'+(tc+i)]===rel,'材质编号与结构不匹配 '+id);
   const png=rp.read(rel+'.png');assert(png.readUInt32BE(0)===0x89504e47&&png.readUInt32BE(16)===geo[0].description.texture_width&&png.readUInt32BE(20)===geo[0].description.texture_height,'贴图尺寸不匹配 '+id);
   return {key,data:png.toString('base64')};
  });
  const frozen={print:cat.printData?.[id]?compressed(JSON.stringify(cat.printData[id])):undefined,runtime:compressed(JSON.stringify(r)),model:compressed(model),images};
  const fingerprint=digest(JSON.stringify([frozen.model,images]));
  result.structures[id]={name:id,displayName:r.displayName||id,size:r.size,blockCount:r.blockCount,geometryAxes:r.geometryAxes,materialRevision:22,baseAtlasPng:fingerprint,frozen};
  hashes[id]=digest(JSON.stringify(r)+fingerprint);
  gc+=r.geoCount;tc+=32;
 }
 assert(gc===Object.keys(client.geometry).length&&tc+1===Object.keys(client.textures).length,'资源包含其他版本的投影');
 if(cat.hot?.schema==='lm-hot-23-v1'&&['client','hot'].includes(cat.hot.mode)&&!bp.manifest.dependencies?.some(d=>d.uuid))result.hot={schema:cat.hot.schema,mode:'client',id:cat.hot.id,hashes,markers:cat.resourceKeys,printHashes:Object.fromEntries(Object.keys(result.structures).map(k=>[k,digest(JSON.stringify(cat.printData?.[k]||null))]))};
 return result;
}
