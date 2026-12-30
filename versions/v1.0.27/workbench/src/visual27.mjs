export const isCart=id=>/^minecraft:(?:(?:chest|hopper|tnt|furnace|command_block|spawner)_)?minecart$/.test(id);
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
export function entity(type,pos,yaw,origin,size){
 const e={type,pos};
 if(!isCart(type)||!valid(pos))return e;
 const fits=v=>v.every((n,i)=>n>=0&&n<size[i]);
 const sub=valid(origin)?pos.map((n,i)=>n-origin[i]):null;
 if(sub&&fits(sub))e.pos=sub;
 if(Number.isFinite(yaw))e.yaw=yaw;
 return e;
}
export function carts(s){
 const a=[],rails=new Map();
 if(!s.entities?.some(e=>isCart(e.type)))return a;
 for(const [x,y,z,i] of s.cells){
  const p=s.palette[i].source;
  if(p.name.endsWith('rail'))rails.set([x,y,z].join(),p.states.rail_direction??p.states.shape);
 }
 const seen=new Set();
 for(const e of s.entities){
  if(!isCart(e.type)||!valid(e.pos)||!e.pos.every((v,i)=>v>=0&&v<s.size[i]))continue;
  const cell=e.pos.map(Math.floor),key=cell.join();if(seen.has(key)||a.length>=128)continue;
  seen.add(key);
  const rail=rails.get(key)??rails.get([cell[0],cell[1]-1,cell[2]].join());
  const ew=[1,2,3,"east_west","ascending_east","ascending_west"].includes(rail)?true:[0,4,5,"north_south","ascending_north","ascending_south"].includes(rail)?false:Math.abs(Math.round((e.yaw||0)/90))%2===1;
  const [x,y,z]=e.pos.map((v,i)=>v-cell[i]);
  const boxes=[];
  const box=(l,b,w,L,B,W,k)=>boxes.push({k,b:[x+(ew?l:w)/16,y+b/16,z+(ew?w:l)/16,x+(ew?L:W)/16,y+B/16,z+(ew?W:L)/16]});
  box(-7,1,-5,7,3,5,'base');
  for(const t of [-1,1]){
   box(-7,2,t<0?-6:5,7,8,t<0?-5:6,'steel');
   box(t<0?-8:7,2,-6,t<0?-7:8,8,6,'steel');
   for(const u of [-5,4])box(u-1,0,t<0?-5:4,u+2,2,t<0?-4:5,'base');
  }
  if(e.type.includes('chest')){box(-5,3,-4,5,11,4,'chest');box(-1,7,-4.4,1,10,-4,'steel')}
  if(e.type.includes('hopper')){box(-5,8,-5,5,11,5,'base');box(-3,3,-3,3,8,3,'steel')}
  if(e.type.includes('tnt'))box(-5,3,-5,5,13,5,'red');
  if(e.type.includes('furnace'))box(-5,3,-5,5,12,5,'base');
  a.push({cell,boxes});
 }
 return a;
}
export function cartTiles(s){
 const used=new Set(carts(s).flatMap(c=>c.boxes.map(v=>v.k)));
 return [...used].map(k=>({key:'lm_cart_'+k,color:'#888888',candidates:[]}));
}
export function tilePixel(k,x,y){
 if(k==='portal'||k==='nether_portal'){
  const a=x*Math.PI/8,b=y*Math.PI/8;
  const w=Math.sin(a*2+1.7*Math.sin(b)+Math.cos(a+b))+Math.cos(b*2-1.3*Math.cos(a))+Math.sin(3*a-2*b)*.36;
  const r=Math.max(0,Math.min(1,.52+w*.205)),v=Math.round(r*7)/7;
  return [57+Math.round(150*v),9+Math.round(59*v*v),105+Math.round(144*v),238];
 }
 if(k==='end_portal'||k==='end_gateway'){
  const n=(x*71+y*101+x*y*37)%89;
  return n<4?[100,218,205,255]:[6+n%6,13+n%11,28+n%18,254];
 }
 if(k.startsWith('lm_cart_')){
  const n=(x*9+y*37+x*y*13)%13;
  if(k==='lm_cart_chest')return x===0||x===15||y===5?[64,35,13,255]:[163+n,94+n,32+n,255];
  if(k==='lm_cart_red')return y>=6&&y<=9?[236,216,188,255]:[165+n*4,40,26,255];
  const shade=k==='lm_cart_base'?49+n:y<2?222:y===2||y>=14?71:((x===2||x===13)&&(y===5||y===12))?68:118+n+Math.floor((15-y)/3)*9;
  return [shade,shade+3,shade+8,255];
 }
}
export function portalPlanes(s){
 const set=new Map(),frame=new Set();
 for(const [x,y,z,i] of s.cells){
  const p=s.palette[i].source;
  if(p.name==='minecraft:portal'||p.name==='minecraft:nether_portal')set.set([x,y,z].join(),p.states.portal_axis??p.states.axis);
  else if(p.name==='minecraft:obsidian')frame.add([x,y,z].join());
 }
 const map=new Map();
 for(const [key,axis] of set){
  if(axis==='x'||axis==='z'){map.set(key,axis);continue}
  const [x,y,z]=key.split(',').map(Number);
  const score=(a,b)=>[-1,1].reduce((v,n)=>{const k=[x+a*n,y,z+b*n].join();return v+(set.has(k)?3:frame.has(k)?1:0)},0);
  const a=score(1,0),b=score(0,1);map.set(key,a===b?'unknown':a>b?'x':'z');
 }
 return map;
}
