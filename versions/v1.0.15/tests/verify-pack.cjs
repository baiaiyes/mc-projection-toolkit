const fs=require('fs'),z=require('zlib'),assert=require('assert/strict');
for(const k of ['bp','rp']){
 const b=fs.readFileSync('BDS/lm_projection_'+k+'.brpak'),u=i=>b.readUInt32LE(i),h=i=>b.readUInt16LE(i),end=b.lastIndexOf(Buffer.from('504b0506','hex'));
 let pos=u(end+16),files={};
 for(let i=0;i<h(end+10);i++){
  assert.equal(u(pos),0x02014b50);const name=b.toString('utf8',pos+46,pos+46+h(pos+28)),p=u(pos+42),start=p+30+h(p+26)+h(p+28),data=b.subarray(start,start+u(pos+20));
  const plain=h(pos+10)===8?z.inflateRawSync(data):data;
  assert.equal(z.crc32(plain),u(pos+16),name);files[name]=plain;
  pos+=46+h(pos+28)+h(pos+30)+h(pos+32);
 }
 assert.deepEqual(JSON.parse(files['manifest.json']).header.version,[1,0,15]);
 if(k==='bp'){assert(files['scripts/main.js'].includes('lm:lift'));assert(!files['scripts/config.js'].includes('alwaysActive'));assert(files['entities/lm_ghost.json'].includes('lm:lift'))}
 else {assert(files['animations/lm_align.animation.json'].includes('lm:lift'));assert(files['entity/lm_ghost.entity.json'].includes('animation.lm.align'))}
 console.log('PASS CRC + manifest + lift',k,Object.keys(files).length);
}
