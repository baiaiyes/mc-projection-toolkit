import {transformCellOffset} from "./pure.js";
const stairs=["east","west","south","north"], trap=["west","east","north","south"], cardinal=["south","west","north","east"];
const alias={oak_trapdoor:"trapdoor",jack_o_lantern:"lit_pumpkin"};
const plain=/^(?:stone|cobblestone|mossy_cobblestone|stone_bricks|mossy_stone_bricks|bricks|obsidian|glass|tinted_glass|sea_lantern|glowstone|calcite|dirt|andesite|diorite|granite|sandstone|smooth_stone|deepslate_tiles|deepslate_bricks|polished_deepslate|cobbled_deepslate|quartz_block|iron_block|gold_block|diamond_block|emerald_block|nether_bricks|blackstone|end_stone|[a-z_]+_(?:planks|stained_glass|wool|concrete|terracotta|bricks))$/;
function turn(f,p){
 const i=stairs.indexOf(f);if(i<0)throw Error("朝向缺失");
 const [x,,z]=transformCellOffset([1,-1,0,0][i],0,[0,0,1,-1][i],p.mirror,p.rotation);
 return x===1?"east":x===-1?"west":z===1?"south":"north";
}
export function recipe(src,p){
 if(!src||!/^minecraft:[a-z_]+$/.test(src.name))return;
 const n=src.name.slice(10),s=src.states||{},a={};
 const on=v=>[true,1,"true"].includes(v);
 if(n==="pumpkin_stem"||n==="melon_stem"||n.endsWith("_glazed_terracotta"))return;
 if(on(s.waterlogged)||on(s.powered)||on(s.open)||on(s.open_bit)||s.type==="double"||s.shape&&s.shape!=="straight")return;
 let id=alias[n]||n;
 if(n.endsWith("_stairs")||n.endsWith("_trapdoor")||n==="trapdoor"){
  const stair=n.endsWith("_stairs"),dirs=stair?stairs:trap,field=stair?"weirdo_direction":"direction";
  if(Object.keys(s).some(k=>!["shape","half","facing","upside_down_bit",field,"waterlogged","minecraft:cardinal_direction","open","powered","open_bit"].includes(k)))return;
  const f=s.facing??s["minecraft:cardinal_direction"]??dirs[s[field]];
  if(!dirs.includes(f)||(!["top","bottom"].includes(s.half)&&s.upside_down_bit==null))return;
  a[field]=dirs.indexOf(turn(f,p));a.upside_down_bit=s.half==="top"||on(s.upside_down_bit);
  if(!stair)a.open_bit=false;
 }else if(n.endsWith("_slab")&&!n.includes("double")){
  if(Object.keys(s).some(k=>!["type","minecraft:vertical_half","top_slot_bit","waterlogged"].includes(k)))return;
  const h=s.type??s["minecraft:vertical_half"]??(s.top_slot_bit==null?null:on(s.top_slot_bit)?"top":"bottom");
  if(!["top","bottom"].includes(h))return;a["minecraft:vertical_half"]=h;
 }else if(/_(log|wood|stem|hyphae)$/.test(n)&&!n.includes("mushroom")){
  const axis=s.axis??s.pillar_axis;if(!["x","y","z"].includes(axis))return;
  a.pillar_axis=axis==="y"||p.rotation%180===0?axis:axis==="x"?"z":"x";
 }else if(["carved_pumpkin","jack_o_lantern","lit_pumpkin"].includes(n)){
  const f=s.facing??s["minecraft:cardinal_direction"]??cardinal[s.direction];if(!stairs.includes(f))return;
  a["minecraft:cardinal_direction"]=turn(f,p);
 }else if(!plain.test(n)||Object.keys(s).length)return;
 return {id:"minecraft:"+id,states:a};
}
export function inside(zone,d,v){
 return zone.dimension===d&&["x","y","z"].every((k,i)=>v[k]>=zone.lo[i]&&v[k]<=zone.hi[i]);
}
export function inLayer(p,at,min){
 const n=at[p.axis]-min["xyz".indexOf(p.axis)];
 return p.mode==="full"||p.mode==="layer"&&n===p.current||p.mode==="range"&&n>=p.range[0]&&n<=p.range[1]||p.mode==="progressive"&&n<=p.current;
}
export function bucket(x,y,z){return Math.floor(x/4)+","+Math.floor(y/4)+","+Math.floor(z/4)}
