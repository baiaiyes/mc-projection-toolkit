import {resourceRoot} from './src/resources.mjs';
import {limits,stamp,delta} from './hot.mjs';
import {serverArchives} from './server-archives.mjs';
import {refreshMaterials} from './src/detail.mjs';
import {buildPacks} from './src/pack.mjs';
import {mcpack} from './zip.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {convertToPack} from './src/catalog.mjs';
import {extract} from './extract.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')),write=(p,j)=>fs.writeFileSync(p,JSON.stringify(j));
const copy=(src,dst)=>fs.cpSync(src,dst,{recursive:true});
function run(){
 const args=process.argv.slice(2),bootstrap=args[0]==='--base',batch=args[0]==='--batch';
 const list=bootstrap?[]:batch?read(args[1]):[{file:args[0],id:args[1]}];
 assert(bootstrap||list.length||process.env.LM_REBUILD==='1','请先选择结构文件');
 const inputs=list.map(e=>({...e,file:path.resolve(e.file)}));
 process.chdir(here);
 const target=path.resolve(process.env.LM_OUTPUT||'output');
 const lib=path.join(target,'library.json');
 const old=bootstrap?read('base/catalog.json'):fs.existsSync(lib)?read(lib):fs.existsSync('library.json')?read('library.json'):read('base/catalog.json');
 const hot=!bootstrap&&process.env.LM_HOT==='1',previous=old.hot,oldRevision=old.revision;
 const version=bootstrap?22:Math.max(22,old.revision)+1;
 if(hot)assert(previous?.schema==='lm-hot-19-v1','请先安装 1.0.19 的展开行为包并保留配套结构库。');
 const dir=path.join(target,'LM_1.0.'+version+'_'+Date.now());
 fs.mkdirSync(dir,{recursive:true});
 const names=[],jobs=[];
 for(const e of inputs){
  const ext=path.extname(e.file).toLowerCase(),raw=['.mcstructure','.nbt','.litematic'].includes(ext);
  const item=raw?{name:path.parse(e.file).name,bytes:fs.readFileSync(e.file),key:'file'}:extract(fs.readFileSync(e.file),e.id);
  const name=e.name||item.name;
  assert(/^[a-z][a-z0-9_]{0,31}$/.test(name)&&!/^(star_rail_express|constructor|prototype|con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name),'无效结构 ID '+name);
  assert(!names.includes(name),'重复 ID '+name);
  const file=path.join(dir,name+(raw?ext:'.mcstructure'));
  fs.writeFileSync(file,item.bytes);console.log('读取',path.basename(file),item.key);
  if(process.env.LM_EXTRACT_ONLY==='1')continue;
  assert(!Object.hasOwn(old.structures,name)||(!hot&&process.env.LM_REPLACE==='1'),'已有同名结构 '+name+'，热更新请改用新 ID。同名替换请完整导出。');
  names.push(name);jobs.push({file,name});
 }
 if(process.env.LM_EXTRACT_ONLY==='1')return;
 if(!hot&&process.env.LM_NO_TRAIN==='1')delete old.structures.star_rail_express;
 const texture=resourceRoot(process.env.LM_TEXTURES);
 for(const s of Object.values(old.structures))if(process.env.LM_REBUILD==="1"||s.materialRevision!==22||(!hot&&process.env.LM_TEXTURES)){
  const counts=refreshMaterials(s,texture);console.log('材质',s.name,counts.png,'张图片，',counts.fallback,'张程序纹理');
 }
 old.revision=version;
 Object.assign(old.limits,{maxBlocks:200000,maxDimension:512,maxVolume:512*384*512,maxUncompressedBytes:432*1024*1024,maxGeometryCubes:1200000});
 write(dir+'/catalog.json',old);
 let catalog=old;
 for(const {name,file} of jobs){
  console.log('转换',name);
  const result=convertToPack(dir,file,name,{geometryProfile:'minimal',axes:'xyz',textureSource:texture,deferBuild:true});
  catalog=result.catalog;
  const s=catalog.structures[name];
  console.log(name,s.size.join('×'),s.cells.length,'格',s.sectioned?'分区加载':'精细模型');
 }
 catalog.revision=version;write(dir+'/catalog.json',catalog);
 const report=Object.fromEntries(Object.entries(catalog.structures).map(([k,s])=>[k,s.atlasTiles.map(t=>({key:t.key,source:t.source,faces:Object.keys(t.layers||{})}))]));
 write(dir+'/材质明细.json',report);
 for(const [id,a] of Object.entries(report))console.log(id,'使用材质',a.length,'外部',a.filter(t=>t.source==='外部材质').length,'内置',a.filter(t=>t.source==='内置PNG').length,'程序补图',a.filter(t=>t.source==='程序纹理').length);
 console.log('正在生成几何模型、透明材质和准星数据');
 buildPacks(catalog,dir);

 const bp=dir+'/input/lm_projection_bp',rp=dir+'/input/lm_projection_rp';
 fs.mkdirSync(dir+'/input');fs.renameSync(dir+'/behavior_pack',bp);fs.renameSync(dir+'/resource_pack',rp);
 copy('base/lm',bp); assert(fs.readFileSync(bp+'/scripts/main.js','utf8').includes('selectBox')&&fs.existsSync(bp+'/scripts/selection.js'),'运行时缺失');
 const clientFile=rp+'/entity/lm_ghost.entity.json';
 const generated=read(clientFile)['minecraft:client_entity'].description;
 copy('base/rp',rp);
 const client=read(clientFile),desc=client['minecraft:client_entity'].description;
 desc.geometry=generated.geometry;desc.textures=generated.textures;write(clientFile,client);
 const ent=bp+'/entities/lm_ghost.json',ghost=read(ent),props=ghost['minecraft:entity'].description.properties;
 props['lm:geo'].range[1]=Object.keys(desc.geometry).length-1;
 props['lm:tex'].default=props['lm:tex'].range[1]=Object.keys(desc.textures).length-1;
 write(ent,ghost);
 for(const folder of [bp,rp]){
  const f=folder+'/manifest.json',m=read(f);
  for(const a of [m.header,...m.modules,...m.dependencies.filter(d=>d.uuid)])a.version=[1,0,version];
  write(f,m);
 }
 for(const n of Object.keys(catalog.structures)){
  const file=rp+'/models/entity/lm_'+n+'.geometry.json',j=read(file);
  for(const g of j['minecraft:geometry']){
    assert(g.bones[0].name==='root');
    g.description.visible_bounds_height+=n==='star_rail_express'?80:160;
  }
  write(file,j);
 }
 const cat=JSON.parse(fs.readFileSync(bp+'/scripts/generated_catalog.js','utf8').split(' = ')[1].trim().replace(/;$/,''));
 assert(cat.revision===version&&Object.keys(cat.structures).length>0&&names.every(n=>cat.structures[n].blockCount>0));
 const script=bp+'/scripts/generated_catalog.js';
 const id=stamp(cat,catalog,previous,hot,script);
 write(dir+'/catalog.json',catalog);
 if(!hot){
 const server=process.env.LM_BDS||fs.readFileSync('bds-path.txt','utf8').replace(/^\uFEFF/,'').trim();
 const exe=path.join(server,'bedrock_server.exe');
 assert(fs.existsSync(exe),'请在 bds-path.txt 填写含 bedrock_server.exe 的 BDS 目录');
 // Windows BDS cannot parse a non-ASCII optimizer config path.
 const root=process.env.LM_STAGE||path.dirname(server);
 assert(/^[\x20-\x7e]+$/.test(root),'请将 LM_STAGE 环境变量设为可写的纯英文目录');
 const stage=fs.mkdtempSync(path.join(root,'lm-build-'));
 try {
 copy(dir+'/input',stage+'/input');
 fs.mkdirSync(stage+'/optimized');write(stage+'/config.json',{input_directory:stage+'/input',output_directory:stage+'/optimized',verbose_logging:false});
 console.log('正在调用 BDS PackOptimizer');
 const r=spawnSync(exe,['PackOptimizerConfigPath='+stage+'/config.json'],{cwd:server,windowsHide:true,encoding:'utf8',timeout:180000});
 fs.writeFileSync(dir+'/optimizer.log',(r.stdout||'')+(r.stderr||''));
 assert(r.status===0,'PackOptimizer 失败，查看 '+dir+'/optimizer.log');
 fs.mkdirSync(dir+'/BDS');
 for(const k of ['bp','rp'])copy(stage+'/optimized/lm_projection_'+k+'/lm_projection_'+k+'.brpak',dir+'/BDS/lm_projection_'+k+'.brpak');
 } finally { fs.rmSync(stage,{recursive:true,force:true}); }
 fs.writeFileSync(dir+'/verify.cjs',fs.readFileSync('base/verify-pack.cjs','utf8').replace('[1,0,19]','[1,0,'+version+']'));
 const check=spawnSync(process.execPath,['verify.cjs'],{cwd:dir,stdio:'inherit'});
 assert(check.status===0,'发布包校验失败');
 }
 const local=dir+'/自带资源',loose=local+'/behavior_packs/lm_projection_bp';
 copy(bp,loose);
 limits(loose,rp);
 const standalone=read(loose+'/manifest.json');
 standalone.dependencies=standalone.dependencies.filter(d=>!d.uuid);
 delete standalone.header.pack_optimization_version;
 for(const item of [standalone.header,...standalone.modules])item.version=[1,0,19];
 standalone.header.name='LM Projection Hot 1.0.19';
 write(loose+'/manifest.json',standalone);
 const global=read(rp+'/manifest.json');
 delete global.header.pack_optimization_version;
 global.header.name='LM 投影资源 1.0.'+version;
 global.header.uuid='e14b1406-2070-450d-92f3-f92c1b790aac';
 global.modules[0].uuid='2d54a702-33ae-4fef-8f6a-7a29b87cac15';
 const orig=fs.readFileSync(rp+'/manifest.json');
 try{write(rp+'/manifest.json',global);mcpack(rp,local+'/LM_1.0.'+version+'.mcpack');}
 finally{fs.writeFileSync(rp+'/manifest.json',orig);}
 if(!hot)serverArchives(dir);
 const note=hot?delta(dir,script,local+'/LM_1.0.'+version+'.mcpack',version,oldRevision,previous.id,id,names):'LM 1.0.'+version+'\r\n自带资源展开 BP 固定 [1,0,19]。标准双包清单版本 [1,0,'+version+']\r\n可用结构 '+Object.keys(catalog.structures).join(', ')+'\r\n'+names.map(n=>n+'  '+catalog.structures[n].size.join('×')+'  '+catalog.structures[n].cells.length+' 格').join('\r\n')+'\r\n标准版使用 BDS 双包。自带资源模式只安装自带资源目录下的展开行为包，玩家导入并启用同版本 mcpack。两种方式不要混用。';
 fs.writeFileSync(dir+'/安装说明.txt',note);
 if(!bootstrap){fs.copyFileSync(fs.existsSync(lib)?lib:fs.existsSync('library.json')?'library.json':'base/catalog.json',dir+'/上次结构库.json');write(lib+'.tmp',catalog);fs.renameSync(lib+'.tmp',lib);}
 if(!hot){
 const msg='服务器下发版 1.0.'+version+'，保留 '+Object.keys(catalog.structures).join('、')+'。请停服备份后更新服务器双包.zip，世界两个 LM 清单同步改为 [1,0,'+version+']。材质来源见材质明细.json。';
 fs.writeFileSync(dir+'/安装说明.txt',msg);console.log(msg)
 }else console.log(note);
 console.log('LM_RESULT='+dir);
}
try{run()}catch(e){console.error('失败：',e.message);process.exitCode=1}
