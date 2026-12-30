const compass=['north','east','south','west'],six=['down','up',...compass];
const byNumber=['down','up','north','south','west','east'];
const edges=['north_south','east_west','ascending_east','ascending_west','ascending_north','ascending_south','south_east','south_west','north_west','north_east'];
const on=v=>v===true||v===1||v==='true';
export function describe(p,base){
 const n=p.source.name.split(':').pop(),s=p.source.states,h=p.shape;
 let {kind,f,axis,tag}=base;
 const enabled=on(s.open_bit??s.open),mount=s.attachment??s.face;
 const raw=s['minecraft:cardinal_direction']??s['minecraft:facing_direction']??s['minecraft:block_face']??s.facing??byNumber[s.facing_direction];
 if(raw&&six.includes(raw))f=raw;
 else if(s.direction!=null&&h.kind!=='trapdoor')f=['south','west','north','east'][s.direction]||f;
 let extra='',num=null;
 if(s.orientation){[f,extra]=s.orientation.split('_');kind='mark'}
 if(s.rotation!=null){num=Number(s.rotation);tag='旋转'+(num*90)+'°'}
 if(s.pillar_axis&&!/_log$|_wood$|^log2?$/.test(n))axis=s.pillar_axis;
 if(n==='pumpkin'){kind='plain'}
 if(n==='carved_pumpkin')kind='carved';
 if(n==='bee_nest'||n==='chiseled_bookshelf'||n==='bell'||n==='grindstone')kind=n;
 if(/^(lit_)?(smoker|blast_furnace)$/.test(n))kind='furnace';
 if(/^(trapped_|ender_|.*copper_)?chest$/.test(n))kind='latch';
 if(/(^|_)chain$/.test(n)){axis=s.pillar_axis||s.axis||'y';kind=null}
 if(n==='bed'||n.endsWith('_bed')){kind='bed';tag=s.part==='head'||on(s.head_piece_bit)?'床头':'床尾'}
 if(n==='end_rod'||n.endsWith('lightning_rod'))kind='rod';
 if(n==='ladder')kind='ladder';
 if(n==='hopper')kind='hopper';
 if(n==='lever'){tag=(s.lever_direction?.startsWith('down_')?'顶挂':s.lever_direction?.startsWith('up_')?'地面':'')+(on(s.open_bit??s.powered)?'开':'关');kind='lever'}
 if(n.endsWith('_button')){kind='button';if(s.face==='floor')f='up';if(s.face==='ceiling')f='down'}
 if(n.includes('torch')&& !n.includes('torchflower')){
  const a=s.torch_facing_direction;
  if(a)f=a==='top'?'up':a==='unknown'?null:a;
  kind='torch';if(a==='unknown')tag='方向未知';
 }
 if(/(^|_)fence_gate$/.test(n)){kind='gate';tag=enabled?'开':'关'}
 if(h.kind==='door')tag=(h.half==='top'?'上':'下')+' '+tag;
 if(n.endsWith('rail')){
  num=Number(s.rail_direction??edges.indexOf(s.shape));if(num<0||num>9||!Number.isInteger(num))num=0;
  kind='track'+num;axis=num<2?(num?'x':'z'):null;
  if(num>1&&num<6){f=edges[num].split('_')[1];tag='上坡'}
  if(num>=6){[f,extra]=edges[num].split('_');tag='弯道'}
 }
 if(n.includes('sign')||n.endsWith('banner')){
  kind='board';
  if(s.ground_sign_direction!=null||s.rotation!=null){
    num=Number(s.ground_sign_direction??s.rotation);tag='刻度'+num;f=['south','west','north','east'][Math.round(num/4)%4];
    if(s.facing_direction!=null)extra=byNumber[s.facing_direction];
  }
 }
 if(n==='portal'&&s.portal_axis==='unknown')tag='轴向未知';
 if(s.coral_direction!=null){f=compass[s.coral_direction];kind='mark'}
 if(s.coral_fan_direction!=null){axis=s.coral_fan_direction?'x':'z'}
 if(n==='grindstone'||n==='bell')tag=({standing:'落地',hanging:'吊挂',side:'壁挂',multiple:'双侧',floor:'落地',ceiling:'吊挂',wall:'壁挂'})[mount]||'';
 if(n==='scaffolding')kind='scaffold';
 if(n.endsWith('comparator'))kind='repeater';
 if(s['minecraft:block_face']&&h.kind==='cube'&&!kind)kind='mark';
 if(f&&!kind&&h.kind==='cube'&&!/pumpkin|melon_stem|big_dripleaf/.test(n))kind='mark';
 if(n==='pumpkin')tag='未雕刻';
 if(n==='barrel')tag=enabled?'开':'关';
 if(n==='scaffolding')tag=on(s.bottom)?'底层':'支架';
 if(s.upper_block_bit!=null&&h.kind!=='door')tag+=(on(s.upper_block_bit)?' 上部':' 下部');
 if(s.wall_post_bit!=null)tag+=on(s.wall_post_bit)?' 带柱':' 无柱';
 if(s.lit!=null)tag+=on(s.lit)?' 点亮':' 熄灭';
 if(s.books_stored!=null)tag+=' 书槽'+s.books_stored;
 if(s.attached_bit!=null)tag+=on(s.attached_bit)?' 已连接':' 未连接';
 if(s.hanging!=null)tag+=on(s.hanging)?' 吊挂':' 落地';
 if(s.vine_direction_bits!=null)tag+=' 附着位'+s.vine_direction_bits;
 if(s.multi_face_direction_bits!=null)tag+=' 附着位'+s.multi_face_direction_bits;
 if(s.huge_mushroom_bits!=null)tag+=' 菌面'+s.huge_mushroom_bits;
 if(s.tip!=null)tag+=on(s.tip)?' 尖端':' 根部';
 if(s.dripstone_thickness!=null)tag+=' '+s.dripstone_thickness;
 if(s.big_dripleaf_head!=null)tag+=on(s.big_dripleaf_head)?' 叶':' 茎';
 if(s.big_dripleaf_tilt!=null)tag+=' '+s.big_dripleaf_tilt;
 tag=tag.trim();
 if(n==='redstone_wire'||n==='trip_wire'||n==='tripwire')kind='wire';
 if(n==='snow_layer'){num=Math.min(8,1+Number(s.height||0));tag=num+'层';kind='snow'}
 
 return {kind,f,axis,tag,extra,num,enabled,n,mount,states:s,shape:h.kind};
}
const cube=(...b)=>b.map(x=>x/16);
function rotate(b,f){
 let [x,y,z,X,Y,Z]=b;
 for(let j=0;j<compass.indexOf(f);j++)[x,z,X,Z]=[16-Z,x,16-z,X];
 return cube(x,y,z,X,Y,Z);
}
function along(b,f){
 const [x,y,z,X,Y,Z]=b;
 if(f==='up')return cube(x,16-Z,y,X,16-z,Y);
 if(f==='down')return cube(x,z,16-Y,X,Z,16-y);
 return rotate(b,f);
}
export function models(t){
 const {kind:k,f,n,axis,enabled,states:s,shape}=t;
 const rot=(...boxes)=>boxes.map(v=>rotate(v,f)),dir=(...boxes)=>boxes.map(v=>along(v,f));
 if(k==='latch')return rot([1,0,1,15,14,15],[7,6,0,9,10,1]);
 if(k==='bed')return rot([0,3,0,16,9,16],[1,0,1,3,3,3],[13,0,13,15,3,15],...(t.tag==='床头'?[[1,9,1,15,10,6]]:[]));
 if(k==='button')return dir([5,6,14,11,10,16]);
 if(k==='ladder')return dir([1,0,14,3,16,16],[13,0,14,15,16,16],...[1,5,9,13].map(y=>[3,y,14,13,y+2,16]));
 if(k==='rod')return dir([7,7,0,9,9,14],[6,6,14,10,10,16]);
 if(k==='torch')return compass.includes(f)?rot([7,4,11,9,14,14],[7,4,14,9,7,16]):[cube(7,0,7,9,10,9)];
 if(k==='hopper')return [cube(0,10,0,16,16,16),cube(3,5,3,13,10,13),...(compass.includes(f)?rot([6,5,0,10,9,3]):[cube(6,0,6,10,5,10)])];
 if(k==='board'){
  if(n.includes('wall')||n.includes('frame'))return dir([0,4,14,16,13,16]);
  const hang=n.includes('hanging');
  return rot([0,hang?1:7,7,16,hang?11:16,9],...(hang?[[2,11,7,4,16,9],[12,11,7,14,16,9]]:[[7,0,7,9,7,9]]));
 }
 if(k==='lever'){
  const face=axis?(s.lever_direction?.startsWith('down')?'down':'up'):f||'up';
  const stick=axis==='x'?[3,7,6,13,9,13]:[7,3,6,9,13,13];
  if(!axis)stick[1]=enabled?2:7;
  return [along([4,4,13,12,12,16],face),along(stick,face)];
 }
 if(k==='gate')return rot([0,5,7,2,16,9],[14,5,7,16,16,9],...(enabled?[[0,6,0,2,15,7],[14,6,0,16,15,7]]:[[2,6,7,14,9,9],[2,12,7,14,15,9]]));
 if(k==='scaffold')return [cube(0,0,0,16,16,16)];
 if(k?.startsWith('track'))return t.num>=2&&t.num<6?rot(...[0,1,2,3].map(i=>[0,12-i*4,4*i,16,13-i*4,4*i+4])):[cube(0,0,0,16,1,16)];
 if(/(^|_)chain$/.test(n))return [axis==='x'?cube(0,6,6,16,10,10):axis==='z'?cube(6,6,0,10,10,16):cube(6,0,6,10,16,10)];
 if(k==='snow')return [cube(0,0,0,16,t.num*2,16)];
 if(k==='wire'){
  const pieces=[cube(6,0,6,10,1,10)];
  compass.forEach(d=>{const a=s['redstone_'+d]??s['minecraft:connection_'+d]??s[d];if(a!=null&&!['none','false',false,0].includes(a))pieces.push(rotate([6,0,0,10,1,6],d));if(a==='up')pieces.push(rotate([6,1,0,10,16,1],d))});return pieces;
 }
 if(shape==='wall'||shape==='fence'||shape==='pane'||n.endsWith('_bars')||n==='border_block'){
  const panel=shape==='pane'||n.endsWith('_bars'),wall=shape==='wall'||n==='border_block',w=panel?1:wall?4:2,a=8-w,b=8+w;
  const arms=[],links=compass.map(d=>s['minecraft:connection_'+d]??s['wall_connection_type_'+d]??s[d]);
  if(links.every(v=>v==null))return null;
  const active=links.map(v=>on(v)||v==='short'||v==='tall');
  if(!wall&&active[0]===active[2]&&active[1]===active[3]&&active.some(Boolean)&&panel)return [...(active[0]?[cube(a,0,0,b,16,16)]:[]),...(active[1]?[cube(0,0,a,16,16,b)]:[])];
  if(!wall||on(s.wall_post_bit??s.up)||!active.some(Boolean))arms.push(cube(a,0,a,b,16,b));
  for(let i=0;i<4;i++)if(active[i]){
   const z=wall&&!on(s.wall_post_bit??s.up)?8:a;
   if(panel||wall)arms.push(rotate([a,0,0,b,links[i]==='short'?13:16,z],compass[i]));
   else for(const y of [6,12])arms.push(rotate([7,y,0,9,y+3,z],compass[i]));
  }
  return arms;
 }
 return null;
}
export function detailPixel(k,x,y){
 if(k.startsWith('track')){
  const i=Number(k.slice(5)),curve=i>=6;
  const ew=i===1||i===2||i===3;let a=ew?y:x,b=ew?x:y;
  if(curve){const dx=(i===6||i===9)?15-x:x,dy=(i===6||i===7)?15-y:y;a=Math.round(Math.hypot(dx,dy));b=dx+dy;}
  return a===3||a===4||a===11||a===12?0xe2edf1:b%5<2?0x92562f:0x34343a;
 }
 if(k==='latch')return x>=6&&x<10&&y>=6&&y<=10?0xffdc73:y===5?0x472e16:null;
 if(k==='ladder')return y%4===0||x===2||x===13?0x714324:0xc08c4e;
 if(k==='wire')return 0xb52019;if(k==='snow')return 0xe3f1ff;if(k==='plain')return null;
 if(k==='bed'||k==='button'||k==='scaffold'||k==='torch'||k==='rod'||k==='gate')return null;
 if(k==='board')return y%3===0&&x>2&&x<13?0x422713:null;
 if(k==='mark')return y>2&&y<10&&Math.abs(x-7.5)<(y-1)*.6?0xffef9f:y>10&&y<13&&x>4&&x<11?0x292625:null;
}
