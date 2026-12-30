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
 const [input,id]=process.argv.slice(2);
 assert(input,'拖入 BDS 日志文件或 .mcstructure 文件。');
 const data=fs.readFileSync(path.resolve(input));
 process.chdir(here);
 const raw=/\.mcstructure$/i.test(input);
 const item=raw?{name:path.parse(input).name,bytes:data,key:'file'}:extract(data,id);
 const {name,bytes,key}=item;
 assert(/^[a-z][a-z0-9_]{0,31}$/.test(name)&&!['star_rail_express','constructor','prototype','con','prn','aux','nul','com1','lpt1'].includes(name)&&!/^(com|lpt)[1-9]$/.test(name),'请更换结构名');
 const old=fs.existsSync('library.json')?read('library.json'):read('base/catalog.json');
 const version=Math.max(17,old.revision)+1;
 const dir=path.resolve('output',version+'_'+name+'_'+Date.now());
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,name+'.mcstructure');
 fs.writeFileSync(file,bytes);console.log('结构文件',file,'编号',key);
 if(process.env.LM_EXTRACT_ONLY==='1')return;
 assert(!Object.hasOwn(old.structures,name),'已有同名结构，请重命名导出的 .mcstructure 后重新拖入。');
 old.revision=version-1;
 Object.assign(old.limits,{maxBlocks:200000,maxDimension:512,maxVolume:512*384*512,maxUncompressedBytes:432*1024*1024,maxGeometryCubes:1200000});
 write(dir+'/catalog.json',old);
 const {catalog,summary}=convertToPack(dir,file,name,{geometryProfile:'minimal',axes:'xyz',textureSource:process.env.LM_TEXTURES||undefined});
 const added=catalog.structures[name];
 assert(added.size.every((v,i)=>v<=[512,384,512][i]),'回导最大 512×384×512');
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
 assert(cat.revision===version&&cat.structures.star_rail_express.geoCount===2100&&cat.structures[name].blockCount>0);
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
 const r=spawnSync(exe,['PackOptimizerConfigPath='+stage+'/config.json'],{cwd:server,windowsHide:true,encoding:'utf8',timeout:180000});
 fs.writeFileSync(dir+'/optimizer.log',(r.stdout||'')+(r.stderr||''));
 assert(r.status===0,'PackOptimizer 失败，查看 '+dir+'/optimizer.log');
 fs.mkdirSync(dir+'/BDS');
 for(const k of ['bp','rp'])copy(stage+'/optimized/lm_projection_'+k+'/lm_projection_'+k+'.brpak',dir+'/BDS/lm_projection_'+k+'.brpak');
 } finally { fs.rmSync(stage,{recursive:true,force:true}); }
 fs.writeFileSync(dir+'/verify.cjs',fs.readFileSync('base/verify-pack.cjs','utf8').replace('[1,0,17]','[1,0,'+version+']'));
 const check=spawnSync(process.execPath,['verify.cjs'],{cwd:dir,stdio:'inherit'});
 assert(check.status===0,'发布包校验失败');
 const note='LM 1.0.'+version+'\r\n世界两份清单中 LM version = [1,0,'+version+']\r\n结构列表 '+Object.keys(catalog.structures).join(', ')+'\r\n新结构 '+name+' · '+added.size.join('×')+' · '+added.cells.length+' 格\r\n请备份后停服，成对替换 BDS 文件夹中的两个包，更新两份世界清单再开服。\r\n';
 fs.writeFileSync(dir+'/安装说明.txt',note);
 write('library.json.tmp',catalog);fs.renameSync('library.json.tmp','library.json');
 console.log(note,dir+'/BDS');
}
try{run()}catch(e){console.error('失败：',e.message);process.exitCode=1}
