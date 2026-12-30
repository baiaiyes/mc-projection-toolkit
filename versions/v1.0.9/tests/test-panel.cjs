// Node 24. Exercise the shipped modules against a simulated DDUI and tick loop.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const dir=fs.existsSync(path.join(__dirname,"lm"))?__dirname:path.join(__dirname,"../源码");
const scripts=path.join(dir,"lm/scripts");
const read=f=>fs.readFileSync(path.join(scripts,f+".js"),"utf8");
const {CONFIG}=require(path.join(scripts,"config.js")),{CATALOG}=require(path.join(scripts,"generated_catalog.js"));
const store=require(path.join(scripts,"store.js")),pure=require(path.join(scripts,"pure.js")),hud=require(path.join(scripts,"hud.js"));
const backend=read("main").split("const ENTITY_ID")[1].split("function deferCommand(")[0];
const now=()=>new Promise(resolve=>setImmediate(resolve));
let failed=false,events={},intervals=[],queue=[],memory=new Map(),warnings=[];
const signal=new Proxy({},{get:(_,k)=>({subscribe:fn=>(events[k]??=[]).push(fn)})});
const emit=(k,e)=>(events[k]||[]).forEach(fn=>fn(e));
const system={currentTick:0,runInterval:(fn,t)=>intervals.push([fn,t]),runTimeout:(fn,t)=>queue.push([fn,system.currentTick+t]),run:fn=>system.runTimeout(fn,1)};
async function tick(n=1){while(n--){
  ++system.currentTick;
  const todo=queue.filter(([fn,t])=>t<=system.currentTick);queue=queue.filter(([,t])=>t>system.currentTick);
  for(const [fn] of todo)fn();
  for(const [fn,t] of intervals)if(system.currentTick%t===0)fn();
  await now();
}}
const world={getAllPlayers:()=>[p,q],getDimension:()=>({getEntities:()=>[]}),getDynamicProperty:k=>memory.get(k),
  setDynamicProperty(k,v){if(failed)throw Error("test failure");memory.set(k,v);},beforeEvents:signal,afterEvents:signal};
