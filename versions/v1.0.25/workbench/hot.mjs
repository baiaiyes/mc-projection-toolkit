import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mcpack} from './zip.mjs';

export const schema='lm-hot-23-v1';
export function limits(bp,rp){
 const file=bp+'/entities/lm_ghost.json',j=JSON.parse(fs.readFileSync(file)),props=j['minecraft:entity'].description.properties;
 const client=JSON.parse(fs.readFileSync(rp+'/entity/lm_ghost.entity.json'))['minecraft:client_entity'].description;
 const ng=Object.keys(client.geometry).length,nt=Object.keys(client.textures).length-1;
 assert(ng>0&&ng<=65536&&nt>0&&nt<=4095,'超出 1.0.23 预留容量。未生成更新。');
 props['lm:geo'].range=[0,65535];props['lm:tex'].range=[0,4095];props['lm:tex'].default=4095;
 fs.writeFileSync(file,JSON.stringify(j));
 // Old client packs suppress unfamiliar models instead of wrapping to unrelated indices.
 const rc=rp+'/render_controllers/lm_ghost.render_controllers.json',obj=JSON.parse(fs.readFileSync(rc)),c=obj.render_controllers['controller.render.lm_ghost'];
 c.geometry="Array.geos[math.min(q.property('lm:geo'), "+(ng-1)+")]";
 c.textures=["Array.textures[q.property('lm:geo') < "+ng+" ? math.min(q.property('lm:tex'), "+nt+") : "+nt+"]"];
 fs.writeFileSync(rc,JSON.stringify(obj));
}
export function stamp(cat,source,prev,hot,script,mode){
 const hashes={};
 for(const [name,item] of Object.entries(cat.structures)){
  hashes[name]=createHash('sha256').update(JSON.stringify(item)).update(source.structures[name].baseAtlasPng).digest('hex');
 }
 if(hot){
  assert(prev?.schema===schema,'缺少 1.0.23 结构库，请先导出完整基础包。');
  for(const [name,hash] of Object.entries(prev.hashes))assert(hashes[name]===hash,'旧结构编号或材质变化，拒绝热更：'+name);
 }
 const id=createHash('sha256').update(JSON.stringify(hashes)).digest('hex').slice(0,12);
 source.hot={schema,hashes,id,mode};
 cat.hot={schema,id,mode,previous:hot?prev.id:null};
 fs.writeFileSync(script,'export const CATALOG = '+JSON.stringify(cat)+';\n');
 return id;
}
export function delta(dir,script,resource,version,oldRevision,oldId,id,names){
 const folder=dir+'/热更新',sub='behavior_packs/lm_projection_bp/scripts/generated_catalog.js';
 fs.mkdirSync(folder+'/服务器/'+path.dirname(sub),{recursive:true});
 fs.copyFileSync(script,folder+'/服务器/'+sub);
 mcpack(folder+'/服务器',folder+'/服务器覆盖.zip');
 fs.copyFileSync(resource,folder+'/玩家资源_1.0.'+version+'.mcpack');
 const text=['仅用于 LM 1.0.23 至 1.0.25 工作台的模式 2 展开行为包，标准 brpak 不适用。','木棍资源提示需要先完整安装 1.0.25 行为包。旧脚本仅追加建筑。','起点 r'+oldRevision+' / '+oldId,'目标 r'+version+' / '+id,'新增 '+names.join(', '),'先执行 scriptevent lm:cmd version 核对起点，备份旧 JS 到包外。','玩家先导入并启用本次 mcpack，退出世界后重新加入。','在服务器根目录解压服务器覆盖.zip，仅覆盖 '+sub+'。','文件传完后在服务器控制台输入 reload，再执行 scriptevent lm:cmd version 和 scriptevent lm:cmd structures。','不要改世界清单、实体定义、manifest 或其他脚本。建议等导出和移动操作结束。','回退前删除本次新增的投影实例，恢复备份 JS 后再次 reload。请同时用上次结构库.json 恢复工作台导出目录的 library.json 并重开工作台。'].join('\r\n');
 fs.writeFileSync(folder+'/操作说明.txt',text);
 return text;
}
