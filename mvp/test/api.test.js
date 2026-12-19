import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createDemoDb } from '../src/db.js';
import { createApiServer } from '../src/server.js';

const db=createDemoDb();
const server=createApiServer(db);
let base;
test.before(async()=>{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
});
test.after(async()=>{
  const closed=once(server,'close');
  server.close();
  await closed;
  db.close();
});
const good={kind:'subscription',format:'M',quantity:1,periodDays:14,vase:'rent',deliveryZone:'inside_mkad'};
const send=(body,contentType='application/json')=>fetch(base+'/api/quote',{method:'POST',headers:{'Content-Type':contentType},body});
test('health and headers',async()=>{
  const r=await fetch(base+'/api/health');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/application\/json/);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(await r.json(),{status:'ok',demo:true,database:'sqlite-memory'});
});
test('catalog',async()=>{
  const r=await fetch(base+'/api/catalog');
  assert.equal(r.status,200);
  const c=await r.json();
  assert.equal(c.priceVersion,'demo-1');
  assert.equal(c.demo,true);
  assert.deepEqual(c.formats.map(x=>[x.code,x.subscriptionKopecks]),[['S',290000],['M',490000],['L',790000]]);
  assert.deepEqual(c.periodDays,[7,14,30]);
  assert.deepEqual(c.deliveryZones.map(x=>x.priceKopecks),[70000,120000,180000,null]);
});
test('subscription quote',async()=>{
  const r=await send(JSON.stringify(good));
  assert.equal(r.status,200);
  const q=await r.json();
  assert.equal(q.totalKopecks,860000);
  assert.equal(q.nextTotalKopecks,610000);
  assert.equal(q.payable,false);
});
test('individual delivery remains unknown',async()=>{
  const r=await send(JSON.stringify({...good,deliveryZone:'individual'}));
  assert.equal(r.status,200);
  const q=await r.json();
  assert.equal(q.pricingComplete,false);
  assert.equal(q.subtotalKopecks,790000);
  assert.equal(q.totalKopecks,null);
  assert.equal(q.nextTotalKopecks,null);
});
test('trial quote, no next delivery',async()=>{
  const r=await send(JSON.stringify({kind:'trial',format:'M',quantity:1,vase:'own',deliveryZone:'inside_mkad'}));
  assert.equal(r.status,200);
  const q=await r.json();
  assert.equal(q.totalKopecks,620000);
  assert.equal(q.nextTotalKopecks,null);
});
test('certificate quote',async()=>{
  const r=await send(JSON.stringify({kind:'certificate',nominalKopecks:500000}));
  assert.equal(r.status,200);
  assert.equal((await r.json()).totalKopecks,500000);
});
for(const [name,body,type,status,code] of [
  ['malformed','{','application/json',400,'invalid_request'],
  ['empty','','application/json',400,'invalid_request'],
  ['invalid UTF-8',Buffer.from([0x22,0xff,0x22]),'application/json',400,'invalid_request'],
  ['invalid selection',JSON.stringify({...good,quantity:0}),'application/json',400,'invalid_request'],
  ['client price',JSON.stringify({...good,totalKopecks:1}),'application/json',400,'invalid_request'],
  ['wrong type',JSON.stringify(good),'text/plain',415,'unsupported_media_type'],
  ['large','x'.repeat(16385),'application/json',413,'body_too_large']
]) test(name,async()=>{
  const r=await send(body,type);
  assert.equal(r.status,status);
  assert.equal((await r.json()).error,code);
});
test('oversized chunked body',async()=>{
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(10000));c.enqueue(new Uint8Array(7000));c.close();}});
  const r=await fetch(base+'/api/quote',{method:'POST',body:stream,duplex:'half',headers:{'Content-Type':'application/json'}});
  assert.equal(r.status,413);
  assert.equal((await r.json()).error,'body_too_large');
});
test('404 and no order/payment endpoints',async()=>{
  for(const path of ['/','/api/orders','/api/payments','/api/unknown']){
    const r=await fetch(base+path);
    assert.equal(r.status,404);
    assert.equal((await r.json()).error,'not_found');
  }
});
test('405 and allow header',async()=>{
  const r=await fetch(base+'/api/quote');
  assert.equal(r.status,405);
  assert.equal(r.headers.get('allow'),'POST');
  assert.equal((await r.json()).error,'method_not_allowed');
});
test('unexpected failure returns generic error only',async()=>{
  const brokenServer=createApiServer({prepare(){throw new Error('SECRET_TEST_SENTINEL');}});
  brokenServer.listen(0,'127.0.0.1');
  await once(brokenServer,'listening');
  try{
    const r=await fetch('http://127.0.0.1:'+brokenServer.address().port+'/api/catalog');
    assert.equal(r.status,500);
    const response=await r.json();
    assert.deepEqual(response,{error:'internal_error',message:'Внутренняя ошибка сервера.'});
  }finally{
    const closed=once(brokenServer,'close');
    brokenServer.close();
    await closed;
  }
});
