import { world, system, StructureSaveMode } from "@minecraft/server";

const frames = new Map();
let busy = false;
const vec = ([x,y,z]) => ({x,y,z});
const xyz = ({x,y,z}) => [x,y,z];
const limit = 64;
function bounds(f) {
  if (!f.a || !f.b) throw Error("请先用 /lm:pos1 和 /lm:pos2 选择两个对角方块。");
  const lo = f.a.map((v,i)=>Math.min(v,f.b[i]));
  const hi = f.a.map((v,i)=>Math.max(v,f.b[i]));
  const size = hi.map((v,i)=>v-lo[i]+1);
  if (size.some(v=>v>limit)) throw Error("选区 " + size.join("×") + " 超限，每边最多 64 格。请重新选点。");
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
function checksum(text) {
  let h=0;
  for(let i=0;i<text.length;i++) h=(Math.imul(h,31)+text.charCodeAt(i))>>>0;
  return h.toString(16);
}
function exportBox(dim,f,name,send) {
  if(busy)throw Error("已有导出任务，请稍后重试。");
  if(!/^[a-z][a-z0-9_]{0,31}$/.test(name)||['constructor','prototype','star_rail_express'].includes(name))throw Error("名称请用小写字母开头，限小写字母、数字、下划线，最多 32 位，不能使用保留名称。");
  const {lo,hi,size}=bounds(f);
  for(let x=Math.floor(lo[0]/16);x<=Math.floor(hi[0]/16);x++)
    for(let z=Math.floor(lo[2]/16);z<=Math.floor(hi[2]/16);z++)
      if(!dim.getBlock({x:x*16,y:lo[1],z:z*16}))throw Error("选区有未加载区块，请靠近后重试。");
  const id=Date.now().toString(36)+"_"+system.currentTick;
  const key="lm:tmp_"+id;
  const snap=world.structureManager.createFromWorld(key,dim,vec(lo),vec(hi),{includeEntities:false,includeBlocks:true,saveMode:StructureSaveMode.Memory});
  busy=true;
  send("选区已固定，正在导出 "+name+" · "+size.join("×"));
  system.runJob((function*(){
    try {
      const palette=[],cells=[],lookup=new Map();
      let i=0;
      for(let x=0;x<size[0];x++)for(let y=0;y<size[1];y++)for(let z=0;z<size[2];z++,i++){
        if(i%128===0)yield;
        const perm=snap.getBlockPermutation({x,y,z});
        if(!perm)throw Error("快照缺少方块，已停止。");
        if(perm.type.id==="minecraft:air")continue;
        const pair=[perm.type.id,perm.getAllStates()],k=JSON.stringify(pair);
        if(!lookup.has(k)){lookup.set(k,palette.length);palette.push(pair);}
        cells.push(i,lookup.get(k));
        if(cells.length>65536||palette.length>4096)throw Error("超过 32768 个非空气方块或 4096 种状态，请缩小选区。");
      }
      if(!cells.length)throw Error("全为空气，未导出。");
      const data=encodeURIComponent(JSON.stringify({name,size,lo,palette,cells}));
      const n=Math.ceil(data.length/540),sum=checksum(data);
      for(let j=0;j<n;j++){
        console.warn("LMBOX1|"+id+"|"+j+"|"+n+"|"+sum+"|"+data.slice(j*540,j*540+540)+"|END");
        if(j%4===3)yield;
      }
      send("导出完成 "+name+"，共 "+cells.length/2+" 格。编号 "+id+"。请保存服务器控制台日志交给回导工具。");
    }catch(e){send("导出失败："+e.message);}
    finally{busy=false;try{world.structureManager.delete(key);}catch{}}
  })());
}
export function selectBox(actor,action,args,send){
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
  if(action==="export")return exportBox(dim,f,String(args[0]||""),send);
  const {lo,hi,size}=bounds(f);
  send("范围 ["+lo+"] 至 ["+hi+"] · "+size.join("×")+"，含两端。确认后 /lm:export 名称");
  if(actor.player)outline(actor.player,f);
}
world.afterEvents.playerLeave.subscribe(e=>frames.delete(e.playerId));
