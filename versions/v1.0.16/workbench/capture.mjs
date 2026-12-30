import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {extract} from './extract.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),dir=path.join(here,'exports');
fs.mkdirSync(dir,{recursive:true});
const server=process.env.LM_BDS||fs.readFileSync(path.join(here,'bds-path.txt'),'utf8').replace(/^\uFEFF/,'').trim();
function listen(stream) {
 {
  const lines=createInterface({input:stream,crlfDelay:Infinity});
  lines.on('line',line=>{
   const m=line.match(/\[Scripting\]\s+(LMBOX1\|([a-z0-9_]+)\|(\d+)\|(\d+)\|[a-f0-9]+\|[^|\r\n]{1,540}\|END)/);
   if(!m){console.log(line);return;}
   try{
    const log=path.join(dir,m[2]+'.log');
    fs.appendFileSync(log,m[1]+'\n');
    if(+m[3]+1!==+m[4])return;
    const item=extract(fs.readFileSync(log),m[2]),folder=path.join(dir,item.key);
    fs.mkdirSync(folder,{recursive:true});
    const file=path.join(folder,item.name+'.mcstructure');
    fs.writeFileSync(file,item.bytes,{flag:'wx'});console.log('[LM] 已保存',file);
   }catch(e){console.error('[LM] 保存失败，保留日志：',e.message)}
  });
 }
}
if(process.argv[2]==='--replay')listen(fs.createReadStream(process.argv[3]));
else {
 const exe=path.join(server,'bedrock_server.exe');
 if(!fs.existsSync(exe))throw Error('请先配置 bds-path.txt');
 const proc=spawn(exe,[],{cwd:server,stdio:['inherit','pipe','pipe'],windowsHide:true});
 listen(proc.stdout);listen(proc.stderr);
 proc.on('error',e=>{console.error(e.message);process.exitCode=1});
 proc.on('exit',code=>{process.exitCode=code??1});
}
