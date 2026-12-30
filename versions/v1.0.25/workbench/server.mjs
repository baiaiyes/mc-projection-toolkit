import {manager,info as projectInfo} from './src/projects.mjs';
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
const projects=manager(app,out);
function libraryInfo(){
 const file=path.join(out,'library.json');
 return projectInfo(JSON.parse(fs.readFileSync(fs.existsSync(file)?file:path.join(app,'base/catalog.json'),'utf8')));
}
let library=libraryInfo();
function recent(){
 return fs.readdirSync(out,{withFileTypes:true}).filter(f=>f.isDirectory()&&/^LM_1[.]0[.]\d+_\d+$/.test(f.name)).map(f=>path.join(out,f.name)).filter(d=>{try{const j=JSON.parse(fs.readFileSync(path.join(d,'export.json'),'utf8'));return j.id===library.id&&j.version===library.revision&&j.mode===library.mode}catch{return false}}).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0]||'';
}
function folder(){return last&&fs.existsSync(last)?last:library.id?recent()||out:out}
function output(){
 const d=folder(),info=path.join(d,'export.json');if(!fs.existsSync(info))return {};
 const {mode,version,id}=JSON.parse(fs.readFileSync(info,'utf8'));if(id!==library.id||version!==library.revision||mode!==library.mode)return {};
 if(!['standard','client','hot'].includes(mode)||!Number.isInteger(version))return {};
 const player='玩家资源_1.0.'+version+'.mcpack';
 const dir=mode==='hot'?path.join(d,'热更新'):d;
 return {mode,id,version,zip:path.join(dir,({standard:'服务器双包.zip',client:'服务器仅行为包.zip',hot:'服务器覆盖.zip'})[mode]),player:mode==='standard'?null:path.join(dir,player)};
}
function openDir(dir){return new Promise(resolve=>{
 if(process.env.LM_DESKTOP!=='1')return resolve(false);
 const key=randomUUID(),file=path.join(out,'.open-'+key),until=Date.now()+35000;
 console.log('LM_OPEN '+key+' '+(dir===out?'root':path.basename(dir)));
 const timer=setInterval(()=>{
  try{if(fs.existsSync(file)){const s=fs.readFileSync(file,'utf8');if(s){clearInterval(timer);fs.unlinkSync(file);resolve(s==='ok');return}}}catch{}
  if(Date.now()>until){clearInterval(timer);resolve(false)}
 },150);
})}
const isHot=()=>!!last&&fs.existsSync(path.join(last,'热更新'));
function note(s){lines.push(s);if(lines.length>128)lines.shift();}
async function convert(req){
 const form=await new Request(origin,{method:'POST',headers:{'content-type':req.headers['content-type']},body:Readable.toWeb(req),duplex:'half'}).formData();
 const files=form.getAll('file'),ids=form.getAll('id');
 const mode=String(form.get('mode')||'standard');
 if(!['standard','client','hot'].includes(mode))throw Error('未知导出模式');
 const from=String(form.get('from')||'');
 if(mode==='hot'){
 if(!['client','hot'].includes(library.mode))throw Error('当前库上次导出为双包，请先使用模式 2 完整导出并安装。');
 if(!files.length||form.get('replace')==='1'||form.get('rebuild')==='1')throw Error('热更新只允许新增结构');
 if(from!==library.revision+'/'+library.id)throw Error('请先核对服务器模式和热更新起点');
 }
 const rebuild=form.get('rebuild')==='1'&&!files.length;
 if((!files.length&&!rebuild)||files.length>64||ids.length!==files.length)throw Error('请选择 1 到 64 个文件');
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
  await run('convert.mjs',['--batch',list],{LM_OUTPUT:out,LM_REBUILD:rebuild?'1':'0',LM_MODE:mode,LM_FROM:from,LM_BDS:bds,LM_TEXTURES:tex,LM_REPLACE:form.get('replace')==='1'?'1':'0',LM_EXTRACT_ONLY:'0'},note);
  const hit=lines.join('').match(/LM_RESULT=([^\r\n]+)/);if(!hit)throw Error('缺少输出路径');
  library=libraryInfo();last=hit[1];if(path.dirname(last)!==out)throw Error('导出路径异常');
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 if(req.headers.host!==origin.slice(7)||!req.url.startsWith('/'+token+'/')||(req.headers.origin&&req.headers.origin!==origin)){res.writeHead(403);return res.end();}
 const route=req.url.slice(token.length+2);
 if(req.method==='GET'&&route==='project'){
  if(busy){res.writeHead(409);return res.end()}
  try{const data=projects.get();res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':data.length,'Content-Disposition':'attachment; filename="LM-r'+library.revision+'.lmproject"'});return res.end(data)}catch(e){res.writeHead(422);return res.end(e.message)}
 }
 if(req.method==='GET'&&!route){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(fs.readFileSync(path.join(app,'studio.html')));}
 if(req.method==='GET'&&['download','player'].includes(route)){
 const o=output(),file=route==='player'?o.player:o.zip;if(!file||!fs.existsSync(file)||busy){res.writeHead(404);return res.end('No export')}
 res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="LM-'+o.mode+'-1.0.'+o.version+(route==='player'?'.mcpack':'.zip')+'"','Content-Length':fs.statSync(file).size});
 fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);return;
}
if(req.method==='GET'&&route==='status'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({phase,library,folder:folder(),result:output(),last,bds,lines:lines.join(''),out}));}
 if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-lm']!=='1'||!(Number(req.headers['content-length'])<=160*1024*1024)){res.writeHead(400);return res.end('请求无效或超过 160 MB');}
 if(busy){res.writeHead(409);return res.end('请等待当前任务结束');}
 if(['inspect','apply','cancel'].includes(route)){
   busy=true;res.setHeader('Content-Type','application/json;charset=utf-8');
   try{
    const r=new Request(origin,{method:'POST',headers:{'content-type':req.headers['content-type']||'text/plain'},body:Readable.toWeb(req),duplex:'half'});
    if(route==='inspect')return res.end(JSON.stringify(await projects.inspect(await r.formData())));
    if(route==='cancel'){projects.cancel();return res.end('{}')}
    const result=projects.apply(await r.json());last='';library=result.library;phase='idle';lines=[];note('已备份上一个工程 '+result.backup+'\n');
    return res.end(JSON.stringify(result));
   }catch(e){res.writeHead(422);return res.end(JSON.stringify({error:e.message}))}finally{busy=false}
 }
 if(route==='open'){const dir=folder();const ok=await openDir(dir);res.setHeader('Content-Type','text/plain;charset=utf-8');if(!ok)res.statusCode=503;return res.end((ok?'已打开 ':'未确认窗口打开。请复制路径粘贴至资源管理器，或直接下载双包。 ')+dir);}
 if(route==='quit'){res.end('ok');server.close();return;}
 if(!['convert','standard','client'].includes(route)||(route!=='convert'&&(!last||isHot()||output().mode!==route))){res.writeHead(400);return res.end('请先转换');}
 busy=true;phase='running';lines=[];
 try{if(route==='convert'){last='';projects.cancel();await convert(req);}else await run('deploy.mjs',[last,bds,route],{},note);
 phase='ok';res.end('ok');}catch(e){phase='error';note(e.message+'\n');res.writeHead(422);res.end(e.message);}finally{busy=false;}
});
server.listen(0,'127.0.0.1',()=>{
 origin='http://127.0.0.1:'+server.address().port;
 const url=origin+'/'+token+'/';console.log('LM 投影工作台  '+url);
 if(process.argv.includes('--test'))fs.writeFileSync(path.join(root,'qa-url.txt'),url);
 else if(process.env.LM_DESKTOP==='1')console.log('LM_URL '+url);else spawn('explorer.exe',[url],{windowsHide:false}).on('error',()=>console.log('请手动打开',url));
});



