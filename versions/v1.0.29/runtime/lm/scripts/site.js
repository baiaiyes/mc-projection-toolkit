import {transformCellOffset} from "./pure.js";
function has(sorted,n){
 let a=0,b=(sorted?.length||0)-1;
 while(a<=b){const m=(a+b)>>1,v=sorted[m];if(v===n)return true;if(v<n)a=m+1;else b=m-1}
 return false;
}
export function targetAt(p,s,cell,pi){
 const [x,y,z]=cell,flat=(x*s.size[1]+y)*s.size[2]+z;
 const d=transformCellOffset(x-p.anchor[0],y-p.anchor[1],z-p.anchor[2],p.mirror,p.rotation);
 const wet=has(s.waterCells,flat)?true:!s.waterCells||has(s.unknownWater,flat)?null:false;
 return {wet,expectedId:s.targetIds?.[pi]||s.paletteNames[pi],position:{x:p.x+d[0],y:p.y+d[1],z:p.z+d[2]}};
}
const names={oak_trapdoor:"trapdoor",jack_o_lantern:"lit_pumpkin",nether_portal:"portal",repeater:"unpowered_repeater"};
function norm(name){const id=name?.replace(/^minecraft:/,"");return names[id]||id}
export function compareSite(hit,block){
 if(!block)return {status:"unknown"};
 if(block.isAir)return {status:"air"};
 const actual=block.typeId,wet=typeof block.isWaterlogged==="boolean"?block.isWaterlogged:null;
 if(actual!==hit.expectedId&&norm(actual)!==norm(hit.sourceId))return {status:"other",actual,wet};
 if(hit.wet==null||wet==null)return {status:"type",actual,wet};
 return {status:hit.wet===wet?"same":hit.wet?"needsWater":"extraWater",actual,wet};
}
