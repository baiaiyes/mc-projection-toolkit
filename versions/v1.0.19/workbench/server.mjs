import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
const app=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(app),out=path.join(root,'导出'),token=randomUUID();
const bds=fs.readFileSync(path.join(app,'bds-path.txt'),'utf8').replace(/^\uFEFF/,'').trim();
const run=(script,args,env,log)=>new Promise((resolve,reject)=>{
 const c=spawn(process.execPath,[path.join(app,script),...args],{cwd:app,windowsHide:true,env:{...process.env,...env}});
 for(const stream of [c.stdout,c.stderr]){stream.setEncoding('utf8');stream.on('data',s=>log(s));}
 c.on('error',reject);c.on('close',code=>code?reject(Error('任务未完成，见上方日志')):resolve());
});
fs.mkdirSync(out,{recursive:true});
let busy=false,last='',origin,lines=[],phase='idle';
function libraryInfo(){
 const file=path.join(out,'library.json'),j=JSON.parse(fs.readFileSync(fs.existsSync(file)?file:path.join(app,'base/catalog.json')));
 return {names:Object.keys(j.structures),revision:j.revision,id:j.hot?.id}
}
let library=libraryInfo();
const isHot=()=>!!last&&fs.existsSync(path.join(last,'热更新'));
function note(s){lines.push(s);if(lines.length>128)lines.shift();}
async function convert(req){
 const form=await new Request(origin,{method:'POST',headers:{'content-type':req.headers['content-type']},body:Readable.toWeb(req),duplex:'half'}).formData();
 const files=form.getAll('file'),ids=form.getAll('id');
 if(!files.length||files.length>64||ids.length!==files.length)throw Error('请选择 1 到 64 个文件');
 const stage=fs.mkdtempSync(path.join(out,'任务_'));
 try{
  const jobs=[];
  for(const [i,f] of files.entries()){
   const ext=path.extname(f.name).toLowerCase();
   if(!['.mcstructure','.nbt','.litematic','.log','.txt'].includes(ext))throw Error('不支持该格式');
   const dest=path.join(stage,'item_'+i+ext);
   fs.writeFileSync(dest,new Uint8Array(await f.arrayBuffer()));
   jobs.push({file:dest,name:ids[i]});
  }
  const list=path.join(stage,'jobs.json');fs.writeFileSync(list,JSON.stringify(jobs));
  const tex=String(form.get('textures')||'').trim();
  if(tex&&!fs.existsSync(tex))throw Error('找不到材质包目录');
  await run('convert.mjs',['--batch',list],{LM_OUTPUT:out,LM_HOT:form.get('hot')==='1'?'1':'0',LM_BDS:bds,LM_TEXTURES:tex,LM_REPLACE:form.get('replace')==='1'?'1':'0',LM_EXTRACT_ONLY:'0'},note);
  const hit=lines.join('').match(/LM_RESULT=([^\r\n]+)/);if(!hit)throw Error('缺少输出路径');
  library=libraryInfo();last=hit[1];if(path.dirname(last)!==out)throw Error('导出路径异常');
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 if(req.headers.host!==origin.slice(7)||!req.url.startsWith('/'+token+'/')||(req.headers.origin&&req.headers.origin!==origin)){res.writeHead(403);return res.end();}
 const route=req.url.slice(token.length+2);
 if(req.method==='GET'&&!route){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(fs.readFileSync(path.join(app,'studio.html')));}
 if(req.method==='GET'&&route==='status'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({phase,library,hot:isHot(),last,bds,lines:lines.join(''),out}));}
 if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-lm']!=='1'||!(Number(req.headers['content-length'])<=160*1024*1024)){res.writeHead(400);return res.end('请求无效或超过 160 MB');}
 if(busy){res.writeHead(409);return res.end('请等待当前任务结束');}
 if(route==='open'){spawn('explorer.exe',[isHot()?path.join(last,'热更新'):last||out],{windowsHide:true});return res.end('ok');}
 if(route==='quit'){res.end('ok');server.close();return;}
 if(!['convert','standard','client'].includes(route)||((!last||isHot())&&route!=='convert')){res.writeHead(400);return res.end('请先转换');}
 busy=true;phase='running';lines=[];
 try{if(route==='convert'){last='';await convert(req);}else await run('deploy.mjs',[last,bds,route],{},note);
 phase='ok';res.end('ok');}catch(e){phase='error';note(e.message+'\n');res.writeHead(422);res.end(e.message);}finally{busy=false;}
});
server.listen(0,'127.0.0.1',()=>{
 origin='http://127.0.0.1:'+server.address().port;
 const url=origin+'/'+token+'/';console.log('LM 投影工作台  '+url);
 if(process.argv.includes('--test'))fs.writeFileSync(path.join(root,'qa-url.txt'),url);
 else spawn('explorer.exe',[url],{windowsHide:true});
});
