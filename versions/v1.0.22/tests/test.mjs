import fs from 'node:fs';import assert from 'node:assert/strict';import {extend,traits,turn} from './tool/src/directions.mjs';import {woodAtlas} from './tool/src/wood.mjs';import {decodePng} from './tool/src/png.mjs';
const dir='final/'+fs.readdirSync('final')[0],rp=dir+'/input/lm_projection_rp',bp=dir+'/input/lm_projection_bp';
const src=JSON.parse(fs.readFileSync(dir+'/catalog.json')),cat=JSON.parse(fs.readFileSync(bp+'/scripts/generated_catalog.js','utf8').split(' = ')[1].trim().slice(0,-1));
const main=fs.readFileSync(bp+'/scripts/main.js','utf8'),hint=new Function(main.slice(main.indexOf('function rotateHint('))+';return rotateHint')();
console.log(cat.hot.id);
for(const [name,s] of Object.entries(src.structures)){
const a=extend(woodAtlas(s),s),st=cat.structures[name],geo=JSON.parse(fs.readFileSync(rp+'/models/entity/lm_'+name+'.geometry.json'))['minecraft:geometry'];
const counts={},hits={},keys=new Set();
for(const c of s.cells){
 const p=s.palette[c[3]],t=traits(p);if(t.kind)counts[t.kind]=(counts[t.kind]||0)+1;
 if(t.f)assert.equal(st.hints[c[3]][0],t.f);
 if(t.kind==='lit')for(const r of [0,90,180,270]){
 const d=['north','east','south','west'],f=p.source.states.facing;
 assert.equal(hint(st.hints[c[3]],{rotation:r,mirror:'none'}),'朝'+'北东南西'[(d.indexOf(f)+r/90)%4]);
 }
}
const flame=a.tiles.find(t=>t.faces?.lit)?.faces.lit;
for(const g of geo)for(const b of g.bones)for(const c of b.cubes||[]){
 const u=c.uv;
 for(const f in u){const [x,y]=u[f].uv;assert(x>=0&&x+u[f].uv_size[0]<=g.description.texture_width&&y>=0&&y+u[f].uv_size[1]<=g.description.texture_height);keys.add(x+','+y)}
 if(!flame)continue;
 const side=Object.keys(u).filter(f=>String(u[f].uv)===String(flame));
 if(side.length){assert.equal(side.length,1);assert.deepEqual(c.size,[16,16,16]);hits[side[0]]=(hits[side[0]]||0)+1}
}
if(flame){
 assert.deepEqual(hits,{north:72*3,south:84*3,east:73*3,west:38*3});
 for(const file of fs.readdirSync(rp+'/textures/lm/'+name).filter(f=>f.endsWith('.png'))){
 const img=decodePng(fs.readFileSync(rp+'/textures/lm/'+name+'/'+file)),[x,y]=flame;
 const pixel=(i,j)=>img.rgba.subarray(((y+j)*img.width+x+i)*4,((y+j)*img.width+x+i)*4+3);
 assert(Math.max(...pixel(4,4).map((v,i)=>Math.max(0,v-pixel(4,5+1)[i])))>55,file);
 }
}
for(const tile of a.tiles)for(const [k,pos] of Object.entries(tile.faces||{}))if(!keys.has(pos.join(','))&&!k.startsWith('rep_')&&!k.startsWith('rail'))console.log('unused',k);
console.log(name,counts,hits);
}

