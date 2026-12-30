import fs from 'node:fs';import assert from 'node:assert/strict';import path from 'node:path';
import {encodePng,decodePng} from './tool/src/png.mjs';
import {makeBaseAtlas} from './tool/src/atlas.mjs';import {resourceRoot} from './tool/src/resources.mjs';
import {buildCanonicalGeometry} from './tool/src/geometry.mjs';import {repeatAtlas} from './tool/src/repeat.mjs';
import {geometryObject} from './tool/src/pack.mjs';import {woodAtlas} from './tool/src/wood.mjs';import {extend,traits} from './tool/src/directions.mjs';
const root=path.resolve('测试材质/resource_pack');
fs.mkdirSync(root+'/textures/blocks/qa',{recursive:true});
for(const [i,k] of ['c','t','f'].entries())fs.writeFileSync(root+'/textures/blocks/qa/'+k+'.png',encodePng(16,16,Buffer.alloc(1024,100+i)));
fs.writeFileSync(root+'/textures/terrain_texture.json','// hello\n'+JSON.stringify({texture_data:{side_test:{textures:'textures/blocks/qa/c'},top_test:{textures:'textures/blocks/qa/t'},front_test:{textures:'textures/blocks/qa/f'}}}));
fs.writeFileSync(root+'/blocks.json',JSON.stringify({furnace:{textures:{side:'side_test',up:'top_test',front:'front_test'}}}));
const a=makeBaseAtlas({tiles:[{key:'furnace',candidates:['furnace'],color:'#111111'}]},resourceRoot(path.dirname(root)));
assert.equal(a.positions[0].source,'外部材质');assert.equal(Object.keys(a.positions[0].layers).length,2);
const raw=decodePng(a.png);for(const [f,v] of [['up',101],['front',102]]){const [x,y]=a.positions[0].layers[f];assert.equal(raw.rgba[(y*raw.width+x)*4],v)}
console.log('PASS external root, nested paths, front/up, comments');
const d='final/'+fs.readdirSync('final')[0],j=JSON.parse(fs.readFileSync(d+'/catalog.json'));
for(const s of Object.values(j.structures)){
 const g=buildCanonicalGeometry(s,{axes:s.geometryAxes,mirrors:['none'],maxLayerCells:1024,tileWidth:s.sectioned?32:16}).geometries;
 const a=repeatAtlas(extend(woodAtlas(s),s),g),img=decodePng(a.png);
 const id=new Map(s.cells.map(([x,y,z,i])=>[[x,y,z].join(','),s.palette[i].tileIndex]));
 let merged=0,covered=0;
 for(const x of g)for(const c of x.cubes)if(c.repeat){
   merged++;const [x0,y0,z0]=c.origin.map((q,i)=>(q+(i===1?0:8))/16);
   for(let dx=0;dx<c.size[0]/16;dx++)for(let dy=0;dy<c.size[1]/16;dy++)for(let dz=0;dz<c.size[2]/16;dz++){
    assert.equal(id.get([x0+dx,y0+dy,z0+dz].join(',')),c.tileIndex);covered++;
   }
 }
 for(const t of a.tiles.filter(t=>t.repeat))for(let j=0;j<64;j++)for(let i=0;i<64;i++)assert.equal(img.rgba.readUInt32LE(((t.repeat[1]+j)*a.width+t.repeat[0]+i)*4),img.rgba.readUInt32LE(((t.y+j%16)*a.width+t.x+i%16)*4));
 console.log('PASS repeat geometry and pixels',s.name,merged,covered)
}
