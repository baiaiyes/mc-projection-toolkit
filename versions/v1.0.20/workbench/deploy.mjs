import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const [bundle,server,mode]=process.argv.slice(2);
const json=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
function safe(p){if(fs.existsSync(p))assert(!fs.lstatSync(p).isSymbolicLink(),'不支持链接目录 '+p);return p}
function deploy(){
 assert(mode==='client'||mode==='standard','模式错误');
 const root=fs.realpathSync(server);
 assert(fs.existsSync(path.join(root,'bedrock_server.exe')),'目录中未找到 BDS');
 const check=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';foreach($proc in [Diagnostics.Process]::GetProcessesByName('bedrock_server')){if(!$proc.MainModule.FileName -or $proc.MainModule.FileName -eq $env:LM_CHECK_EXE){exit 6}};exit 0"],{windowsHide:true,env:{...process.env,LM_CHECK_EXE:path.join(root,'bedrock_server.exe')}});
 assert(check.status===0,'服务器仍在运行或无法确认进程状态，请正常停服后再安装。');
 const name=fs.readFileSync(path.join(root,'server.properties'),'utf8').match(/^level-name=(.+)$/m)?.[1].trim();
 assert(name&&name!=='.'&&name!=='..'&&!/[\\/:]/.test(name),'无法确定世界名');
 const world=safe(path.join(safe(path.join(root,'worlds')),name));
 assert(fs.existsSync(path.join(world,'level.dat')),'世界未初始化');
 const ver=json(path.join(bundle,mode==='client'?'自带资源/behavior_packs/lm_projection_bp/manifest.json':'input/lm_projection_bp/manifest.json')).header.version;
 const backup=path.join(root,'LM_backups',String(Date.now()));
 safe(path.dirname(backup));fs.mkdirSync(backup,{recursive:true});
 const changes=[];
 for(const [kind,k,uuid] of [['behavior','bp','a847b3b0-2f5e-4fa3-9e1a-62d5b3c10001'],['resource','rp','a847b3b0-2f5e-4fa3-9e1a-62d5b3c10002']]){
  const id='lm_projection_'+k,base=safe(path.join(root,kind+'_packs')),dst=safe(path.join(base,id));
  const list=safe(path.join(world,'world_'+kind+'_packs.json'));
  const prev=fs.existsSync(list)?json(list):[];assert(Array.isArray(prev),'世界清单格式错误');
  const idx=prev.findIndex(x=>x.pack_id===uuid);
  if(idx>=0){
   const a=prev[idx].version;
   assert(Array.isArray(a)&&a.length===3&&a[0]===1&&a[1]===0&&a[2]<=ver[2],'目标世界 LM 版本更高或版本未知，停止覆盖。');
  }
  if(fs.existsSync(dst)){
   const manifest=path.join(dst,'manifest.json');
   assert(fs.existsSync(manifest)?json(manifest).header.uuid===uuid:fs.existsSync(path.join(dst,id+'.brpak')),'发现非 LM 目录，已停止。');
  }
  const stage=path.join(backup,'new_'+id),old=path.join(backup,id);
  const remove=mode==='client'&&k==='rp';
  if(remove){if(idx>=0)prev.splice(idx,1);}
  else{
   const item={pack_id:uuid,version:ver};
   if(idx<0)prev.push(item);else prev[idx]={...prev[idx],...item};
   fs.mkdirSync(stage);
   if(mode==='client'){
    const src=path.join(bundle,'自带资源/behavior_packs/lm_projection_bp');
    assert(json(src+'/manifest.json').header.uuid===uuid&&fs.existsSync(src+'/scripts/generated_catalog.js'));
    fs.cpSync(src,stage,{recursive:true});
   }else{
    const file=id+'.brpak';fs.copyFileSync(path.join(bundle,'BDS',file),path.join(stage,file));
   }
  }
  const saved=path.join(backup,path.basename(list));
  if(fs.existsSync(list))fs.copyFileSync(list,saved);
  changes.push({list,prev,dst,stage,old,remove,saved});
 }
 const undo=[];
 try{
  for(const c of changes){
   if(fs.existsSync(c.dst)){fs.renameSync(c.dst,c.old);undo.push(()=>fs.renameSync(c.old,c.dst));}
   if(!c.remove){fs.renameSync(c.stage,c.dst);undo.push(()=>fs.renameSync(c.dst,c.stage));}
   undo.push(()=>fs.existsSync(c.saved)?fs.copyFileSync(c.saved,c.list):fs.rmSync(c.list,{force:true}));
   fs.writeFileSync(c.list,JSON.stringify(c.prev,null,2));assert.deepEqual(json(c.list),c.prev);
  }
 }catch(e){for(const fn of undo.reverse())try{fn()}catch{console.error('请从备份还原',backup)}throw e}
 console.log('已安装 LM '+ver.join('.')+' 到 '+name+'。旧包和清单备份在 '+backup);
}
try{deploy()}catch(e){console.error(e.message);process.exitCode=1}
