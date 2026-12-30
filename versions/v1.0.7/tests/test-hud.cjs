const fs = require("node:fs"), path=require("node:path"),assert=require("node:assert/strict");
const dir=fs.existsSync(path.join(__dirname,"lm"))?__dirname:path.join(__dirname,"../源码");
const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),"utf8"));
const bp=read("lm/manifest.json"), rp=read("rp/manifest.json"), hud=read("rp/ui/hud_screen.json");
const {makePacket}=require(path.join(dir,"lm/scripts/hud.js"));
assert.equal(bp.dependencies[0].uuid,rp.header.uuid);
assert.deepEqual(bp.dependencies[0].version,rp.header.version);
assert.deepEqual(bp.header.version,rp.header.version);
const root=hud.hud_actionbar_text;
assert.equal(root.variables.length,44);
const {normal,aim_top,aim_right}=Object.assign({},...root.controls);
assert.deepEqual(normal.offset,[0,"50%-68px"]);
assert.equal(aim_top.anchor_from,"top_middle");assert.equal(aim_right.anchor_from,"right_middle");
assert(!JSON.stringify(root).includes("button_mappings"));
const messages=["普通消息","§e§lTPS:§317","§b投影 §8· §f深板岩瓦楼梯","§6移动 §f100  64  236"];
function layout(s){
 const matches=root.variables.filter(rule=>{
   const m=/^\(not \(\(\$actionbar_text - '(LM[RT](?:--|\d\d)\|)'\) = \$actionbar_text\)\)$/.exec(rule.requires);
   assert(m);return s.replace(m[1],"")!==s;
 });
 if(!matches.length)return {normal:s};
 assert.equal(matches.length,1);const r=matches[0];
 const token=r.requires.split("'")[1];assert.equal(r.$lm_caption,"($actionbar_text - '"+token+"')");
 assert.notEqual(r.$lm_top,r.$lm_right);return {normal:r.$lm_bottom?r.$lm_status:null,where:r.$lm_top?"top":"right",text:s.replace(token,"")};
}
for(const right of [false,true])for(let n=-1;n<=20;n++)for(const text of messages.slice(2)){
 const label=layout(makePacket(right,n<0?null:n,text));assert.deepEqual(label,{normal:n<0?null:"§e§lTPS:§3"+n,where:right?"right":"top",text});
}
for(const text of messages.slice(0,2))assert.deepEqual(layout(text),{normal:text});
const names=fs.readFileSync(path.join(dir,"lm/scripts/hud.js"),"utf8").split("const BLOCK_NAMES_ZH = ")[1].split("};")[0];
const dict=new Function("return "+names+"};")();
const ids=new Set(Object.values(require(path.join(dir,"lm/scripts/generated_catalog.js")).CATALOG.structures).flatMap(s=>s.paletteNames.concat(s.tileDominantNames)));
for(const name of ids)assert(dict[name.replace(/^[^:]+:/,"")],name);
console.log("PASS HUD contract: top/right, 0..20 TPS and off, ordinary text, "+ids.size+" block names, manifests");
