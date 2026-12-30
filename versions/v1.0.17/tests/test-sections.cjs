const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve('build/trial/output',fs.readdirSync('build/trial/output').find(n=>n.includes('maxcity')));
const s=require(root+'/input/lm_projection_bp/scripts/generated_catalog.js').CATALOG.structures.maxcity;
const {planProjection,rotateRuntimeOffset}=require('./lm/scripts/pure.js');
const style=require('./lm/scripts/config.js').CONFIG.defaults;
const p={x:0,y:-64,z:0,anchor:[0,0,0],mirror:'none',rotation:0,style,mode:'full',axis:'y',current:0,range:[0,3],distance:64,dimension:'minecraft:overworld',maxBlocks:32768};
const pl=(x,y,z,dimension=p.dimension)=>({location:{x,y,z},dimension});
const plan=(players,v={},cap=256)=>planProjection({...p,...v},s,{players,maxActorsPerProjection:cap});
const at=pl(48,-63,48),end=pl(511,319,511);
assert.equal(plan([]).actors.length,0);assert.equal(plan([pl(0,0,0,'minecraft:nether')]).actors.length,0);
assert.equal(plan([pl(-130,-64,-130)]).actors.length,0);
const q=plan([at]),last=plan([end]),both=plan([at,end]);
assert(q.actors.some(a=>a.far));assert(q.actors.some(a=>!a.far));assert.equal(last.actors.length,1);
assert(!q.actors.some(a=>a.geo===last.actors[0].geo));assert(both.actors.some(a=>a.geo===last.actors[0].geo));
assert.equal(plan([at],{},3).actors.length,3);
assert.equal(plan([at],{maxBlocks:1}).blockBudgetUsed<=1,true);
for(const mode of ['layer','progressive','range']){
 const a=plan([at],{mode,current:2,range:[1,2]}).actors;
 assert(a.length>0&&a.every(x=>!x.far));
 if(mode==='layer')assert(a.every(x=>x.layer===2));
 if(mode==='range')assert(a.every(x=>[1,2].includes(x.layer)));
}
for(const r of [90,180,270]){
 const [x,y,z]=rotateRuntimeOffset([511,383,511],r);
 const a=plan([pl(x,y-64,z)],{rotation:r}).actors;
 assert.equal(a.length,1);assert.equal(a[0].geo,last.actors[0].geo);
}
let peak=0,near=0,far=0;const t=performance.now();
for(let i=0;i<1024;i++){
 const a=plan([pl(i%512,-62,i%400),pl(511-i%512,-62,399-i%400)]);
 peak=Math.max(peak,a.actors.length);
 assert(a.actors.length<=144&&a.blockBudgetUsed<=32768);
 const ids=new Set(a.actors.map(x=>x.geo));assert.equal(ids.size,a.actors.length);
 for(const sec of Object.values(s.sections))if(ids.has(sec.far)&&sec.far!==sec.pieces[0][0])assert(!sec.pieces.some(([g])=>ids.has(g)));
 near+=a.actors.filter(x=>!x.far).length;far+=a.actors.filter(x=>x.far).length;
}
console.log('PASS sections',Object.keys(s.sections).length,'1024 plans peak',peak,'near',near,'far',far,'ms',Math.round(performance.now()-t));
