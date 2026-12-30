const assert=require('node:assert/strict'),fs=require('fs');
const {CATALOG}=require('./lm/scripts/generated_catalog.js'), {placementGeometry}=require('./lm/scripts/pure.js');
const s=CATALOG.structures.star_rail_express,src=fs.readFileSync('lm/scripts/main.js','utf8');
const {parkingY,actorDestination}=new Function(src.slice(src.indexOf('function parkingY('),src.indexOf('function localRayForActor('))+';return {parkingY,actorDestination}')();
const models=require('./rp/models/entity/lm_star_rail_express.geometry.json')['minecraft:geometry'];
const prop=require('./lm/entities/lm_ghost.json')['minecraft:entity'].description.properties['lm:lift'];
const client=require('./rp/entity/lm_ghost.entity.json')['minecraft:client_entity'].description;
const anim=require('./rp/animations/lm_align.animation.json').animations[client.animations[client.scripts.animate[0]]];
assert.equal(anim.bones.root.position[1],"query.property('lm:lift') * 16.0");
assert.equal(prop.client_sync,true);assert.equal(CATALOG.revision,18);assert.equal(models.length,s.actorOffsets.length);
let count=0;
for(const [min,max] of [[-64,320],[0,128],[0,256]])for(const y of [min,min+9,min+10,64,max-31])for(const rotation of [0,90,180,270]){
 const placement=placementGeometry({x:-72,y,z:10,rotation,anchor:[0,0,0],mirror:'none'},s);
 const parked=parkingY(placement,{heightRange:{min,max}});
 assert(parked>=min&&parked<max);
 assert(parked<=placement.min[1]-10||parked>=placement.max[1]+10);
 for(const [i,offset] of s.actorOffsets.entries()){
  const lift=placement.entityLocation.y+offset[1]-parked;
  assert(Number.isInteger(lift)&&lift>=prop.range[0]&&lift<=prop.range[1]);
  const a=actorDestination({placement},{offset,lift});
  assert.equal(a.y,parked);assert.equal(a.y+lift,y+offset[1]);
  assert.equal(a.x,-71.5+offset[0]);assert.equal(a.z,10.5+offset[2]);
  const g=models[i];assert.equal(g.bones[0].name,'root');assert.equal(g.bones[1].parent,'root');
  assert(Math.abs(lift)<=40);count++;
 }
}
console.log('PASS',count,'actor placement and render offset checks');
