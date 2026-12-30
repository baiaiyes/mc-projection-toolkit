const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const b=path.resolve('../LM_1.0.15/build/smoke'),name='Faces21_'+Date.now(),w=b+'/worlds/'+name,src='tool/output/'+fs.readdirSync('tool/output')[0]+'/服务器目录';
const entries=['behavior_packs/lm_projection_bp','resource_packs/lm_projection_rp'],prev=fs.readFileSync(b+'/server.properties');
fs.mkdirSync(w);fs.mkdirSync(name);fs.writeFileSync(name+'/server.properties',prev);
fs.writeFileSync(b+'/server.properties',prev.toString().replace(/^level-name=.*$/m,'level-name='+name));
for(const [i,e] of entries.entries()){
 const file=b+'/'+e;
 if(fs.existsSync(file))fs.renameSync(file,name+'/old'+i);
 fs.cpSync(src+'/'+e,file,{recursive:true});
 fs.writeFileSync(w+'/world_'+e.split('/')[0]+'.json',JSON.stringify([{pack_id:'a847b3b0-2f5e-4fa3-9e1a-62d5b3c1000'+(i+1),version:[1,0,21]}]));
}
const c=spawn(b+'/bedrock_server.exe',[],{cwd:b,windowsHide:true}),log=fs.createWriteStream('server.log');let started=false;
const cmd=s=>c.stdin.write(s+'\n');
c.stdout.on('data',d=>{log.write(d);if(started||!d.toString().includes('Server started'))return;started=true;
['tickingarea add circle 4 80 4 3 lm21','scriptevent lm:cmd version','scriptevent lm:cmd place star_rail_express 0 80 0','scriptevent lm:cmd place build_1 1 80 1','scriptevent lm:cmd list all','scriptevent lm:cmd probe p1','scriptevent lm:cmd probe p2','stop'].forEach((s,i)=>setTimeout(()=>cmd(s),2000+1500*i).unref())});
c.stderr.pipe(log,{end:false});setTimeout(()=>cmd('stop'),100000).unref();
c.on('exit',code=>{log.end();for(const [i,e] of entries.entries()){fs.renameSync(b+'/'+e,name+'/tested'+i);if(fs.existsSync(name+'/old'+i))fs.renameSync(name+'/old'+i,b+'/'+e)}fs.writeFileSync(b+'/server.properties',prev);console.log(code)});
