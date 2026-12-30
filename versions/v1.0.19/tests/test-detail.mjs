import fs from 'node:fs';import assert from 'node:assert/strict';
import * as pure from './lm/scripts/pure.js';
import {mapBlock} from './tool/src/mapping.mjs';import {boxesForShape} from './tool/src/shapes.mjs';
import {faceUV,trapdoorRects,doorBoxes,refreshMaterials} from './tool/src/detail.mjs';
import {CONFIG} from './lm/scripts/config.js';
import {CATALOG} from './lm/scripts/generated_catalog.js';
const train=JSON.parse(fs.readFileSync('tool/base/catalog.json')).structures.star_rail_express;
refreshMaterials(train,'tool/textures');const cuts=trapdoorRects(train);
assert.equal(cuts.size,4);
const t=train.palette.find(p=>p.source.name==='minecraft:oak_trapdoor'&&!p.shape.open);
assert.notEqual(t.tile.key,'oak_planks');
const slab=mapBlock('mcstructure','minecraft:oak_slab',{top_slot_bit:1});assert.equal(slab.shape.half,'top');
assert.equal(mapBlock('mcstructure','minecraft:trapdoor',{open_bit:1}).shape.kind,'trapdoor');
assert.equal(mapBlock('java','minecraft:oak_slab',{type:'double'}).shape.kind,'cube');
const up=faceUV({x:16,y:0},[0,.5,0,1,1,1]);
assert.deepEqual(up.north,{uv:[16,0],uv_size:[16,8]});assert.deepEqual(up.up.uv_size,[16,16]);
assert.deepEqual(faceUV({x:0,y:0},[0,0,0,1,.5,1]).north.uv,[0,8]);
const code=fs.readFileSync('lm/scripts/main.js','utf8'),src=code.slice(code.indexOf('function localRayForActor'),code.indexOf('function reconcileProjection'));
const state={projections:{}},catalog={structures:{}},imports={...pure,state,CATALOG:catalog,CONFIG};
const pick=new Function(...Object.keys(imports),src+';return pickProjectedBlock')(...Object.values(imports));
const p={id:'p1',structure:'test',x:0,y:0,z:0,anchor:[0,0,0],mirror:'none',rotation:0,style:CONFIG.defaults,mode:'full',axis:'y',current:0,range:[0,0],distance:64,dimension:'minecraft:overworld',maxBlocks:32768,border:false};state.projections.p1=p;
const player={isValid:true,dimension:{id:p.dimension},getHeadLocation(){return this.location},getViewDirection(){return this.dir}};
function setup(name,boxes){
 const cubes=boxes.map(([x,y,z,X,Y,Z])=>[x*16-8,y*16,8-Z*16,(X-x)*16,(Y-y)*16,(Z-z)*16,0]);
 catalog.structures.test={name,geometryBase:0,textureBase:0,geometryProfile:'minimal',size:[1,1,1],orientations:{none_0:{bounds:{min:[0,0,0],max:[0,0,0],size:[1,1,1]},axes:{y:{layers:[[{geo:0,blocks:1}]]}}}},actorOffsets:[[0,0,0]],pickGeos:[cubes],pickBounds:[[-8,0,-8,8,16,8]],pickCells:[[0,0,0,0]],paletteNames:[name],paletteTileIndexes:[0],tileDominantNames:[name]};
}
function aim(x,y,z,dx,dy,dz){player.location={x,y,z};player.dir={x:dx,y:dy,z:dz};return pick(player,32);}
setup('slab',[[0,0,0,1,.5,1]]);
assert.equal(aim(.5,.7,-1,0,0,1),null);
assert.equal(aim(.5,.49,-1,0,0,1).sourceId,'slab');
assert.equal(aim(1.01,.25,-1,0,0,1),null);
assert.equal(aim(.5,.25,2,0,0,-1).sourceId,'slab');
player.getBlockFromViewDirection=()=>({block:{location:{x:0,y:0,z:-1}},faceLocation:{x:.5,y:.25,z:0}});
assert.equal(aim(.5,.25,-2,0,0,1),null);delete player.getBlockFromViewDirection;
for(const rot of [0,90,180,270]){p.rotation=rot;assert.equal(aim(.5,2,.5,0,-1,0).sourceId,'slab');}
p.rotation=0;
const shape={kind:'trapdoor',open:false,half:'bottom',facing:'south'};
setup('oak_trapdoor',doorBoxes(shape,boxesForShape(shape)[0],cuts.get(t.tileIndex)));
assert.equal(aim(.25,2,.25,0,-1,0),null);assert.equal(aim(.05,2,.25,0,-1,0).sourceId,'oak_trapdoor');
for(const facing of ['north','south','west','east']){
 const sh={...shape,open:true,facing};const boxes=doorBoxes(sh,boxesForShape(sh)[0],cuts.get(t.tileIndex));setup('open_'+facing,boxes);
 assert.equal(['north','south'].includes(facing)?aim(.25,.25,-1,0,0,1):aim(-1,.25,.25,1,0,0),null);
 assert.equal((['north','south'].includes(facing)?aim(.05,.25,-1,0,0,1):aim(-1,.25,.05,1,0,0)).sourceId,'open_'+facing);
}
setup('stairs',boxesForShape({kind:'stairs',facing:'north',half:'bottom'}));assert.equal(aim(-1,.75,.8,1,0,0),null);assert.equal(aim(-1,.75,.2,1,0,0).sourceId,'stairs');
const s=CATALOG.structures.star_rail_express;
assert(s.pickGeos.length===2100);
console.log('PASS atlas masks, half UVs, partial shapes, air gaps, four rotations, reverse faces and occlusion',cuts.get(t.tileIndex).length);
