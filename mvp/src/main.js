import { mkdirSync,openSync,closeSync,existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createTestOrderDb } from './db.js';
import { createApiServer } from './server.js';

const raw=process.env.PORT??'3000';
if(!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>65535) throw new Error('PORT должен быть целым числом 1–65535');
const storage=process.env.DEMO_STORAGE??'file';
if(!['file','memory'].includes(storage)) throw new Error('DEMO_STORAGE: file или memory');
let filename=':memory:';
if(storage==='file'){
  const directory=join(homedir(),'.seasonal-bouquets-demo');
  mkdirSync(directory,{recursive:true,mode:0o700});
  filename=join(directory,'stage42.sqlite');
  if(!existsSync(filename)){
    try {closeSync(openSync(filename,'wx',0o600));}
    catch(e){if(e.code!=='EEXIST') throw e;}
  }
}
const db=createTestOrderDb(filename);
const server=createApiServer(db,{ordersEnabled:true,storage});
server.once('close',()=>db.close());
server.listen(Number(raw),'127.0.0.1',()=>console.log('Seasonal Bouquets test API: http://127.0.0.1:'+server.address().port+' (DEMO only, no payments or PII; storage='+storage+')'));
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close());
