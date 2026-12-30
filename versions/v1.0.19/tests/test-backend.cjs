/* Node 24+. Run against the packaged LM source. No writes to the Minecraft world. */
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const scripts = [path.join(__dirname, "lm/scripts"), path.join(__dirname, "../lm/scripts"), path.join(__dirname, "../源码/lm/scripts")].find(p=>fs.existsSync(path.join(p,"main.js")));
const read = name => fs.readFileSync(path.join(scripts, name + ".js"), "utf8");
const backend = read("main").split("const ENTITY_ID")[1].split("function deferCommand(")[0];
const { CONFIG } = require(path.join(scripts, "config.js"));
const { CATALOG } = require(path.join(scripts, "generated_catalog.js"));
const pure = require(path.join(scripts, "pure.js"));
const store = require(path.join(scripts, "store.js"));
const memory = new Map();
let failures = 0, writes = 0, fail = false;
const world = {
  getAllPlayers: () => [], getDimension: () => ({getEntities: () => []}),
  getDynamicProperty: key => memory.get(key),
  setDynamicProperty(key, value) {
    if (fail) { failures++; throw new Error("Injected storage failure"); }
    if (key === "lmproj_store_cur") writes++;
    memory.set(key, value);
  }
};
const imports = { ...pure, ...store, CONFIG, CATALOG, world, CustomCommandParamType:{}, CommandPermissionLevel:{}, console:{warn(){},info(){}} };
const {execute,live} = new Function(...Object.keys(imports), "const ENTITY_ID" + backend + "\nreturn {execute,live:()=>state.projections};")(...Object.values(imports));
const player = id => ({id, name:id, isPlayer:true, player:{dimension:{id:"minecraft:overworld"}, hasTag:()=>false}});
const one = player("one"), two=player("two");
const call=(action,args,opts={},who=one) => execute(who, action, args, {quiet:true,...opts});
const disk=()=>store.loadState(world,null).projections;
const place = x=>call("place",[Object.keys(CATALOG.structures)[0],x,64,0]);
const move=(p,x,previewToken,opts={},who=one)=>call("move",[p,x,64,0],{previewToken,...opts},who);
assert.equal(place(1),true);assert.equal(place(2),true);
const original = JSON.stringify(live().p1);
const initWrites=writes;
assert.equal(move("p1",10,"first",{persist:false}),true);
assert.equal(move("p1",11,"first",{persist:false}),true);
assert.equal(move("p2",12,"second",{persist:false},two),true);
assert.equal(writes,initWrites);
assert.throws(()=>move("p1",80,"first",{persist:false},two),/PREVIEW_BUSY/);
assert.throws(()=>move("p1",80,"wrong",{cancelPreview:true}),/PREVIEW_BUSY/);
assert.throws(()=>call("delete",["p1"]),/PREVIEW_BUSY/);
assert.throws(()=>call("style",["p1","opacity","60"]),/PREVIEW_BUSY/);
assert.equal(place(3),true);
assert.equal(JSON.stringify(disk().p1),original);
assert.equal(disk().p2.x,2);
assert.equal(move("p2",13,"second",{},two),true);
assert.equal(disk().p1.x,1);assert.equal(disk().p2.x,13);assert.equal(live().p1.x,11);
fail=true;
assert.equal(move("p1",99,"first"),false);
assert.equal(disk().p1.x,1);assert.equal(live().p1.x,11);
assert.equal(move("p1",999,"first",{cancelPreview:true}),true);
assert.equal(JSON.stringify(live().p1),original);
assert.throws(()=>move("p1",100,"first"),/BAD_PREVIEW/);
assert.equal(place(4),false);assert(!live().p4);
assert.equal(call("delete",["p3"]),false);assert(live().p3);
assert.equal(call("panelstyle",["p3",{color:"gold",border:false}]),false);
assert.notEqual(live().p3.style.color,"gold");
assert.equal(failures,4);fail=false;
const count=writes;
assert.equal(call("panelstyle",["p3",{opacity:"40",border:false,currentOpacity:60,color:"blue",accent:"orange"}]),true);
assert.equal(writes,count+1);assert.equal(disk().p3.style.color,"blue");assert.equal(disk().p3.style.currentOpacity,"60");assert.equal(live().p3.border,false);
for (const patch of ["{}",null,{hidden:true},{color:"cyan",border:"false"},{opacity:1},[],{accent:"purple"}]) assert.throws(()=>call("panelstyle",["p3",patch]),/BAD_STYLE/);
assert.equal(live().p3.style.color,"blue");assert.equal(writes,count+1);
assert.equal(call("mode",["p3","full"]),true);
assert.equal(call("layer",["p3","next"]),true);assert.equal(live().p3.mode,"full");
for(const mode of ["full","progressive","range"]) {
  call("mode",["p3",mode]);
  const pre=writes;
  assert.equal(call("layer",["p3","set",3],{focusLayer:true}),true);
  assert.equal(writes,pre+1);
  assert.equal(disk().p3.mode,mode==="progressive"?mode:"layer");
  assert.equal(live().p3.current,3);
}
assert.equal(call("delete",["p3"]),true);assert(!disk().p3);
let cubes=0;
for(const s of Object.values(CATALOG.structures))for(const [i,boxes] of s.pickGeos.entries()){
  const b=s.pickBounds[i];if(!b||!boxes)continue;
  for(const c of boxes) {
    for(let k=0;k<3;k++)assert(c[k]>=b[k] && c[k]+c[k+3]<=b[k+3],"cuboid exceeds bounding box");
    cubes++;
  }
}
console.log("PASS backend: preview isolation, rollback, failure handling, atomic styles, layer mode, "+cubes+" HUD bounding checks");
