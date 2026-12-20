import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createTestOrderDb } from '../src/db.js';
import { createApiServer } from '../src/server.js';

const db=createTestOrderDb();
const server=createApiServer(db,{ordersEnabled:true});
let base;
test.before(async()=>{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
});
test.after(async()=>{
  const closed=once(server,'close');server.close();await closed;db.close();
});
const payload={locationCode:'demo_cafe',selection:{kind:'subscription',format:'M',quantity:1,periodDays:14,vase:'rent',deliveryZone:'inside_mkad'}};
const path='/api/test/orders';
async function req(route,{method='GET',body,key,token,headers={}}={}) {
  const r=await fetch(base+route,{method,headers:{
    ...(body!==undefined?{'Content-Type':'application/json'}:{}),
    ...(key!==undefined?{'Idempotency-Key':key}:{}),
    ...(token!==undefined?{Authorization:'Bearer '+token}:{}),...headers
  },...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
  return {status:r.status,json:await r.json(),headers:r.headers};
}
const add=(body=payload,key=randomUUID())=>req(path,{method:'POST',body,key});
const lookup=(id,token)=>req(path+'/'+id,{token});
const action=(id,token,action)=>req(path+'/'+id+'/transition',{method:'POST',token,body:{action}});
const num=(table)=>db.prepare('SELECT count(*) AS n FROM '+table).get().n;
test('health and synthetic locations (no contact data)',async()=>{
  const h=await req('/api/health');assert.equal(h.status,200);assert.equal(h.json.database,'sqlite-memory');
  const l=await req('/api/test/locations');
  assert.equal(l.status,200);assert.equal(l.json.demo,true);assert.equal(l.json.locations.length,5);
  assert.deepEqual(Object.keys(l.json.locations[0]).sort(),['code','deliveryZone','name','requiresReview','segment']);
});
test('HTTP create snapshot matches quote and generated token grants lookup',async()=>{
  const q=await req('/api/quote',{method:'POST',body:payload.selection});
  const create=await add();
  assert.equal(create.status,201);assert.equal(create.json.replay,false);
  const {order,accessToken}=create.json;
  assert.equal(create.headers.get('cache-control'),'no-store');
  assert.deepEqual(order.price,q.json);
  assert.equal(order.price.totalKopecks,860000);
  assert.equal(order.state,'awaiting_confirmation');
  assert.equal(order.payable,false);
  assert.match(accessToken,/^[a-f0-9]{64}$/);
  const r=await lookup(order.id,accessToken);
  assert.equal(r.status,200);assert.deepEqual(r.json.order,order);
  assert.ok(!Object.hasOwn(r.json,'accessToken'));
});
test('concurrent same-key requests produce exactly one order and one create event',async()=>{
  const before=num('orders'),beforeEvents=num('order_events'),key=randomUUID();
  const results=await Promise.all(Array.from({length:10},()=>add(payload,key)));
  assert.equal(results.filter(x=>x.status===201).length,1);
  assert.equal(results.filter(x=>x.status===200&&x.json.replay===true).length,9);
  assert.equal(new Set(results.map(x=>x.json.order.id)).size,1);
  assert.equal(new Set(results.map(x=>x.json.accessToken)).size,1);
  assert.equal(num('orders'),before+1);assert.equal(num('order_events'),beforeEvents+1);
});
test('same key different selection gives 409, without original data',async()=>{
  const key=randomUUID();await add(payload,key);
  const r=await add({...payload,selection:{...payload.selection,quantity:2}},key);
  assert.equal(r.status,409);assert.equal(r.json.error,'idempotency_conflict');
  assert.ok(!Object.hasOwn(r.json,'order'));
});
test('missing, malformed and incorrect token all conceal existence',async()=>{
  const {order,accessToken}=(await add()).json;
  for(const result of [
    await lookup(order.id),await lookup(order.id,'invalid'),await lookup(order.id,'0'.repeat(64)),
    await lookup(randomUUID(),accessToken),await req(path+'/'+order.id+'?token='+accessToken),
    await action(order.id,'0'.repeat(64),'cancel')
  ]) {assert.equal(result.status,404);assert.equal(result.json.error,'order_not_found');}
  assert.equal((await lookup(order.id,accessToken)).json.order.state,'awaiting_confirmation');
});
test('confirm, conflict, cancel, history through API',async()=>{
  const {order,accessToken}=(await add()).json;
  const c=await action(order.id,accessToken,'confirm');
  assert.equal(c.status,200);assert.equal(c.json.order.state,'awaiting_payment');assert.equal(c.json.order.payable,false);
  const duplicate=await action(order.id,accessToken,'confirm');
  assert.equal(duplicate.status,409);assert.equal(duplicate.json.error,'invalid_transition');
  const x=await action(order.id,accessToken,'cancel');
  assert.equal(x.status,200);assert.equal(x.json.order.state,'cancelled');
  assert.deepEqual(x.json.order.history.map(e=>e.event),['created','test_confirmed','cancelled']);
  assert.deepEqual(x.json.order.price,order.price);
  assert.equal((await action(order.id,accessToken,'confirm')).status,409);
});
for(const [code,zone,blocker] of [['demo_remote','individual','individual_delivery'],['demo_clinic','inside_mkad','location_review']]) test(code+' requires review',async()=>{
  const created=await add({locationCode:code,selection:{...payload.selection,deliveryZone:zone}});
  assert.equal(created.status,201);
  const {order,accessToken}=created.json;
  assert.deepEqual(order.blockers,[blocker]);
  if(zone==='individual')assert.equal(order.price.totalKopecks,null);
  const c=await action(order.id,accessToken,'confirm');
  assert.equal(c.status,409);assert.equal(c.json.error,'confirmation_blocked');
  assert.equal((await lookup(order.id,accessToken)).json.order.history.length,1);
});
test('trial and gift requests are separate, no next delivery',async()=>{
  for(const body of [
    {locationCode:'demo_cafe',selection:{kind:'trial',format:'M',quantity:1,vase:'own',deliveryZone:'inside_mkad'}},
    {selection:{kind:'certificate',nominalKopecks:1000000}}
  ]){
    const r=await add(body);assert.equal(r.status,201);assert.equal(r.json.order.price.nextTotalKopecks,null);
    assert.equal(r.json.order.kind,body.selection.kind);
    if(body.selection.kind==='certificate')assert.equal(r.json.order.location,null);
  }
});
test('reject missing key and unauthorized price/status/contact fields',async()=>{
  const before=num('orders');
  const missing=await req(path,{method:'POST',body:payload});
  assert.equal(missing.status,400);assert.equal(missing.json.error,'invalid_idempotency_key');
  for(const body of [{...payload,phone:'test'},{...payload,totalKopecks:1},{...payload,state:'paid'},{...payload,selection:{...payload.selection,quantity:21}}]){
    const r=await add(body);assert.equal(r.status,400);assert.equal(r.json.error,'invalid_request');
  }
  assert.equal(num('orders'),before);
});
test('reject wrong type, malformed and oversized body',async()=>{
  const cases=[
    {body:payload,headers:{'Content-Type':'text/plain'},status:415},
    {body:'{',status:400},
    {body:'x'.repeat(16385),status:413}
  ];
  for(const c of cases){
    const r=await req(path,{method:'POST',key:randomUUID(),body:c.body,headers:c.headers});
    assert.equal(r.status,c.status);
  }
});
test('not possible to list all orders or mark paid / deliver / call real endpoints',async()=>{
  const {order,accessToken}=(await add()).json;
  const collection=await req(path);assert.equal(collection.status,405);assert.equal(collection.headers.get('allow'),'POST');
  const change=await req(path+'/'+order.id,{method:'PATCH',body:{state:'confirmed'},token:accessToken});
  assert.equal(change.status,405);assert.equal(change.headers.get('allow'),'GET');
  for(const route of ['/api/orders','/api/payments','/api/test/payments','/api/admin/orders',path+'/'+order.id+'/payment']){
    const r=await req(route);assert.equal(r.status,404);
  }
  for(const next of ['pay','complete','deliver']){
    const r=await action(order.id,accessToken,next);assert.equal(r.status,400);
  }
  assert.equal((await lookup(order.id,accessToken)).json.order.state,'awaiting_confirmation');
});
