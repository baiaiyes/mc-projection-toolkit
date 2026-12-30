import {describe,models,detailPixel} from './special.mjs';
import {decodePng,encodePng} from './png.mjs';
const dirs=['north','east','south','west'];
export function turn(f,m='none',r=0){
 if(!dirs.includes(f))return f;
 if(m==='x')f=({east:'west',west:'east'})[f]||f;
 if(m==='z')f=({north:'south',south:'north'})[f]||f;
 return dirs[(dirs.indexOf(f)+r/90)%4];
}
const known=['down','up','north','south','west','east'];
export function traits(p){
 const s=p.source.states,n=p.source.name.split(':').pop(),h=p.shape;
 let f=s['minecraft:cardinal_direction']??s['minecraft:facing_direction']??s.facing??known[s.facing_direction]??h.facing;
 if(!f&&s.direction!=null&&/pumpkin|jack_o_lantern|repeater|beehive|lectern|loom/.test(n))f=['south','west','north','east'][s.direction];
 if(!known.includes(f))f=null;
 let tag='',axis=null,kind=null;
 if(/^(jack_o_lantern|lit_pumpkin|carved_pumpkin|pumpkin)$/.test(n))kind=n==='pumpkin'&&!f?'plain':n==='carved_pumpkin'||n==='pumpkin'?'carved':'lit';
 else if(f&&h.kind==='cube'&&/^(beehive|bee_nest|chiseled_bookshelf|loom|lectern|dropper|dispenser|observer|piston|sticky_piston|barrel|smoker|blast_furnace|furnace|lit_furnace|grindstone|anvil|bell|amethyst_cluster)$/.test(n))kind=n;
 else if(/^(unpowered_|powered_)?repeater$/.test(n)){
   kind='repeater';tag=(s.delay??(Number(s.repeater_delay??0)+1))+'档';
 }else if(n==='lever'){
   const a=s.lever_direction||'';
   if(known.includes(a))f=a;
   if(a.includes('east_west'))axis='x';else if(a.includes('north_south'))axis='z';
   tag=(a.startsWith('up_')?'地面':a.startsWith('down_')?'顶挂':'')+([1,true,'true'].includes(s.open_bit??s.powered)?'开':'关');
   if(axis&&a.startsWith('up_'))kind='lever';
 }else if(n.endsWith('rail')){
   axis=({0:'z',1:'x',north_south:'z',east_west:'x'})[s.rail_direction??s.shape]||null;
   if(axis)kind='rail';
 }else if(h.kind==='slab'||h.kind==='stairs'||h.kind==='trapdoor'){
   tag=h.half==='top'?'上半':'下半';
   if(h.kind==='trapdoor')tag+=h.open?' 开':' 关';
 }else if(n.endsWith('_slab')&&h.kind==='cube')tag='双层';
 else if(h.kind==='door')tag=(h.hinge==='right'?'右铰':'左铰')+(h.open?' 开':' 关');
 else if(n.endsWith('_bed'))tag=s.part==='head'?'床头':s.part==='foot'?'床尾':'';
 else if(n==='portal')axis=['x','z'].includes(s.portal_axis)?s.portal_axis:null;
 else if(n==='deepslate')axis=s.axis||s.pillar_axis;
 return describe(p,{kind,f,axis,tag});
}
export function details(t){
 const special=models(t);if(special)return special;
 if(!t.kind)return null;
 if(t.kind==='rail')return [[0,0,0,1,1/16,1]];
 if(t.kind==='lever')return [[.25,0,.25,.75,.19,.75],...(t.axis==='x'?[[.23,.19,.4,.77,.52,.6]]:[[.4,.19,.23,.6,.52,.77]])];
 if(t.kind==='repeater')return [[0,0,0,1,.125,1]];
 return [[0,0,0,1,1,1]];
}
export function orient(t,m,r){
 return {...t,f:turn(t.f,m,r),axis:r%180&&t.axis&&t.axis!=='y'?(t.axis==='x'?'z':'x'):t.axis};
}
const pumpkin=['................','................','................','..####....####..','...###....###...','....##....##....','.......##.......','......####......','................','.#..##....##..#.','.##############.','..###..##..###..','....########....','................','................','................'];
function pixel(k,x,y){if(k==="scaffoldSide")return y<2||x<2||x>13?0xe3b04c:-1;const own=detailPixel(k,x,y);if(own!==undefined)return own;
 const dark=0x261b19,bright=0xfff4b0;
 if(['lit','carved','plain','rind','cap'].includes(k)){
  if(k==='scaffoldSide')return y<2||x<2||x>13?0xe3b04c:-1;
  if(k==='cap'&&x>=6&&x<=9&&y>=6&&y<=9)return 0x536128;
  if(k==='lit'||k==='carved'){
   if(pumpkin[y][x]==='#')return k==='lit'?0xfffbd5:0x261407;
   if([[0,1],[0,-1],[1,0],[-1,0]].some(([i,j])=>pumpkin[y+j]?.[x+i]==='#'))return k==='lit'?0x6c2b04:0xffb23b;
  }
  return [0xae480a,0xec780b,0xff9e1e,0xe57209][(k==='cap'?Math.min(x,y,15-x,15-y):x)%4];
 }
 if(k.startsWith('rail')){const a=k==='railx'?y:x,b=k==='railx'?x:y;return [2,3,12,13].includes(a)?0xe9eced:b%5<2?0x965933:a===7||a===8?0xd83320:0x393332}
 if(k==='lever')return x%5===0?0x604424:0xd0a863;
 if(k.startsWith('rep_')){
  for(let i=0;i<dirs.indexOf(k.slice(4));i++)[x,y]=[y,15-x];
  if(y>=1&&y<=6&&Math.abs(x-7.5)<y)return 0x9e1015;
  if(y>8&&y<14&&(Math.abs(x-4)<2||Math.abs(x-11)<2))return 0xff3726;
  return x===0||y===0||x===15||y===15?0x575353:0xe5dfcf;
 }
 if(k==='beehive'||k==='bee_nest')return y>=8&&y<=10&&x>3&&x<12?dark:y%5===0?0x8e5823:0xefbd62;
 if(k==='chiseled_bookshelf')return y%7<2||x%5===0?0xb77c45:0x49291b;
 if(k==='loom')return y<3||y>12?0x6b4021:x%3===0?bright:0x98614a;
 if(k==='lectern')return y<9&&x>1&&x<14?(x===7?dark:bright):0x96612f;
 if(['dropper','dispenser','furnace','lit_furnace','smoker','blast_furnace','observer'].includes(k))return (x-7.5)**2+(y-7.5)**2<18?0x17181c:y===3&&x>2&&x<13?0x424144:0x999b9f;
 return (x===2||x===13||y===2||y===13)?bright:(x>4&&x<11&&y>4&&y<11)?dark:null;
}
function keys(t){
 if(!t.kind)return [];if(t.kind==='scaffold')return ['scaffoldSide'];
 if(['lit','plain','carved'].includes(t.kind))return ['rind','cap',t.kind];
 if(t.kind==='repeater')return dirs.map(d=>'rep_'+d);
 if(t.kind==='rail')return ['railx','railz'];
 return [t.kind];
}
export function extend(base,s){
 const map=new Map();
 for(const p of s.palette)for(const k of keys(traits(p)))map.set(p.tileIndex+'/'+k,[p.tileIndex,k]);
 if(!map.size)return base;
 const {width,height:h,tiles}=base,height=h+Math.ceil(map.size/(width/16))*16;
 if(height>4096)throw Error('方向贴图超出图集容量');
 const buf=Buffer.alloc(width*height*4);decodePng(base.png).rgba.copy(buf);let n=0;
 for(const [i,k] of map.values()){
  const tile=tiles[i],u=n*16%width,v=h+Math.floor(n++*16/width)*16;
  (tile.faces??={})[k]=[u,v];
  for(let y=0;y<16;y++)for(let x=0;x<16;x++){
   const off=((v+y)*width+u+x)*4,col=s.materialRevision>=27&&k.startsWith('track')?railPixel(k,tile.key,x,y):pixel(k,x,y);
   if(col===-1)continue;
   if(col==null){const src=((tile.y+y)*width+tile.x+x)*4;buf.copy(buf,off,src,src+4)}
   else buf.writeUInt32BE(col*256+255,off);
  }
 }
 return {width,height,tiles,png:encodePng(width,height,buf)};
}
export function faces(tile,t){
 const face=k=>({uv:tile.faces[k]||[tile.x,tile.y],uv_size:[16,16]});
 const fruit=['lit','carved','plain'].includes(t.kind);
 const side=fruit?'rind':t.kind==='lever'?'lever':null;
 const uv=Object.fromEntries(known.map(d=>[d,face(side)]));
 if(fruit)uv.up=face('cap');
 if(t.kind==='scaffold')for(const d of dirs)uv[d]=face('scaffoldSide');
 if(t.kind.startsWith('track')){uv.up=uv.down=face(t.kind);return uv}
 if(t.kind==='lever')return uv;
 // Entity-local Z is inverted by localizeGeometryCube. X and Y are unchanged.
 const front=({north:'south',south:'north'})[t.f]||t.f;
 if(t.kind==='repeater')uv.up=face('rep_'+t.f);
 else if(t.kind==='rail')uv.up=face('rail'+t.axis);
 else if(front&&t.kind!=='plain')uv[front]=face(t.kind);
 return uv;
}

function railPixel(k,name,x,y){
 const dir=Number(k.slice(5)),ew=dir>=1&&dir<=3;
 let a=ew?y:x,b=ew?x:y;
 if(dir>=6){const dx=dir===6||dir===9?15-x:x,dy=dir===6||dir===7?15-y:y;a=Math.round(Math.hypot(dx,dy));b=dx+dy}
 const gold=/golden|powered/.test(name);
 if(a===3||a===11)return gold?0xc88b23:0x8d9091;
 if(a===4||a===12)return gold?0xffde61:0xe0e5e8;
 if(a>=6&&a<=9&&name.includes('detector')&&b>=4&&b<12)return 0xb6a392;
 if(a>=6&&a<=9&&(name.includes('activator')||gold))return b%4===0?0xd65439:0x9d2416;
 return b%5<2&&a>=1&&a<=14?b%5===0?0x986235:0x6c4023:-1;
}
