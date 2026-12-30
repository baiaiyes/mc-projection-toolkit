import {system,world,ItemStack,GameMode,BlockPermutation} from "@minecraft/server";
import {commit,resolve,clearTarget,installPrinter} from "./printer.js";
import {CATALOG} from "./generated_catalog.js";
const say=t=>console.warn("QA26 "+t),ok=(v,t)=>{if(!v)throw Error(t);say("PASS "+t)};
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(e.id!=="lm:test26")return;
 system.run(()=>{try{
 const d=world.getDimension("overworld"),pos={x:5,y:85,z:5},b=d.getBlock(pos),eye={x:5.5,y:85.5,z:2.5},zone={dimension:d.id,lo:[0,60,0],hi:[10,100,10]};
 const floor=d.getBlock({x:5,y:84,z:5}),wall=d.getBlock({x:5,y:85,z:4});
 floor.setType("minecraft:stone");b.setType("minecraft:air");wall.setType("minecraft:air");
 const chest=d.getBlock({x:9,y:85,z:9});chest.setType("minecraft:chest");
 const bag=chest.getComponent("minecraft:inventory").container;bag.clearAll();
 const p={rotation:0,mirror:"none"},plan=resolve({name:"minecraft:glass",states:{}},p);
 say("floor "+floor.isSolid+" item "+plan.item.typeId+" lock "+plan.item.lockMode+" can "+typeof b.canPlace);
 for(const [id,states] of [["oak_trapdoor",{half:"top",facing:"north"}],["oak_stairs",{half:"bottom",facing:"west"}],["oak_slab",{type:"top"}],["stripped_oak_log",{axis:"x"}],["jack_o_lantern",{facing:"north"}],["sea_lantern",{}],["deepslate_tiles",{}]]){
  try{const a=resolve({name:"minecraft:"+id,states},{rotation:90,mirror:"none"});if(a){b.setPermutation(a.perm);say("STATE "+id+" "+JSON.stringify(b.permutation.getAllStates()));b.setType("minecraft:air")}else say("SKIP "+id)}catch(err){say("UNSUPPORTED "+id+" "+err)}
 }
 ok(commit(b,plan,bag)==="missing"&&b.isAir,"empty inventory");
 const named=new ItemStack("minecraft:glass",2);named.nameTag="reserved";bag.setItem(1,named);
 ok(commit(b,plan,bag)==="missing"&&bag.getItem(1).amount===2,"named stack untouched");
 const lore=new ItemStack("minecraft:glass",2);lore.setLore(["reserved"]);bag.setItem(2,lore);ok(commit(b,plan,bag)==="missing"&&bag.getItem(2).amount===2,"lore stack untouched");
 bag.setItem(0,new ItemStack("minecraft:glass",2));
 ok(commit(b,plan,bag)==="ok"&&bag.getItem(0).amount===1&&b.typeId==="minecraft:glass","real debit");
 ok(commit(b,plan,bag)==="blocked"&&bag.getItem(0).amount===1,"occupied no debit");
 b.setType("minecraft:air");try{commit({isAir:true,canPlace:()=>true,setPermutation(){throw Error("inject")}},plan,bag)}catch{}
 ok(bag.getItem(0)?.amount===1,"failed placement rollback");
 ok(commit(b,plan,bag)==="ok"&&!bag.getItem(0),"last item");b.setType("minecraft:air");
 ok(!clearTarget(d,pos,eye,2,zone),"range");
 ok(!clearTarget(d,pos,eye,4.5,{...zone,hi:[4,100,10]}),"outside zone");
 wall.setType("minecraft:stone");ok(!clearTarget(d,pos,eye,4.5,zone),"wall");wall.setType("minecraft:air");
 ok(clearTarget(d,pos,eye,4.5,zone),"supported visible");
 const dummy=d.spawnEntity("minecraft:armor_stand",{x:5.5,y:85,z:5.5});ok(!clearTarget(d,pos,eye,4.5,zone),"entity collision");dummy.remove();
 floor.setType("minecraft:air");ok(!clearTarget(d,pos,eye,4.5,zone),"unsupported");floor.setType("minecraft:stone");
 ok(commit(b,plan,null)==="ok"&&b.typeId==="minecraft:glass","creative");
 b.setType("minecraft:air");
 const user={name:"Printer Test",id:"fake",isValid:true,location:{x:5,y:84,z:2},getHeadLocation:()=>eye,dimension:d,getGameMode:()=>GameMode.Survival,getComponent:t=>t.includes("health")?{currentValue:20}:{container:bag},sendMessage:s=>say("msg "+s)};
 const instance={id:"p9",structure:"test",owner:user.id,dimension:d.id,x:5,y:85,z:5,anchor:[0,0,0],rotation:0,mirror:"none",axis:"y",mode:"layer",current:0,range:[0,0]};
 const catalog={structures:{test:{size:[2,2,1],orientations:{none_0:{bounds:{min:[0,0,0],size:[2,2,1]}}}}},printData:{test:{count:3,palette:[{name:"minecraft:glass",states:{}}],bins:{"0,0,0":[0,4,16]}}}};
 const stub={subscribe(){}},fake={afterEvents:{playerLeave:stub,entityDie:stub},getAllPlayers:()=>[user]};
 const machine=installPrinter({world:fake,system,catalog,get:()=>instance,preview:()=>false,log:say});
 const run=(creative=false)=>machine.start(user,instance,creative,4.5,4);
 const deny=(fn,name)=>{let refused=false;try{fn()}catch{refused=true}ok(refused,name)};
 deny(()=>run(),"default deny");
 const auth="grant overworld 0 60 0 10 100 10 Printer Test".split(" ");
 machine.command(auth);deny(()=>run(true),"creative privilege");
 instance.owner="other";deny(()=>run(),"not owner");instance.owner=user.id;
 const b2=d.getBlock({x:6,y:85,z:5}),upper=d.getBlock({x:5,y:86,z:5});
 b2.setType("minecraft:air");upper.setType("minecraft:air");d.getBlock({x:6,y:84,z:5}).setType("minecraft:stone");
 bag.setItem(0,new ItemStack("minecraft:glass",5));
 run();
 system.runTimeout(()=>{try{
  ok(b.typeId==="minecraft:glass"&&b2.typeId==="minecraft:glass"&&bag.getItem(0).amount===3,"scheduled survival two placements");
  ok(upper.isAir,"layer exclusion");
  machine.command(["off"]);b.setType("minecraft:air");
  system.runTimeout(()=>{try{ok(b.isAir&&bag.getItem(0).amount===3,"revocation");say("COMPLETE")}catch(e){say("FAIL "+e)}},6);
 }catch(e){machine.command(["off"]);say("FAIL "+e)}},14);

 }catch(err){say("FAIL "+err+" "+err.stack)}})
});


