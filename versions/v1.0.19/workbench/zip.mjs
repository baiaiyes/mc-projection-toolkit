import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
// Standard ZIP, paths relative to manifest.json. Node 24 provides CRC32.
export function mcpack(dir,dest){
 const body=[],index=[];let offset=0;
 for(const rel of fs.readdirSync(dir,{recursive:true}).sort()){
  const file=path.join(dir,rel);if(!fs.statSync(file).isFile())continue;
  const name=Buffer.from(rel.replaceAll('\\','/'));
  const raw=fs.readFileSync(file),data=zlib.deflateRawSync(raw,{level:5});
  const head=Buffer.alloc(30);head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(2048,6);head.writeUInt16LE(8,8);head.writeUInt16LE(0x5821,12);head.writeUInt32LE(zlib.crc32(raw),14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(raw.length,22);head.writeUInt16LE(name.length,26);
  body.push(head,name,data);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);head.copy(c,6,4,30);c.writeUInt32LE(offset,42);index.push(c,name);offset+=30+name.length+data.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(index.length/2,8);end.writeUInt16LE(index.length/2,10);end.writeUInt32LE(index.reduce((n,b)=>n+b.length,0),12);end.writeUInt32LE(offset,16);
 fs.writeFileSync(dest,Buffer.concat([...body,...index,end]));
}
