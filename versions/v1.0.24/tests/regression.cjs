const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('tool/studio.html','utf8'),nodes={};
for(const m of html.matchAll(/ id="(.*?)"/g)){assert(!nodes[m[1]],m[1]);nodes[m[1]]={value:'',checked:false,replaceChildren(){},append(){}}}
nodes.mode.value='standard';const ctx={document:{getElementById:id=>nodes[id],querySelectorAll:()=>Object.values(nodes),createElement:()=>({append(){}})},setInterval(){},fetch:()=>new Promise(()=>{}),FormData};vm.createContext(ctx);
const go=s=>vm.runInContext(s,ctx);go(html.split('<script>')[1].split('</script>')[0]);go("lib={mode:'client',id:'abc',revision:23};items=[{id:'house',f:'sample'}];buttons()");
assert(!nodes.build.disabled&&nodes.check.hidden&&nodes.build.textContent.includes('双包'));
nodes.mode.value='client';nodes.mode.onchange();assert(!nodes.build.disabled&&nodes.build.textContent.includes('展开')&&!nodes.rebuild.hidden);
nodes.mode.value='hot';nodes.mode.onchange();assert(nodes.build.disabled&&nodes.rebuild.hidden&&nodes.offline.hidden&&!nodes.check.hidden);
nodes.confirmed.checked=true;nodes.confirmed.onchange();assert(!nodes.build.disabled);go("send=(k,f)=>{globalThis.request=Object.fromEntries(f.entries())}");nodes.build.onclick();assert.equal(ctx.request.mode,'hot');assert.equal(ctx.request.from,'23/abc');
nodes.mode.value='standard';nodes.mode.onchange();assert(!nodes.confirmed.checked);go("lib.mode='standard'");nodes.mode.value='hot';nodes.mode.onchange();assert(nodes.confirmed.disabled&&nodes.build.disabled);
console.log('PASS interface mode controls and hot confirmation');
const std='standard/'+fs.readdirSync('standard')[0],cl='client/'+fs.readdirSync('client')[0],prev='../LM_1.0.22/final/'+fs.readdirSync('../LM_1.0.22/final')[0];
const rp='/input/lm_projection_rp/';let cnt=0;
for(const rel of fs.readdirSync(prev+rp,{recursive:true})){
 if(!rel.match(/(\.png|geometry\.json)$/))continue;
 const a=fs.readFileSync(prev+rp+rel);assert(a.equals(fs.readFileSync(std+rp+rel)));assert(a.equals(fs.readFileSync(cl+rp+rel)));cnt++;
}
console.log('1.0.22 model / texture files byte-identical',cnt);
const j=JSON.parse(fs.readFileSync(std+'/build-summary.json'));console.log(j.totals);assert(j.totals.cubes===72389);
