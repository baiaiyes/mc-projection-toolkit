// Offline evaluation of the small string-comparison subset used in this HUD.
// This checks the packaged definitions. It does not emulate the Bedrock client.
const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
process.chdir(__dirname);
const h=require('./rp/ui/hud_screen.json'), r=h.lm_title_router;
const nodes=panel=>Object.assign({},...panel.controls);
const route=nodes(r), ordinary=route.ordinary_area, native=nodes(ordinary)['ordinary@hud.hud_title_text'];
const frame=nodes(h.hud_title_text), t=nodes(frame.title_frame), s=nodes(frame.subtitle_frame);
const factory=nodes(h.root_panel).hud_title_text_area.factory;
assert.equal(factory.control_ids.hud_title_text,'hud_title_text@hud.lm_title_router');
assert.equal(JSON.stringify(h).split('"name":"hud_title_text_factory"').length-1,1);
assert.equal(h.anim_title_text_alpha_out.destroy_at_end,'hud_title_text');
assert.equal(h.hud_actionbar_text.type,'image');
assert.deepEqual(h.hud_actionbar_text.offset,[0,'50%-68px']);
assert.equal(h.hud_actionbar_text.controls[0].actionbar_message.text,'$actionbar_text');
assert.equal(t.title.font_size,'extra_large');
assert.equal(s.subtitle.bindings[0].binding_name,'#hud_subtitle_text_string');
assert.equal(route.lm_top.anchor_from,'top_middle');
assert.equal(route.lm_side.anchor_from,'right_middle');
assert(route.lm_side.offset[0]<=-24);
function visible(box,value){
 const condition=box.bindings.find(b=>b.target_property_name==='#visible').source_property_name;
 const token=condition.match(/'(LM:[RT]\|)'/)[1];
 const name=condition.includes('#hud_title_text_string')?'#hud_title_text_string':'#text';
 const positive='(('+name+" - '"+token+"') = "+name+')';
 assert([positive,'(not '+positive+')'].includes(condition),condition);
 const unchanged=value.replace(token,'')===value;
 return condition===positive?unchanged:!unchanged;
}
for(const [kind,text] of [['R','§b投影 §7· §f橡木台阶'],['T','§b投影 §7· §f橡木台阶'],['R','§6移动 §f124 87 110'],['T','§6移动 §f124 87 110'],['','§e欢迎来到服务器'],['','服务器即将重启'],['','LM: 通知'],['','']]){
 const prefix=kind?'LM:'+kind+'|':'', value=prefix+text;
 const normal=visible(ordinary,value)&&visible(native,value);
 assert.equal(normal,!kind);
 for(const [f,c] of [[frame.title_frame,t],[frame.subtitle_frame,s]]){
  for(const view of Object.values(c)){
   // Ignore the outer router to simulate native factory fallback.
   assert.equal(visible(f,value)&&visible(view,value),!kind);
  }
 }
 for(const [key,side] of [['lm_top','T'],['lm_side','R']]){
  const small=route[key];assert.equal(visible(small,value),kind===side);
  if(kind===side){
   const exp=nodes(small).lm_caption.bindings.find(b=>b.target_property_name==='#text').source_property_name;
   assert.equal(exp,"(#hud_title_text_string - '"+prefix+"')");
   assert.equal(value.replace(prefix,''),text);
  }
 }
}
const bp=require('./lm/manifest.json'),rp=require('./rp/manifest.json');
assert.equal(bp.dependencies[0].uuid,rp.header.uuid);
assert.deepEqual(bp.header.version,[1,0,15]);
for(const p of [bp.header,rp.header,...bp.modules,...rp.modules,bp.dependencies[0]])assert.deepEqual(p.version,[1,0,15]);
assert(!fs.readFileSync('lm/scripts/hud.js','utf8').includes('.setActionBar('));
console.log('PASS: native and routed title labels, backgrounds, subtitle, ordinary messages, top/right projection, moving, TPS placement, versions.');
