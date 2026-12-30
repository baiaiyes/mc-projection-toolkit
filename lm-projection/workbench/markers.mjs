import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
// Hash what the client receives, independent of the library revision and source format.
export function markers(cat,rp,previous,hot){
 const keys={},langs='en_US en_GB de_DE es_ES es_MX fr_FR fr_CA it_IT ja_JP ko_KR pt_BR pt_PT ru_RU zh_CN zh_TW nl_NL bg_BG cs_CZ da_DK el_GR fi_FI hu_HU id_ID nb_NO pl_PL sk_SK sv_SE tr_TR uk_UA'.split(' ');
 for(const [id,s] of Object.entries(cat.structures)){
  const model=JSON.parse(fs.readFileSync(rp+'/models/entity/lm_'+id+'.geometry.json'));
  const h=createHash('sha256').update(JSON.stringify([id,s.geometryBase,s.textureBase,model]));
  const dir=rp+'/textures/lm/'+id;
  for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.png')).sort())h.update(f).update(fs.readFileSync(dir+'/'+f));
  keys[id]='未识别·'+h.digest('hex').slice(0,12);
  if(hot&&previous?.markers?.[id])assert.equal(keys[id],previous.markers[id],'旧资源标识变化，请完整导出 '+id);
 }
 cat.resourceKeys=keys;
 const texts=rp+'/texts';fs.mkdirSync(texts,{recursive:true});
 fs.writeFileSync(texts+'/languages.json',JSON.stringify(langs));
 const lines=Object.values(keys).map(k=>k+'=§a已识别§r').join('\n')+'\n';
 for(const lang of langs)fs.writeFileSync(texts+'/'+lang+'.lang',lines);
 return keys;
}