const core={...pure,...store,CONFIG,CATALOG,world,system,CustomCommandParamType:{},CommandPermissionLevel:{},console:{warn(){},info(){}}};
const bridge=new Function(...Object.keys(core),"const ENTITY_ID"+backend+"\nreturn {execute,getState:()=>state,init,actorFrom,canManage};")(...Object.values(core));
class Obs{constructor(v){this.v=v}setData(v){this.v=v}getData(){return this.v}}
const val=o=>o instanceof Obs?o.v:o;
let busy=1,shows=0;
class Form{
 constructor(p,t){this.p=p;this.title=t;this.items=[];}
 add(kind,text,ref,opt={}){this.items.push({kind,text,ref,opt});return this}
 label(t,o){return this.add("label",t,null,o)}
 button(t,f,o){return this.add("button",t,f,o)}
 multiButtonRow(buttons,o){assert(buttons.length<=3);for(const b of buttons)this.button(b.label,b.onClick,{...b.options,...o});return this}
 dropdown(t,ref,options,o){assert(options.length);return this.add("dropdown",t,ref,o)}
 textField(t,ref,o){return this.add("textField",t,ref,o)}
 toggle(t,ref,o){return this.add("toggle",t,ref,o)}
 divider(){return this}closeButton(){this.canClose=true;return this}
 show(){shows++;if(busy-->0)return Promise.resolve("UserBusy");assert(this.canClose);this.p.form=this;return new Promise(r=>this.resolve=r)}
 close(){this.p.form=null;this.resolve("ServerClosed")}
 isShowing(){return this.p.form===this}
 visible(){return this.items.filter(b=>val(b.opt?.visible)!==false)}
 find(label){const b=this.visible().find(b=>val(b.text)?.includes(label)&&b.kind!=="label");assert(b,label+": "+this.visible().map(b=>val(b.text)));return b}
 click(label){const b=this.find(label);assert(!val(b.opt.disabled));b.ref()}
 edit(label,value){this.find(label).ref.setData(value)}
}
function player(id){
 const tags=new Set(),props=new Map();
 return {id,typeId:"minecraft:player",name:id,isValid:true,dimension:{id:"minecraft:overworld"},location:{x:10,y:64,z:10},held:"minecraft:stick",
  hasTag:t=>tags.has(t),addTag(t){if(tags.has(t))return false;tags.add(t);return true},removeTag:t=>tags.delete(t),
  getDynamicProperty:k=>props.get(k),setDynamicProperty:(k,v)=>props.set(k,v),getRotation:()=>({x:0,y:0}),getEntitiesFromViewDirection(){return this.targets||[]},
  onScreenDisplay:{data:[],setActionBar(){throw Error("LM wrote to TPS channel")},setTitle(x,options){this.data.push(x);assert.equal(options.stayDuration,11)}},sendMessage(m){this.message=m},getComponent(){return {container:{getItem:()=>({typeId:this.held})}}}};
}
const p=player("p"),q=player("q");bridge.init();
const env={CustomForm:Form,ObservableString:Obs,ObservableBoolean:Obs,ObservableNumber:Obs,...pure,...hud};
const install=new Function(...Object.keys(env),read("ui").replace(/^import [^;]+;/gm,"").replace("export function installProjectionUi","function installProjectionUi")+";return installProjectionUi")(...Object.values(env));
install({...bridge,world,system,log:m=>warnings.push(m),getCatalog:()=>CATALOG,pickProjectedBlock:pl=>pl.hit});
const use=pl=>emit("itemUse",{source:pl,itemStack:{typeId:"minecraft:stick"}});
const live=()=>bridge.getState().projections, title=s=>assert(p.form.title.v.includes(s),p.form.title.v+" wanted "+s);
const click=s=>p.form.click(s),edit=(s,v)=>p.form.edit(s,v), disk=()=>store.loadState(world,null).projections;
(async()=>{
 p.targets=[{entity:q}];use(p);await tick(5);assert.equal(shows,0);
 p.targets=[{entity:{typeId:'lm:ghost'}}];use(p);p.held="minecraft:stone";await tick(4);assert.equal(shows,0);
 p.held="minecraft:stick";use(p);use(p);await tick(10);assert.equal(shows,2);title("投影列表");assert(p.hasTag("weaponinspect:external_form"));
 click("准星提示");click("屏幕右侧");title("投影列表");assert.equal(hud.readPosition(p),1);assert.equal(hud.readPosition(q),0);
 p.addTag("tps");p.hit=q.hit={sourceId:"minecraft:stone_bricks",tileIndex:1};await tick(5);
 const bar=pl=>pl.onScreenDisplay.data.at(-1);
 assert.match(bar(p),/^LM:R\|.*石砖/);assert.match(bar(q),/^LM:T\|.*石砖/);assert(!p.hasTag("lm:projection_actionbar"));
 const before=p.onScreenDisplay.data.length;
 click("准星提示");click("关闭方块提示");await tick(16);assert.equal(p.onScreenDisplay.data.length,before);
 click("准星提示");click("顶部居中");await tick(5);assert.match(bar(p),/^LM:T\|.*石砖/);
 p.removeTag("tps");await tick(10);assert.match(bar(p),/^LM:T\|.*石砖/);p.hit=null;
 const prev=p.onScreenDisplay.data.length; await tick(18);assert.equal(p.onScreenDisplay.data.length,prev);
 console.log("PASS: stick input, FFPP priority, busy retry, duplicate prevention, HUD preferences, TPS, target release");
 click("新建投影");edit("X 坐标","1.5");click("创建投影");assert(!live().p1);edit("X 坐标","10");
 failed=true;click("创建投影");assert(!live().p1);title("新建投影");failed=false;
 click("创建投影");title("投影操作");click("返回");title("投影列表");click("p1");click("分层显示");click("显示全部");
 assert.equal(live().p1.mode,"full");click("下一层");assert.equal(live().p1.mode,"layer");assert.equal(live().p1.current,1);
 click("分层显示");click("连续层范围");edit("起始层","4");edit("结束层","2");click("显示选中范围");title("连续层范围");
 edit("起始层","0");click("显示选中范围");assert.deepEqual(live().p1.range,[0,2]);
 click("分层显示");click("分层方向");edit("分层方向",0);click("应用方向");assert.equal(live().p1.axis,"x");click("返回");
 click("颜色与边界");edit("主体颜色",1);edit("显示边界线框",false);click("保存样式");assert.equal(live().p1.style.color,"blue");assert.equal(live().p1.border,false);
 click("隐藏投影");assert(live().p1.hidden);click("显示投影");assert(!live().p1.hidden);
 click("坐标移动");edit("X 坐标","32");click("移动到指定位置");assert.equal(live().p1.x,32);click("撤销上次移动");assert.equal(live().p1.x,10);
 console.log("PASS: placement, failed save, page stack, layers, ranges, axis, style, visibility, undo");
 click("跟随移动");await tick(4);assert(!p.form);assert(!p.hasTag("weaponinspect:external_form"));p.location={x:20,y:64,z:10};await tick(4);assert.equal(live().p1.x,20);assert.equal(disk().p1.x,10);
 p.location={x:10,y:64,z:10};use(p);await tick(9);title("投影操作");assert.equal(live().p1.x,10);
 click("跟随移动");await tick(4);p.location={x:11,y:64,z:10};await tick(3);use(p);await tick(9);assert.equal(disk().p1.x,11);
 click("跟随移动");await tick(4);p.location={x:17,y:64,z:10};await tick(4);emit("playerSwingStart",{player:p,swingSource:"Mine"});await tick(9);assert.equal(live().p1.x,11);title("投影操作");
 click("删除投影");failed=true;click("确认永久删除");title("确认删除");assert(live().p1);failed=false;click("确认永久删除");assert(!live().p1);title("投影列表");
 for(let i=0;i<7;i++)bridge.execute(bridge.actorFrom({sourceEntity:p}),"place",["star_rail_express","0","70","0"],{quiet:true});
 click("刷新列表");click("下一页");click("p7");title("投影操作");click("投影列表");click("上一页");click("p2");click("跟随移动");await tick(4);p.location={x:28,y:64,z:10};await tick(5);p.isValid=false;emit("playerLeave",{playerId:p.id});assert.equal(live().p2.x,0);
 console.log("PASS: preview rollback, shared world save, confirm, cancel, deletion safety, pagination, player leave");
 assert(!warnings.length,warnings.join("\n"));
})().catch(e=>{console.error(e,warnings);process.exitCode=1});


