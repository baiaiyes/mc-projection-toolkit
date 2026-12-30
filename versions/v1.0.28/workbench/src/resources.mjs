import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const built=fileURLToPath(new URL('../textures/',import.meta.url));
const cache=new Map();
function json(root,f){
 const file=path.join(root,f);
 if(!fs.existsSync(file))return {};
 const relative=path.relative(fs.realpathSync(root),fs.realpathSync(file));
 if(relative.startsWith('..')||path.isAbsolute(relative)||fs.statSync(file).size>16777216)throw Error('材质索引路径或大小异常');
 const s=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,m=>m[0]==='"'?m:'').replace(/,\s*([}\]])/g,'$1');
 try{return JSON.parse(s)}catch{throw Error('无法解析材质索引 '+f)}
}
export function resourceRoot(folder){
 if(!folder)return built;
 for(const sub of ['','resource_pack','resource','vanilla']){
  const p=path.resolve(folder,sub);
  if(['textures/blocks','assets/minecraft/textures/block'].some(d=>fs.existsSync(path.join(p,d))))return p;
 }
 throw Error('请选择含 textures/blocks 或 assets/minecraft/textures/block 的解压版材质包目录');
}
function index(root){
 if(!cache.has(root)){
 const a=json(root,'textures/terrain_texture.json').texture_data||{};
 const b=json(root,'blocks.json');cache.set(root,{a,b});
 }
 return cache.get(root);
}
function names(x){
 if(Array.isArray(x))return names(x[0]);
 if(x&&typeof x==='object')return names(x.path||x.variations);
 if(typeof x!=='string')return [];
 const k=x.replace(/^textures\/blocks\//,'').replace(/\.png$/i,'');
 return /^[\w-]+(?:\/[\w-]+)*$/.test(k)?[k]:[];
}
export function lookup(tile,root,read){
 const {a,b}=index(root),options=[...new Set([...(tile.candidates||[]),tile.key])];
 const mapped=options.map(k=>b[k]?.textures||b['minecraft:'+k]?.textures).find(Boolean);
 const get=k=>names(a[k]?.textures??k);
 const paths=k=>[...get(k),...names(k)];
 const find=(keys,r=root)=>{for(const key of new Set(keys)){const z=read(key,r);if(z)return z}};
 const multi=typeof mapped==='object'&&!Array.isArray(mapped)?mapped:{};
 const ids=typeof mapped==='string'?[mapped]:[multi.side,multi.all,multi.north,multi.up].filter(Boolean);
 const primary=find([...ids,...options].flatMap(paths));
 const frame=primary||find(options,built);
 const faces={};
 if(Object.keys(multi).length){
 for(const f of ['up','down','east','west','north','south','front','back','side']){
 const k=multi[f];if(!k)continue;
 const hit=find(paths(k));if(hit&&hit.sourceFile!==frame?.sourceFile)faces[f]=hit;
 }}
 if(root!==built&&/(_log|_stem|_pillar|basalt|bone_block|hay_block)$/.test(tile.key)){
 const hit=find(options.flatMap(k=>paths(k+'_top')));if(hit)faces.end=hit;
 }
 return {frame,faces,external:!!primary&&path.resolve(root)!==path.resolve(built)};
}
export function refine(key,x,y,r,g,b,a){
 const k=key;let seed=37;for(let i=0;i<k.length;i++)seed=(seed*31+k.charCodeAt(i))>>>0;
 const noise=((x*19+y*43+x*y*7+(seed>>>((x+y)%19)))%17)-8;
 const tint=(c,f=1)=>[(c>>16)&255,(c>>8)&255,c&255].map(v=>Math.min(255,Math.max(0,Math.round(v*f+noise)))).concat(a);
 if(k==='scaffolding')return tint(0xe8b55a,x%5===0||y%5===0?.6:1);
 if(k.includes('obsidian'))return tint(0x36254e,(x*7+y*5)%13<4?1.32:.64);
 if(/^(sand|red_sand|gravel|soul_sand|dirt|mud|clay)$/.test(k))return tint(({sand:0xe0ce9c,red_sand:0xbd6834,gravel:0x8f8989,soul_sand:0x664434,dirt:0x855536,mud:0x483d40,clay:0x9da6b2})[k],(x*11+y*7)%17<3?.85:1);
 if(k.endsWith('_ore')||k==='ancient_debris'){
 const colors={diamond:0x4fe2e0,gold:0xffcc45,iron:0xe2ad91,lapis:0x2755af,copper:0xe9865c,redstone:0xe33130,coal:0x26252a,emerald:0x36e68c,quartz:0xfcead8};
 const c=Object.keys(colors).find(v=>k.includes(v));
 return tint(((x>>1)*7+(y>>1)*5+((x+y)>>2))%11<3?(colors[c]||0x91604c):k.includes('deepslate')?0x434449:k.includes('nether')?0x79342c:0x858486);
 }
 if(/(copper|iron|gold|diamond|lapis|emerald|netherite)_block$/.test(k)||k.includes('cut_copper')){
 const c=k.includes('oxidized')?0x50a28d:k.includes('weathered')?0x72a683:k.includes('copper')?0xc27250:k.includes('diamond')?0x58e0d9:k.includes('gold')?0xf2c63c:k.includes('emerald')?0x29c56a:k.includes('lapis')?0x244da3:k.includes('iron')?0xd5d7d4:0x463d42;
 return tint(c,Math.min(x,y,15-x,15-y)===0?.68:x+y<9?1.15:1);
 }
 if(k==='cactus')return tint(0x467a32,x%4===1?.58:1);
 if(k==='crafting_table')return tint(0xbb8048,(x%5===0||y%5===0)?.44:1);
 if(k.includes('chest'))return tint(k.includes('ender')?0x204541:0xbc7732,x===0||x===15||y===0||y===5||y===15?.41:1);
 if(k.includes('ladder'))return tint(0xb88b53);
 if(k.includes('torch'))return tint(y<6?k.includes('soul')?0x55fbff:k.includes('redstone')?0xe13121:0xffe27a:0x95683d);
 if(k.includes('basalt')||k.includes('quartz')||k.includes('pillar')||k.includes('bone_block'))return tint(k.includes('basalt')?0x56565d:k.includes('purpur')?0xa87bac:0xe7dfd1,x%5===0?.83:1);
 if(k.includes('brick'))return tint(k.includes('nether')?0x52282e:k.includes('deepslate')?0x393a42:k.includes('prismarine')?0x59ac9c:k.includes('mud')?0x956a47:k.includes('stone')||k.includes('tuff')?0x82827f:k.includes('end_')?0xdace96:0xb0654c,y%4===0||(x+4*(y>>2))%8===0?.64:1);
 return [r,g,b,a];
}
