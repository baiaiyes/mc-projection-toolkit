import { world, system, BlockVolume } from "@minecraft/server";

const frames = new Map();
let busy = false;
const vec = ([x,y,z]) => ({x,y,z});
const xyz = ({x,y,z}) => [x,y,z];
const limit = [512,384,512];
function bounds(f) {
  if (!f.a || !f.b) throw Error("请先用 /lm:pos1 和 /lm:pos2 选择两个对角方块。");
  const lo = f.a.map((v,i)=>Math.min(v,f.b[i]));
  const hi = f.a.map((v,i)=>Math.max(v,f.b[i]));
  const size = hi.map((v,i)=>v-lo[i]+1);
  if (size.some((v,i)=>v>limit[i])) throw Error("选区 " + size.join("×") + " 超限，X/Y/Z 最大 512×384×512。请重新选点。");
  return {lo,hi,size};
}
function outline(player, f) {
  const {lo,hi,size}=bounds(f);
  const points=[];
  for(let axis=0;axis<3;axis++) for(let mask=0;mask<4;mask++) {
    const b=(axis+1)%3,c=(axis+2)%3;
    const count=Math.min(16,size[axis]);
    for(let i=0;i<=count;i++) {
      const q=lo.slice();
      q[axis]+=size[axis]*i/count;
      if(mask&1)q[b]=hi[b]+1;
      if(mask&2)q[c]=hi[c]+1;
      points.push(vec(q));
    }
  }
  const token=f.preview={};
  let pass=0;
  function draw(){
    try {
      if(f.preview!==token || frames.get(player.id)!==f || player.dimension.id!==f.dim)return;
      for(let i=pass%4;i<points.length;i+=4) {
        try {player.spawnParticle("minecraft:basic_flame_particle",points[i]);} catch {}
      }
      if(++pass<80)system.runTimeout(draw,4);
    } catch {}
  }
  draw();
}
const waitTick = () => new Promise(resolve=>system.runTimeout(resolve,1));
const report = j => j.name+" · "+j.phase+" "+Math.floor(j.done*100/j.total)+"% · "+j.count+" 格 · "+(system.currentTick-j.start)+" tick";
function check(j){if(j.cancel)throw Error("任务已取消，未完成的日志不能回导。");}
async function scan(j,dim,lo,hi,size,send) {
  const manager=world.tickingAreaManager;
  const key="lm_export_"+j.start;
  const carts=[],wet=[],seenCarts=new Set();
  const palette=[],lookup=new Map(),chunks=[];
  let buffer="",hash=0,last=system.currentTick,started=Date.now(),steps=0;
  function append(s){
    for(let i=0;i<s.length;i++)hash=(Math.imul(hash,31)+s.charCodeAt(i))>>>0;
    buffer+=s;
    while(buffer.length>=540){chunks.push(buffer.slice(0,540));buffer=buffer.slice(540);}
  }
  async function pause(){
    await waitTick();check(j);
    if(system.currentTick-last>=100){send(report(j));last=system.currentTick;}
    started=Date.now();steps=0;
  }
  append(encodeURIComponent(JSON.stringify({name:j.name,size,lo}).slice(0,-1)+',"cells":['));
  // The grid is aligned to world chunks, including negative coordinates.
  // Read at most four chunks at once, one 16x16x16 native query per slice.
  for(let ax=Math.floor(lo[0]/32)*32;ax<=hi[0];ax+=32)
  for(let az=Math.floor(lo[2]/32)*32;az<=hi[2];az+=32){
    check(j);
    const x0=Math.max(lo[0],ax),z0=Math.max(lo[2],az),x1=Math.min(hi[0],ax+31),z1=Math.min(hi[2],az+31);
    const opts={dimension:dim,from:vec([x0,lo[1],z0]),to:vec([x1,hi[1],z1])};
    let pinned=false;
    try{
      if(manager){
        if(!manager.hasCapacity(opts))throw Error("临时区块额度不足，请稍后重试。");
        await manager.createTickingArea(key,opts);pinned=true;
      }
      check(j);
      const found=dim.getEntities({location:opts.from,volume:{x:x1-x0+.9999,y:size[1]-.0001,z:z1-z0+.9999}});
      for(const e of found){
        if(!/^minecraft:(?:(?:chest|hopper|tnt|furnace|command_block|spawner)_)?minecart$/.test(e.typeId)||seenCarts.has(e.id))continue;
        const pos=xyz(e.location);if(!pos.every((v,i)=>v>=lo[i]&&v<hi[i]+1))continue;
        seenCarts.add(e.id);
        if(carts.length<128)carts.push([e.typeId,pos.map(v=>Math.round(v*1000)/1000),Math.round(e.getRotation().y)]);
      }
      for(let xx=ax;xx<=x1;xx+=16)for(let zz=az;zz<=z1;zz+=16){
        if(xx+15<x0||zz+15<z0)continue;
        for(let y=lo[1];y<=hi[1];y+=16){
          const from=vec([Math.max(x0,xx),y,Math.max(z0,zz)]);
          const to=vec([Math.min(x1,xx+15),Math.min(hi[1],y+15),Math.min(z1,zz+15)]);
          const hits=dim.getBlocks(new BlockVolume(from,to),{excludeTypes:["minecraft:air"]},false);
          for(const pos of hits.getBlockLocationIterator()){
            const block=dim.getBlock(pos);
            if(!block)throw Error("区块未加载，任务已停止。");
            if(block.isAir)continue;
            const perm=block.permutation,pair=[perm.type.id,perm.getAllStates()],k=JSON.stringify(pair);
            if(!lookup.has(k)){lookup.set(k,palette.length);palette.push(k);}
            const index=((pos.x-lo[0])*size[1]+pos.y-lo[1])*size[2]+pos.z-lo[2];
            if(block.isWaterlogged===true)wet.push(index);
            append((j.count?"%2C":"")+index+"%2C"+lookup.get(k));
            if(++j.count>200000||palette.length>4095)throw Error("超过 20 万个非空气方块或 4095 种非空气状态。");
            if(++steps>=384||(steps%32===0&&Date.now()-started>=3))await pause();
          }
          j.done+=(to.x-from.x+1)*(to.y-from.y+1)*(to.z-from.z+1);
          if(++j.slices%6===0||Date.now()-started>=3)await pause();
        }
      }
    }finally{if(pinned)manager.removeTickingArea(key);}
    await pause();
  }
  if(!j.count)throw Error("选区全为空气。");
  append(encodeURIComponent('],"palette":['));
  for(let i=0;i<palette.length;i++){
    append(encodeURIComponent((i?",":"")+palette[i]));
    if(i%64===63)await pause();
  }
  append(encodeURIComponent('],"carts":'+JSON.stringify(carts)+',"wet":['));
  for(let i=0;i<wet.length;i++){append((i?"%2C":"")+wet[i]);if(i%1024===1023)await pause()}
  send("矿车记录 "+carts.length+" / "+seenCarts.size+"，含水格 "+wet.length);
  append(encodeURIComponent("]}"));if(buffer)chunks.push(buffer);
  j.phase="写出";j.total=chunks.length;j.done=0;
  send(report(j));const sum=hash.toString(16);
  for(let i=0;i<chunks.length;i++){
    check(j);
    console.warn("LMBOX1|"+j.id+"|"+i+"|"+chunks.length+"|"+sum+"|"+chunks[i]+"|END");
    j.done++;
    if(i%6===5&&j.done<chunks.length)await pause();
  }
  send("导出完成 "+report(j)+" · 编号 "+j.id);
}
function exportBox(actor,dim,f,name,send){
  if(busy)throw Error("已有导出任务，请先 /lm:progress 查看。");
  if(!/^[a-z][a-z0-9_]{0,31}$/.test(name)||/^(constructor|prototype|star_rail_express|con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name))throw Error("名称必须以小写字母开头，限小写字母、数字、下划线，最多 32 位，不能用保留名。");
  const {lo,hi,size}=bounds(f);
  const j=busy={name,owner:actor.id,start:system.currentTick,id:Date.now().toString(36)+"_"+system.currentTick,phase:"扫描",done:0,total:size[0]*size[1]*size[2],slices:0,count:0};
  send("开始分区导出 "+size.join("×")+"，请暂时不要修改建筑。/lm:progress 查看，/lm:cancel 取消。");
  scan(j,dim,lo,hi,size,send).catch(e=>send("导出停止："+e.message)).finally(()=>{busy=null;});
}
export function selectBox(actor,action,args,send){
  if(action==="progress"||action==="cancel"){
    if(!busy){send("当前没有导出任务。");return;}
    if(action==="cancel"){
      if(!actor.isConsole&&busy.owner!==actor.id)throw Error("只有发起者或控制台可取消。");
      busy.cancel=true;send("已请求取消，正在释放区块。");return;
    }
    send(report(busy));return;
  }
  const dim=actor.player?.dimension ?? world.getDimension("overworld");
  const f=frames.get(actor.id)??{dim:dim.id};
  if(action==="clearbox"){frames.delete(actor.id);send("已清除选区。");return;}
  if(f.dim!==dim.id)throw Error("选区在其他维度，请先 /lm:clearbox。");
  if(action==="pos1"||action==="pos2"){
    let q=args.slice(0,3).filter(v=>v!==undefined).map(Number);
    if(!q.length){
      const hit=actor.player?.getBlockFromViewDirection({maxDistance:32});
      if(!hit)throw Error("请瞄准 32 格内的方块，或填写 x y z。");
      q=xyz(hit.block.location);
    }
    if(q.length!==3||!q.every(Number.isInteger)||q[1]<dim.heightRange.min||q[1]>=dim.heightRange.max||Math.abs(q[0])>30000000||Math.abs(q[2])>30000000)throw Error("请填写维度内的三个整数坐标。");
    f[action==="pos1"?"a":"b"]=q;
    f.preview=null;frames.set(actor.id,f);
    send(action+" = "+q.join(", "));
    if(!f.a||!f.b)return;
  }
  if(action==="export")return exportBox(actor,dim,f,String(args[0]||""),send);
  const {lo,hi,size}=bounds(f);
  send("范围 ["+lo+"] 至 ["+hi+"] · "+size.join("×")+"，含两端。确认后 /lm:export 名称");
  if(actor.player)outline(actor.player,f);
}
world.afterEvents.playerLeave.subscribe(e=>{frames.delete(e.playerId);if(busy?.owner===e.playerId)busy.cancel=true;});
