import {BlockPermutation,ItemStack,GameMode} from "@minecraft/server";
import {placementGeometry,transformCellOffset} from "./pure.js";
import {recipe,inside,inLayer} from "./printRules.js";
const dirs=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const center=a=>({x:a.x+.5,y:a.y+.5,z:a.z+.5});
const tell=(p,m)=>{try{p.sendMessage("§b[打印机] §r"+m)}catch{}};
export function permission(args,players){
 const [dimension,...rest]=args,nums=rest.slice(0,6).map(Number),name=rest.slice(6).join(" ");
 check(["overworld","nether","the_end"].includes(dimension)&&nums.length===6&&nums.every(Number.isSafeInteger)&&name,"用法 grant overworld x1 y1 z1 x2 y2 z2 玩家名");
 const lo=nums.slice(0,3).map((n,i)=>Math.min(n,nums[i+3])),hi=nums.slice(0,3).map((n,i)=>Math.max(n,nums[i+3]));
 check(hi.every((n,i)=>n-lo[i]<512&&Math.abs(n)<=30000000),"每边最多 512 格");
 const p=players.find(v=>v.name===name);check(p,"玩家不在线");
 return {id:p.id,dimension:"minecraft:"+dimension,lo,hi};
}
export function resolve(src,p){
 const r=recipe(src,p);if(!r)return;
 const perm=BlockPermutation.resolve(r.id,r.states);
 if(perm.type.id!==r.id||!Object.entries(r.states).every(([k,v])=>perm.getState(k)===v))return;
 const item=perm.getItemStack(1);
 if(!item||item.typeId!==r.id)return;
 return {perm,item:new ItemStack(item.typeId,1)};
}
// Synchronous reservation, no asynchronous work between debit and placement.
export function commit(block,plan,bag){
 if(!block?.isAir||block.isWaterlogged||(typeof block.canPlace==="function"&&!block.canPlace(plan.perm)))return "blocked";
 let slot=-1,before;
 if(bag){
  for(let i=0;i<bag.size;i++){
   const it=bag.getItem(i);
   if(it&&it.typeId===plan.item.typeId&&it.isStackableWith(plan.item)&&!it.nameTag&&!it.getLore().length&&!it.keepOnDeath&&!it.getDynamicPropertyIds().length&&it.lockMode==="none"){before=it;slot=i;break}
  }
  if(slot<0)return "missing";
  const after=before.amount===1?undefined:before.clone();if(after)after.amount--;
  bag.setItem(slot,after);
  const now=bag.getItem(slot);
  check(after?now?.amount===after.amount&&now.isStackableWith(before):!now,"扣料未确认，已停机，请核查背包");
 }
 try{
  check(block.isAir,"目标已变化");block.setPermutation(plan.perm);
 }catch(e){
  // Never issue a second item if the write took effect or its result is uncertain.
  if(bag&&block.isAir){
   const now=bag.getItem(slot);
   check(before.amount===1?!now:now?.amount===before.amount-1&&now.isStackableWith(before),"库存状态异常，未自动退款");
   bag.setItem(slot,before);
   const restored=bag.getItem(slot);check(restored?.amount===before.amount&&restored.isStackableWith(before),"退款未确认，请核查背包");
  }
  throw e;
 }
 check(block.typeId===plan.perm.type.id,"落块状态不确定，已停机，请核查现场");
 return "ok";
}
export function clearTarget(dim,at,eye,radius,zone){
 if(!inside(zone,dim.id,at))return;
 const c=center(at),v={x:c.x-eye.x,y:c.y-eye.y,z:c.z-eye.z},d=Math.hypot(v.x,v.y,v.z);
 if(d>radius||d<.6)return;
 const b=dim.getBlock(at);if(!b?.isAir||b.isWaterlogged)return;
 if(dim.getBlockFromRay(eye,{x:v.x/d,y:v.y/d,z:v.z/d},{maxDistance:d,includeLiquidBlocks:true,includePassableBlocks:true}))return;
 if(!dirs.some(([x,y,z])=>{
  const t={x:at.x+x,y:at.y+y,z:at.z+z};
  if(!inside(zone,dim.id,t))return false;
  const adj=dim.getBlock(t);return adj&&!adj.isAir&&!adj.isLiquid&&!adj.isWaterlogged&&(adj.isSolid===true||adj.isSolid===undefined&&/^minecraft:(stone|cobblestone|dirt|grass_block|glass|calcite|obsidian|sea_lantern|glowstone|deepslate_tiles|deepslate_bricks|[a-z_]+_(planks|wool|concrete|stained_glass|log|bricks))$/.test(adj.typeId));
 }))return;
 if(dim.getPlayers({location:c,maxDistance:3}).some(pl=>{const t=pl.location;return Math.abs(t.x-c.x)<.85&&Math.abs(t.z-c.z)<.85&&t.y<at.y+1&&t.y+1.9>at.y}))return;
 if(dim.getEntities({location:{x:at.x+.001,y:at.y+.001,z:at.z+.001},volume:{x:.998,y:.998,z:.998}}).some(e=>e.typeId!=="lm:ghost"&&e.typeId!=="minecraft:item"))return;
 return b;
}
const signature=p=>JSON.stringify([p.structure,p.dimension,p.x,p.y,p.z,p.anchor,p.rotation,p.mirror,p.mode,p.axis,p.current,p.range,p.owner]);
export function installPrinter({world,system,catalog,get,preview,log}){
 const grants=new Map(),jobs=new Map();let running=false,round=0,last=0;
 function stop(id,reason){const j=jobs.get(id);jobs.delete(id);if(j&&reason)tell(j.player,reason+"，本次放置 "+j.done+" 格")}
 const revoke=id=>{grants.delete(id);stop(id,"授权结束")};
 world.afterEvents.playerLeave.subscribe(e=>revoke(e.playerId));
 world.afterEvents.entityDie.subscribe(e=>{try{if(e.deadEntity.typeId==="minecraft:player")stop(e.deadEntity.id,"死亡停机")}catch{}});
 function command(args){
  if(args[0]==="off"){for(const id of grants.keys())revoke(id);return "打印机已全服关闭，授权已清空"}
  if(args[0]==="grant"||args[0]==="creative"){
   const g=permission(args.slice(1),world.getAllPlayers());revoke(g.id);
   g.creative=args[0]==="creative";g.expires=system.currentTick+36000;grants.set(g.id,g);return "仅授权指定区域 36000 tick，玩家仍需在木棍菜单启动";
  }
  if(args[0]==="revoke"){const p=world.getAllPlayers().find(x=>x.name===args.slice(1).join(" "));check(p,"玩家不在线");revoke(p.id);return "已撤销"}
  return "打印机默认关闭，授权 "+[...grants.values()].filter(g=>g.expires>system.currentTick).length+"，运行 "+jobs.size;
 }
 function validate(j){
  const u=j.player,p=get(j.id),zone=grants.get(u.id);
  check(u.isValid&&u.getComponent("minecraft:health")?.currentValue>0,"玩家不可用");
  check(zone&&zone.expires>system.currentTick,"未授权或已过期，请联系管理员划定施工区");
  check(p&&p.owner===u.id&&!p.hidden&&!preview(p.id)&&signature(p)===j.sig,"投影已变化、隐藏、移动或不属于你");
  check(u.dimension.id===p.dimension&&inside(zone,p.dimension,{x:Math.floor(u.location.x),y:Math.floor(u.location.y),z:Math.floor(u.location.z)}),"请在授权区域内操作");
  check(!j.creative||zone.creative,"创造打印需要控制台单独授权");
  check(u.getGameMode()===(j.creative?GameMode.Creative:GameMode.Survival),"打印模式与实际游戏模式不符");
  check(catalog.printData?.[p.structure],"此投影缺少安全打印数据，请用原始结构重建");
  return {p,zone};
 }
 function process(j){
  const {p,zone}=validate(j),u=j.player,eye=u.getHeadLocation(),data=catalog.printData[p.structure],s=catalog.structures[p.structure];
  const {cell0,min}=j.geometry;
  const [mx,my,mz]=transformCellOffset(eye.x-cell0[0]-.5,eye.y-cell0[1]-.5,eye.z-cell0[2]-.5,"none",-p.rotation);
  const local=[p.mirror==="x"?-mx:mx,my,p.mirror==="z"?-mz:mz];
  // Rebuild only the small list of 4x4x4 buckets. Never scan or sort a full projection.
  const key=local.map(Math.floor).join();
  if(j.key!==key){
   j.key=key;j.index=0;j.slot=0;j.near=[];j.total=0;
   const lo=local.map(v=>Math.floor((Math.floor(v)-j.radius)/4)),hi=local.map(v=>Math.floor((Math.floor(v)+1+j.radius)/4));
   for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
    const bin=data.bins[x+","+y+","+z];if(!bin?.length)continue;
    j.total+=bin.length;j.near.push({x,y,z,bin,dist:(x*4+1.5-local[0])**2+(y*4+1.5-my)**2+(z*4+1.5-local[2])**2});
   }
   j.near.sort((a,b)=>a.dist-b.dist);
  }
  let rays=0;
  for(let n=0;n<Math.min(32,j.total)&&rays<4;n++){
   const {x,y,z,bin}=j.near[j.slot],v=bin[j.index++],pi=v>>>6;
   if(j.index>=bin.length){j.index=0;j.slot=(j.slot+1)%j.near.length}
   const a=x*4+((v>>4)&3),b=y*4+((v>>2)&3),c=z*4+(v&3);
   if((a-local[0])**2+(b-my)**2+(c-local[2])**2>j.radius**2||a<0||b<0||c<0||a>=s.size[0]||b>=s.size[1]||c>=s.size[2])continue;
   const t=transformCellOffset(a,b,c,p.mirror,p.rotation),at={x:t[0]+cell0[0],y:t[1]+cell0[1],z:t[2]+cell0[2]};
   if(!inLayer(p,at,min)||!inside(zone,p.dimension,at))continue;
   if(!j.plans.has(pi)){
    try{j.plans.set(pi,resolve(data.palette[pi],p)||null)}catch{j.plans.set(pi,null)}
   }
   const plan=j.plans.get(pi);if(!plan||!u.dimension.getBlock(at)?.isAir)continue;
   rays++;
   const target=clearTarget(u.dimension,at,eye,j.radius,zone);if(!target)continue;
   const bag=j.creative?null:u.getComponent("minecraft:inventory")?.container;
   check(j.creative||bag,"背包不可用");
   const result=commit(target,plan,bag);
   if(result==="ok"){j.done++;if(j.done%50===0)tell(u,"本次已放置 "+j.done+" 格");return}
   if(result==="missing"&&system.currentTick>=j.notify){tell(u,"缺少普通材料 "+plan.item.typeId+"，已跳过");j.notify=system.currentTick+100}
  }
 }
 function pump(){
  if(!jobs.size){running=false;return}
  const now=Date.now(),tick=system.currentTick,list=[...jobs.values()];
  if(!last||now-last<350){
   const start=Date.now();let used=0;
   for(let i=0;i<list.length&&used<8&&Date.now()-start<5;i++){
    const j=list[round++%list.length];if(j.next>tick)continue;
    used++;j.next=tick+j.period;
    try{process(j)}catch(e){log("Printer stop "+j.id+" "+e);stop(j.player.id,"停机 "+e.message)}
   }
  }
  last=now;system.runTimeout(pump,4);
 }
 function start(player,p,creative,radius,period){
  check([2,3,4.5].includes(radius)&&[20,8,4].includes(period),"参数无效");
  const j={id:p.id,player,creative,radius,period,sig:signature(p),next:0,done:0,notify:0,plans:new Map()};
  validate(j);j.geometry=placementGeometry(p,catalog.structures[p.structure]);
  stop(player.id,"切换任务");jobs.set(player.id,j);if(!running){running=true;last=0;system.runTimeout(pump,4)}
 }
 function status(player,p){
  const j=jobs.get(player.id),g=grants.get(player.id),d=catalog.printData?.[p.structure];
  return (j?"§a运行中 "+j.id+" · 本次 "+j.done+" 格":"§7已关闭")+"§r\n"+(g&&g.expires>system.currentTick?(g.creative?"创造授权 ":"生存授权 ")+g.dimension+" "+g.lo.join()+" 至 "+g.hi.join():"尚未获得临时施工区授权")+"\n"+(d?"候选 "+d.count+" 格 · 仅打印当前显示范围":"无安全打印数据，请从原结构重建");
 }
 function stopProjection(pid){for(const [id,j] of jobs)if(j.id===pid)stop(id,"投影已调整")}
 return {start,stop,status,command,stopProjection};
}

