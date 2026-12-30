const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const b=path.resolve('../LM_1.0.23/BDS23'),name='Check28_'+Date.now(),w=b+'/worlds/'+name,src=process.argv[2],kind=process.argv[3]||'standard',ids=process.argv[4].split(','),hot=process.argv[5];
const props=fs.readFileSync(b+'/server.properties'),list=['behavior_packs/lm_projection_bp','resource_packs/lm_projection_rp'],mode=kind==='standard',base=src+(mode?'/服务器目录':'/自带资源');
const revision=JSON.parse(fs.readFileSync(src+'/catalog.json')).revision;
fs.mkdirSync(w);fs.mkdirSync(name);fs.writeFileSync(name+'/server.properties',props);
for(const [i,p] of list.entries()){
 if(fs.existsSync(b+'/'+p))fs.renameSync(b+'/'+p,name+'/prev'+i);
 if(!i||mode)fs.cpSync(base+'/'+p,b+'/'+p,{recursive:true});
 fs.writeFileSync(w+'/world_'+p.split('/')[0]+'.json',JSON.stringify(i&&!mode?[]:[{pack_id:'a847b3b0-2f5e-4fa3-9e1a-62d5b3c1000'+(i+1),version:[1,0,revision]}]));
}
fs.writeFileSync(b+'/server.properties',props.toString().replace(/^level-name=.*$/m,'level-name='+name));
const c=spawn(b+'/bedrock_server.exe',[],{cwd:b,windowsHide:true}),file=kind+'-test.log';let log='';
fs.writeFileSync(file,'');const add=d=>{fs.appendFileSync(file,d);log+=d};c.stdout.setEncoding('utf8');c.stdout.on('data',add);c.stderr.on('data',add);
const exit=new Promise(r=>c.on('exit',r)),sleep=n=>new Promise(r=>setTimeout(r,n));
async function cmd(s,ms=800){add('\nPID '+c.pid+' > '+s+'\n');c.stdin.write(s+'\n');await sleep(ms)}
const lm=s=>cmd('scriptevent lm:cmd '+s);
(async()=>{try{
 for(let i=0;i<120&&!log.includes('Server started')&&c.exitCode===null;i++)await sleep(500);
 assert(log.includes('Server started'));await sleep(1000);await cmd('tickingarea add circle 4 80 4 3 lm28',6500);
 await lm('printer');await lm('version');await lm('structures');await lm('resources');
 for(const [i,id] of ids.entries()){
 if(hot&&i===ids.length-1){
  fs.copyFileSync(hot+'/热更新/服务器/'+list[0]+'/scripts/generated_catalog.js',b+'/'+list[0]+'/scripts/generated_catalog.js');
  await cmd('reload',4100);await lm('version');await lm('structures');await lm('resources');
 }
 await lm('place '+id+' '+i+' 80 '+i);await lm('probe p'+(i+1));
 }
 async function check(command,needle){
 const pos=log.length;await cmd('scriptevent lm:cmd '+command,650);
 if(!log.slice(pos).includes(needle))throw Error(command+' expected '+needle+'; '+log.slice(pos).slice(-390));
}
await check('core p1','core=266,110,0');
await check('nudge p1 1 -1 -1','core=267,109,-1');
await check('core p1 266 110 0','core=266,110,0');
for(const r of [90,180,270,0])await check('rotate p1 '+r,r===0?'core=266,110,0':'Rotated p1');
await check('info p1','pos=0,80,0');
await check('rotate p1 270','size 38x31x267');
await check('rotate p1 0','core=266,110,0');
await check('axis p1 x','267 layers');
await check('rotate p1 90','layer count 38');
await check('axis p1 z','267 layers');
await check('rotate p1 0','core=266,110,0');
await check('axis p1 y','31 layers');
await check('core p2','core=64,159,1');
await check('rotate p2 90','size 60x80x64');
await check('core p2 -15 170 -29','core=-15,170,-29');
await check('nudge p2 -1 1 1','core=-16,171,-28');
await cmd('reload',4000);
await check('info p2','core=-16,171,-28');
await check('info p1','pos=0,80,0');
await lm('list all');
 for(const id of ids)assert(new RegExp('PROBE '+id+' .* PASS').test(log),id);
 for(const id of ids)assert(log.includes('RESOURCE '+id+' 未识别·'),id);assert(!log.includes(' ERROR]'));console.log('PASS',kind,ids)
 }finally{
 if(c.exitCode===null)await cmd('stop',100);await exit;
 for(const [i,p] of list.entries()){if(fs.existsSync(b+'/'+p))fs.renameSync(b+'/'+p,name+'/tested'+i);if(fs.existsSync(name+'/prev'+i))fs.renameSync(name+'/prev'+i,b+'/'+p)}
 fs.writeFileSync(b+'/server.properties',props)
 }
})().catch(e=>{console.error(e);process.exitCode=1});


