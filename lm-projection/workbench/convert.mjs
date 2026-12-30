import {wetCells} from './src/water29.mjs';
import {carts,portalPlanes,isCart} from './src/visual27.mjs';
import {printIndex} from './printIndex.mjs';
import {markers} from './markers.mjs';
import {project} from './src/projects.mjs';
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
 const mode=process.env.LM_MODE||'standard';
 assert(['standard','client','hot'].includes(mode),'模式无效');
 const hot=mode==='hot',previous=old.hot,oldRevision=old.revision;
 const version=bootstrap?29:Math.max(hot?0:28,old.revision)+1;
 if(hot){
  assert(!bootstrap&&inputs.length&&process.env.LM_REBUILD!=='1'&&process.env.LM_REPLACE!=='1','热更新只支持追加新 ID');
  assert(previous?.schema==='lm-hot-23-v1'&&['client','hot'].includes(previous.mode),'请先导出并安装 1.0.23 至 1.0.29 工作台的模式 2 展开行为包。');
  assert(process.env.LM_FROM===oldRevision+'/'+previous.id,'热更新起点已改变，请核对服务器版本并重新提交。');
 }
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
 for(const s of Object.values(old.structures))if(s.frozen){console.log('保留已烘焙模型及原贴图',s.name)}else if(process.env.LM_REBUILD==="1"||(!hot&&s.materialRevision!==29)||(!hot&&process.env.LM_TEXTURES)){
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
 catalog.revision=version;
 write(dir+'/catalog.json',catalog);
 
 const report=Object.fromEntries(Object.entries(catalog.structures).map(([k,s])=>[k,s.frozen?[{key:k,source:"保留原包"}]:s.atlasTiles.map(t=>({key:t.key,source:t.source,faces:Object.keys(t.layers||{})}))]));
 write(dir+'/材质明细.json',report);
 write(dir+'/实体与传送门.json',Object.fromEntries(Object.entries(catalog.structures).map(([id,s])=>[id,s.frozen?{说明:"沿用原包模型"}:{含水格:wetCells(s).size,矿车记录:s.entities?.filter(e=>isCart(e.type)).length||0,静态矿车:s.materialRevision>=27?carts(s).length:0,传送门:portalPlanes(s).size,轴向不明:[...portalPlanes(s).values()].filter(x=>x==="unknown").length}])));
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
  if(catalog.structures[n].frozen)continue;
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
 const keys=markers(cat,rp,previous,hot);
 const id=stamp(cat,catalog,previous,hot,script,mode);catalog.hot.markers=keys;printIndex(cat,catalog,previous,hot);fs.writeFileSync(script,'export const CATALOG = '+JSON.stringify(cat)+';\n');
 write(dir+'/catalog.json',catalog);
 write(rp+'/lm_project_index.json',{id,revision:version});
 fs.writeFileSync(dir+'/LM_1.0.'+version+'.lmproject',project(catalog));
 if(mode==='standard'){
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
 if(mode!=='standard'){
 const local=dir+'/自带资源',loose=local+'/behavior_packs/lm_projection_bp';
 copy(bp,loose);
 limits(loose,rp);
 const standalone=read(loose+'/manifest.json');
 standalone.dependencies=standalone.dependencies.filter(d=>!d.uuid);
 delete standalone.header.pack_optimization_version;
 for(const item of [standalone.header,...standalone.modules])item.version=[1,0,version];
 standalone.header.name='LM Projection Client 1.0.29';
 write(loose+'/manifest.json',standalone);
 const global=read(rp+'/manifest.json');
 delete global.header.pack_optimization_version;
 global.header.name='LM 投影资源 1.0.'+version;
 global.header.uuid='37cc9b53-bac2-4f4c-813a-b99ef70e669e';
 global.modules[0].uuid='da3bcdd3-1f6a-48e8-9559-0fce858099d1';
 const orig=fs.readFileSync(rp+'/manifest.json');
 try{write(rp+'/manifest.json',global);mcpack(rp,local+'/LM_1.0.'+version+'.mcpack');}
 finally{fs.writeFileSync(rp+'/manifest.json',orig);}
 }
 const player=dir+'/自带资源/LM_1.0.'+version+'.mcpack';
 if(!hot)serverArchives(dir,mode);
 const note=hot?delta(dir,script,player,version,oldRevision,previous.id,id,names):
  mode==='standard'?'服务器下发双包。停服备份后更新服务器双包.zip，并把世界两个 LM 清单同步改为 [1,0,'+version+']。':
  '玩家自带资源。停服安装服务器仅行为包.zip，世界行为包版本 [1,0,'+version+']，移除世界 LM 资源包引用。玩家启用配套 mcpack 后进服。以后追加可用模式 3。';
 const reportText=note+'\r\n结构库 r'+version+' / '+id+'  '+Object.keys(catalog.structures).join('、');
 fs.writeFileSync(dir+'/安装说明.txt',reportText);
 if(mode==='client')fs.copyFileSync(player,dir+'/玩家资源_1.0.'+version+'.mcpack');
 if(hot)fs.copyFileSync(dir+'/热更新/操作说明.txt',dir+'/操作说明.txt');
 write(dir+'/export.json',{mode,version,id});
 if(!bootstrap){fs.copyFileSync(fs.existsSync(lib)?lib:'base/catalog.json',dir+'/上次结构库.json');write(lib+'.tmp',catalog);fs.renameSync(lib+'.tmp',lib);}
 console.log(reportText);console.log('LM_RESULT='+dir);
}
try{run()}catch(e){console.error('失败：',e.message);process.exitCode=1}

