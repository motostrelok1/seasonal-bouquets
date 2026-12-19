import { createDemoDb } from './db.js';
import { createApiServer } from './server.js';

const raw=process.env.PORT??'3000';
if(!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>65535) throw new Error('PORT должен быть целым числом 1–65535');
const db=createDemoDb();
const server=createApiServer(db);
server.once('close',()=>db.close());
server.listen(Number(raw),'127.0.0.1',()=>console.log('Seasonal Bouquets test API: http://127.0.0.1:'+server.address().port+' (DEMO only, no payments or PII)'));
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close());
