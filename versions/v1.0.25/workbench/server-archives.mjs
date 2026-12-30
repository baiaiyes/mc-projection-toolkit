import fs from 'node:fs';import path from 'node:path';import {mcpack} from './zip.mjs';
export function serverArchives(dir,mode){
 if(mode==="standard"){
 const root=path.join(dir,'服务器目录');
 for(const [k,type] of [['bp','behavior'],['rp','resource']]){
  const name='lm_projection_'+k;
  const dst=path.join(root,type+'_packs',name);
  fs.mkdirSync(dst,{recursive:true});
  fs.copyFileSync(path.join(dir,'BDS',name+'.brpak'),path.join(dst,name+'.brpak'));
 }
 mcpack(root,path.join(dir,'服务器双包.zip'));
 return;
 }
 // Preserve the behavior_packs folder at archive root, excluding the client mcpack.
 const slim=fs.mkdtempSync(path.join(dir,'loose_'));
 try{
  fs.cpSync(path.join(dir,'自带资源','behavior_packs'),path.join(slim,'behavior_packs'),{recursive:true});
  mcpack(slim,path.join(dir,'服务器仅行为包.zip'));
 }finally{fs.rmSync(slim,{recursive:true,force:true})}
}
