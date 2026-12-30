import fs from 'node:fs';
import path from 'node:path';
import {workerData} from 'node:worker_threads';
import {extract} from './extract.mjs';
try{
 const {log,key,dir}=workerData;
 const item=extract(fs.readFileSync(log),key);
 const folder=path.join(dir,item.key);
 fs.mkdirSync(folder,{recursive:true});
 const file=path.join(folder,item.name+'.mcstructure');
 fs.writeFileSync(file,item.bytes,{flag:'wx'});
 console.log('[LM] 已保存',file);
}catch(e){console.error('[LM] 保存失败，保留日志：',e.message);process.exitCode=1;}
