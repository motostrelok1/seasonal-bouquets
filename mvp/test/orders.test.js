import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createTestOrderDb } from '../src/db.js';
import { createTestOrder,getTestOrder,transitionTestOrder,getTestLocations,OrderError } from '../src/orders.js';
import { ValidationError } from '../src/quote.js';

const subscription={kind:'subscription',format:'M',quantity:1,periodDays:14,vase:'rent',deliveryZone:'inside_mkad'};
const body={selection:subscription,locationCode:'demo_cafe'};
const trial={selection:{kind:'trial',format:'S',quantity:2,vase:'own',deliveryZone:'outside_0_20'},locationCode:'demo_salon'};
const certificate={selection:{kind:'certificate',nominalKopecks:500000}};
const count=(db,table)=>db.prepare('SELECT count(*) AS n FROM '+table).get().n;
const hasError=(status,code)=>e=>e instanceof OrderError&&e.status===status&&e.code===code;
function withDb(name,fn) {
  test(name,()=>{const db=createTestOrderDb();try{fn(db);}finally{db.close();}});
}
function create(db,input=body,key=randomUUID()){return createTestOrder(db,input,key);}
withDb('fixtures only, schema version 2, foreign keys and integrity',db=>{
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,2);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(getTestLocations(db).map(x=>x.code),['demo_boutique','demo_cafe','demo_clinic','demo_remote','demo_salon']);
  assert.equal(count(db,'orders'),0);
  assert.equal(count(db,'order_events'),0);
});
withDb('subscription snapshots price, line items, deposit and next amount',db=>{
  const x=create(db);
  assert.equal(x.replay,false);
  assert.equal(x.order.kind,'subscription');
  assert.equal(x.order.state,'awaiting_confirmation');
  assert.equal(x.order.price.totalKopecks,860000);
  assert.equal(x.order.price.nextTotalKopecks,610000);
  assert.equal(x.order.price.priceVersion,'demo-1');
  assert.equal(x.order.price.lines.find(x=>x.refundable).amountKopecks,250000);
  assert.equal(x.order.payable,false);
  assert.equal(x.order.demo,true);
  assert.equal(count(db,'order_items'),4);
  assert.equal(x.order.history.length,1);
  assert.equal(x.order.history[0].event,'created');
  assert.equal(x.order.history[0].fromState,null);
  assert.deepEqual(getTestOrder(db,x.order.id,x.accessToken),x.order);
});
withDb('trial standalone, no future price or subscription',db=>{
  const x=create(db,trial).order;
  assert.equal(x.kind,'trial');
  assert.equal(x.price.totalKopecks,820000);
  assert.equal(x.price.nextTotalKopecks,null);
  assert.ok(!Object.hasOwn(x.price.normalizedSelection,'periodDays'));
  assert.equal(x.location.code,'demo_salon');
});
withDb('certificate standalone, never creates delivery or voucher',db=>{
  const x=create(db,certificate).order;
  assert.equal(x.kind,'certificate');
  assert.equal(x.location,null);
  assert.equal(x.price.totalKopecks,500000);
  assert.equal(x.price.nextTotalKopecks,null);
  assert.deepEqual(x.price.lines.map(x=>x.code),['certificate']);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name IN ('subscriptions','certificates','payments')").get().n,0);
});
withDb('same key and equivalent normalized payload replay once',db=>{
  const key=randomUUID();
  const first=create(db,body,key);
  const replay=create(db,{locationCode:'demo_cafe',selection:{...subscription,oldComposition:'leave'}},key);
  assert.equal(replay.replay,true);
  assert.equal(replay.accessToken,first.accessToken);
  assert.deepEqual(replay.order,first.order);
  assert.equal(count(db,'orders'),1);
  assert.equal(count(db,'order_items'),4);
  assert.equal(count(db,'order_events'),1);
});
withDb('same key, changed valid parameters conflict',db=>{
  const key=randomUUID();create(db,body,key);
  assert.throws(()=>create(db,{...body,selection:{...subscription,quantity:2}},key),hasError(409,'idempotency_conflict'));
  assert.equal(count(db,'orders'),1);
});
withDb('different keys create separate orders, tokens cannot cross',db=>{
  const a=create(db),b=create(db);
  assert.notEqual(a.order.id,b.order.id);
  assert.notEqual(a.accessToken,b.accessToken);
  assert.throws(()=>getTestOrder(db,a.order.id,b.accessToken),hasError(404,'order_not_found'));
  assert.throws(()=>transitionTestOrder(db,a.order.id,b.accessToken,{action:'cancel'}),hasError(404,'order_not_found'));
  assert.equal(getTestOrder(db,a.order.id,a.accessToken).state,'awaiting_confirmation');
  assert.equal(count(db,'orders'),2);
});
withDb('only credential digests, not key or lookup token, stored',db=>{
  const key=randomUUID(),x=create(db,body,key);
  const row=db.prepare('SELECT * FROM orders').get();
  assert.ok(!JSON.stringify(row).includes(key));
  assert.ok(!JSON.stringify(row).includes(x.accessToken));
  assert.equal(row.idempotency_hash.length,64);
  assert.equal(row.access_hash.length,64);
  assert.notEqual(row.idempotency_hash,row.access_hash);
});
withDb('known order confirmation creates one event, never payment',db=>{
  const x=create(db),id=x.order.id,key=x.accessToken;
  const confirmed=transitionTestOrder(db,id,key,{action:'confirm'});
  assert.equal(confirmed.state,'awaiting_payment');
  assert.equal(confirmed.payable,false);
  assert.deepEqual(confirmed.price,x.order.price);
  assert.deepEqual(confirmed.history.map(e=>[e.sequence,e.event,e.fromState,e.toState]),
    [[1,'created',null,'awaiting_confirmation'],[2,'test_confirmed','awaiting_confirmation','awaiting_payment']]);
  assert.throws(()=>transitionTestOrder(db,id,key,{action:'confirm'}),hasError(409,'invalid_transition'));
  assert.equal(count(db,'order_events'),2);
});
for(const input of [body,trial,certificate]) withDb('cancel '+input.selection.kind+' from awaiting confirmation',db=>{
  const x=create(db,input);
  const c=transitionTestOrder(db,x.order.id,x.accessToken,{action:'cancel'});
  assert.equal(c.state,'cancelled');
  assert.deepEqual(c.price,x.order.price);
  assert.equal(c.history.at(-1).fromState,'awaiting_confirmation');
  assert.throws(()=>transitionTestOrder(db,x.order.id,x.accessToken,{action:'confirm'}),hasError(409,'invalid_transition'));
  assert.throws(()=>transitionTestOrder(db,x.order.id,x.accessToken,{action:'cancel'}),hasError(409,'invalid_transition'));
  assert.equal(count(db,'order_events'),2);
});
withDb('cancel waiting payment, replay returns current state and original price',db=>{
  const key=randomUUID(),x=create(db,body,key);
  transitionTestOrder(db,x.order.id,x.accessToken,{action:'confirm'});
  const c=transitionTestOrder(db,x.order.id,x.accessToken,{action:'cancel'});
  assert.equal(c.state,'cancelled');
  assert.equal(c.history.at(-1).fromState,'awaiting_payment');
  const replay=create(db,body,key);
  assert.equal(replay.replay,true);
  assert.deepEqual(replay.order,c);
  assert.deepEqual(replay.order.price,x.order.price);
  assert.equal(count(db,'order_events'),3);
});
withDb('individual delivery stored only as incomplete draft/request and cannot confirm',db=>{
  const x=create(db,{selection:{...subscription,deliveryZone:'individual'},locationCode:'demo_remote'});
  assert.equal(x.order.price.pricingComplete,false);
  assert.equal(x.order.price.totalKopecks,null);
  assert.equal(x.order.price.nextTotalKopecks,null);
  assert.equal(x.order.price.subtotalKopecks,790000);
  assert.deepEqual(x.order.blockers,['individual_delivery']);
  assert.throws(()=>transitionTestOrder(db,x.order.id,x.accessToken,{action:'confirm'}),hasError(409,'confirmation_blocked'));
  assert.equal(getTestOrder(db,x.order.id,x.accessToken).state,'awaiting_confirmation');
  assert.equal(count(db,'order_events'),1);
});
withDb('clinic review blocks confirmation even when price is complete',db=>{
  const x=create(db,{selection:subscription,locationCode:'demo_clinic'});
  assert.equal(x.order.price.totalKopecks,860000);
  assert.deepEqual(x.order.blockers,['location_review']);
  assert.throws(()=>transitionTestOrder(db,x.order.id,x.accessToken,{action:'confirm'}),hasError(409,'confirmation_blocked'));
  assert.equal(count(db,'order_events'),1);
});
for(const [name,input] of [
  ['unknown location',{...body,locationCode:'real_point'}],
  ['zone mismatch',{...body,locationCode:'demo_salon'}],
  ['missing location',{selection:subscription}],
  ['certificate with location',{...certificate,locationCode:'demo_cafe'}],
  ['contact field',{...body,phone:'not-a-real-phone'}],
  ['address field',{...body,address:'not-a-real-address'}],
  ['client snapshot',{...body,totalKopecks:1}],
  ['client price nested',{...body,selection:{...subscription,totalKopecks:1}}],
  ['client status',{...body,state:'confirmed'}],
  ['missing selection',{locationCode:'demo_cafe'}],
  ['array',[]],['null',null],['mixed cart',{selection:[subscription,subscription],locationCode:'demo_cafe'}]
]) withDb('reject '+name,db=>{
  assert.throws(()=>create(db,input),ValidationError);
  assert.equal(count(db,'orders'),0);
});
for(const key of [undefined,'','not-a-uuid','00000000-0000-0000-0000-000000000000','01234567-89AB-4DEF-8ABC-0123456789AB']) withDb('reject key '+String(key),db=>{
  assert.throws(()=>createTestOrder(db,body,key),hasError(400,'invalid_idempotency_key'));
  assert.equal(count(db,'orders'),0);
});
for(const action of ['pay','complete','deliver','refund',null]) withDb('reject action '+String(action),db=>{
  const x=create(db);
  assert.throws(()=>transitionTestOrder(db,x.order.id,x.accessToken,{action}),ValidationError);
  assert.equal(count(db,'order_events'),1);
});
withDb('price snapshot and history protected by SQLite constraints',db=>{
  const x=create(db);
  for(const sql of [
    'UPDATE orders SET total_kopecks=1','UPDATE orders SET snapshot_json=\'{}\'','DELETE FROM orders',
    'UPDATE order_items SET quantity=10','DELETE FROM order_items',
    'UPDATE order_events SET event=\'cancelled\'','DELETE FROM order_events',
    "UPDATE format_prices SET subscription_kopecks=1","UPDATE test_locations SET requires_review=0",
    "UPDATE orders SET state='completed'"
  ]) assert.throws(()=>db.exec(sql));
  assert.throws(()=>db.prepare("INSERT INTO order_items VALUES(?,99,'composition',1,1,1,0)").run(x.order.id));
  assert.deepEqual(getTestOrder(db,x.order.id,x.accessToken),x.order);
});
withDb('creation is atomic on failed history write',db=>{
  db.exec("CREATE TRIGGER test_failure BEFORE INSERT ON order_events BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
  const key=randomUUID();
  assert.throws(()=>create(db,body,key));
  for(const t of ['orders','order_items','order_events']) assert.equal(count(db,t),0);
  db.exec('DROP TRIGGER test_failure');
  assert.equal(create(db,body,key).replay,false);
});
withDb('transition is atomic on failed history write',db=>{
  const x=create(db);
  db.exec("CREATE TRIGGER test_failure BEFORE INSERT ON order_events BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
  assert.throws(()=>transitionTestOrder(db,x.order.id,x.accessToken,{action:'confirm'}));
  assert.deepEqual(getTestOrder(db,x.order.id,x.accessToken),x.order);
});
test('durable orders, history, access and idempotency after close/reopen',()=>{
  const dir=mkdtempSync(join(tmpdir(),'bouquet-order-test-'));
  const filename=join(dir,'demo.sqlite');
  let db;
  try{
    db=createTestOrderDb(filename);
    const key=randomUUID(),x=create(db,body,key);
    const c=transitionTestOrder(db,x.order.id,x.accessToken,{action:'confirm'});
    db.close();db=null;
    db=createTestOrderDb(filename);
    assert.deepEqual(getTestOrder(db,x.order.id,x.accessToken),c);
    const r=create(db,body,key);
    assert.equal(r.replay,true);assert.equal(r.accessToken,x.accessToken);assert.deepEqual(r.order,c);
    assert.equal(count(db,'orders'),1);assert.equal(count(db,'order_events'),2);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
test('refuse a non-demo database without rewriting it',()=>{
  const dir=mkdtempSync(join(tmpdir(),'bouquet-unrelated-'));const path=join(dir,'unrelated.sqlite');
  try {
    const d=new DatabaseSync(path);d.exec('CREATE TABLE unrelated(value TEXT)');d.close();
    assert.throws(()=>createTestOrderDb(path),/Not a supported/);
    const read=new DatabaseSync(path);try{assert.equal(read.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get().n,1);}finally{read.close();}
  } finally {rmSync(dir,{recursive:true,force:true});}
});
