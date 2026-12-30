import fs from 'node:fs';import assert from 'node:assert/strict';import z from 'node:zlib';
import {resourceLabel,resourceHint} from './tool/base/lm/scripts/resources.js';
const src=fs.readFileSync('tool/src/frozen.mjs','utf8');
const entries=Function('assert','z','mb',src.slice(src.indexOf('function entries('),src.indexOf('function collect('))+';return entries')(assert,z,1048576);
const dir=k=>k+'/'+fs.readdirSync(k).find(f=>f.startsWith('LM_'));
const cat=k=>JSON.parse(fs.readFileSync(dir(k)+'/input/lm_projection_bp/scripts/generated_catalog.js','utf8').split(' = ')[1].trim().slice(0,-1));
const target=cat('hot'),rows=Object.values(target.structures).map(s=>resourceLabel(target,s,s.name));
assert.equal(rows.length,3);assert(resourceHint(target).includes('1.0.26'));assert(resourceHint(cat('standard')).includes('服务器资源包'));
const zip=p=>entries(fs.readFileSync(p),{used:0});
for(const [k,file] of [['none',null],['standard','BDS/lm_projection_rp.brpak'],['client','玩家资源_1.0.25.mcpack'],['hot','热更新/玩家资源_1.0.26.mcpack']]){
 const files=file?zip(dir(k)+'/'+file):null,langs=files?JSON.parse(files.get('texts/languages.json')()):['none'];
 for(const lang of langs){
  const dict=files?Object.fromEntries(files.get('texts/'+lang+'.lang')().toString().trim().split(/\r?\n/).map(l=>l.split('='))):{};
  const result=rows.map(r=>dict[r.rawtext[1].translate]?.includes('已识别')||false);
  assert.deepEqual(result,[!!file,!!file,k==='hot']);
  if(lang===langs[0])console.log(k,langs.length,'locales / marker matches',result)
 }
}
const patch=zip(dir('hot')+'/热更新/服务器覆盖.zip');
assert.deepEqual([...patch.keys()],['behavior_packs/lm_projection_bp/scripts/generated_catalog.js']);
assert([...patch.values()][0]().equals(fs.readFileSync(dir('hot')+'/input/lm_projection_bp/scripts/generated_catalog.js')));
console.log('PASS package markers and single-file reload payload');
