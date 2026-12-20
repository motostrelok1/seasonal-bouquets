import { createHash, randomUUID } from 'node:crypto';
import { getCatalog } from './db.js';
import { quote, ValidationError } from './quote.js';

export class OrderError extends Error {
  constructor(status,code,message) {super(message);this.status=status;this.code=code;}
}
const fail=(status,code,message)=>{throw new OrderError(status,code,message);};
const invalid=()=>{throw new ValidationError('Недопустимые параметры тестового заказа.');};
const notFound=()=>fail(404,'order_not_found','Тестовый заказ не найден.');
const conflict=(code,message)=>fail(409,code,message);
const hash=(text)=>createHash('sha256').update(text,'utf8').digest('hex');
const uuidV4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const tokenPattern=/^[0-9a-f]{64}$/;

function onlyFields(value,fields) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||
    Object.keys(value).some(key=>!fields.includes(key))) invalid();
}
function transaction(db,fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value=fn();
    db.exec('COMMIT');
    return value;
  } catch(e) {db.exec('ROLLBACK');throw e;}
}
function location(db,code) {
  return db.prepare('SELECT code,name,segment,delivery_zone AS deliveryZone,requires_review AS requiresReview FROM test_locations WHERE code=?').get(code);
}
export function getTestLocations(db) {
  return db.prepare('SELECT code,name,segment,delivery_zone AS deliveryZone,requires_review AS requiresReview FROM test_locations ORDER BY code').all()
    .map(row=>({...row,requiresReview:Boolean(row.requiresReview)}));
}
function serializeOrder(db,row) {
  const point=row.location_code===null?null:location(db,row.location_code);
  const q=JSON.parse(row.snapshot_json);
  const lines=db.prepare('SELECT code,quantity,unit_kopecks AS unitKopecks,amount_kopecks AS amountKopecks,refundable FROM order_items WHERE order_id=? ORDER BY position').all(row.id)
    .map(x=>({...x,refundable:Boolean(x.refundable)}));
  const history=db.prepare('SELECT event,from_state AS fromState,to_state AS toState,created_at AS createdAt FROM order_events WHERE order_id=? ORDER BY seq').all(row.id)
    .map((row,index)=>({sequence:index+1,...row}));
  const blockers=[];
  if(!q.pricingComplete) blockers.push('individual_delivery');
  if(point?.requiresReview) blockers.push('location_review');
  return {id:row.id,demo:true,payable:false,kind:row.kind,state:row.state,
    location:point?{...point,requiresReview:Boolean(point.requiresReview)}:null,
    price:{...q,lines},blockers,createdAt:row.created_at,updatedAt:row.updated_at,history};
}
function findAuthorized(db,id,token) {
  if(typeof id!=='string'||!uuidV4.test(id)||typeof token!=='string'||!tokenPattern.test(token)) notFound();
  const row=db.prepare('SELECT * FROM orders WHERE id=? AND access_hash=?').get(id,hash('lookup:'+token));
  if(!row) notFound();
  return row;
}
export function createTestOrder(db,body,key) {
  onlyFields(body,['selection','locationCode']);
  if(typeof key!=='string'||!uuidV4.test(key)) fail(400,'invalid_idempotency_key','Idempotency-Key должен быть случайным UUID v4 в нижнем регистре.');
  const q=quote(getCatalog(db),body.selection);
  let point=null;
  if(q.kind==='certificate') {
    if(Object.hasOwn(body,'locationCode')) invalid();
  } else {
    if(typeof body.locationCode!=='string') invalid();
    point=location(db,body.locationCode);
    if(!point||point.deliveryZone!==q.normalizedSelection.deliveryZone) invalid();
  }
  // The random idempotency key is a local replay credential. Persist hashes only.
  const keyHash=hash('idempotency:'+key);
  const token=hash('access-token:'+key);
  const requestHash=hash(JSON.stringify({selection:q.normalizedSelection,locationCode:point?.code??null}));
  return transaction(db,()=>{
    const old=db.prepare('SELECT * FROM orders WHERE idempotency_hash=?').get(keyHash);
    if(old) {
      if(old.request_hash!==requestHash) conflict('idempotency_conflict','Этот ключ уже использован для другого тестового заказа.');
      return {replay:true,accessToken:token,order:serializeOrder(db,old)};
    }
    const id=randomUUID(), now=new Date().toISOString();
    // No body or caller-supplied prices are stored. Only normalized selections and
    // the complete server quote are snapshotted.
    db.prepare(`INSERT INTO orders(id,idempotency_hash,request_hash,access_hash,kind,location_code,price_version,currency,state,
      pricing_complete,subtotal_kopecks,total_kopecks,snapshot_json,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,'awaiting_confirmation',?,?,?,?,?,?)`).run(
        id,keyHash,requestHash,hash('lookup:'+token),q.kind,point?.code??null,q.priceVersion,q.currency,
        Number(q.pricingComplete),q.subtotalKopecks,q.totalKopecks,JSON.stringify(q),now,now);
    const insertLine=db.prepare('INSERT INTO order_items(order_id,position,code,quantity,unit_kopecks,amount_kopecks,refundable) VALUES(?,?,?,?,?,?,?)');
    q.lines.forEach((line,index)=>insertLine.run(id,index,line.code,line.quantity,line.unitKopecks,line.amountKopecks,Number(line.refundable)));
    db.prepare("INSERT INTO order_events(order_id,event,from_state,to_state,created_at) VALUES(?,'created',NULL,'awaiting_confirmation',?)").run(id,now);
    return {replay:false,accessToken:token,order:serializeOrder(db,findAuthorized(db,id,token))};
  });
}
export function getTestOrder(db,id,token) {
  return serializeOrder(db,findAuthorized(db,id,token));
}
export function transitionTestOrder(db,id,token,body) {
  onlyFields(body,['action']);
  if(body.action!=='confirm'&&body.action!=='cancel') invalid();
  return transaction(db,()=>{
    const row=findAuthorized(db,id,token);
    const current=serializeOrder(db,row);
    let next,event;
    if(body.action==='confirm') {
      if(row.state!=='awaiting_confirmation') conflict('invalid_transition','Заказ уже подтверждён или отменён.');
      if(current.blockers.length) conflict('confirmation_blocked','Сумма или тестовая точка требуют отдельного согласования.');
      next='awaiting_payment';event='test_confirmed';
    } else {
      if(row.state!=='awaiting_confirmation'&&row.state!=='awaiting_payment') conflict('invalid_transition','Заказ уже отменён.');
      next='cancelled';event='cancelled';
    }
    const now=new Date().toISOString();
    db.prepare('UPDATE orders SET state=?,updated_at=? WHERE id=?').run(next,now,id);
    db.prepare('INSERT INTO order_events(order_id,event,from_state,to_state,created_at) VALUES(?,?,?,?,?)').run(id,event,row.state,next,now);
    return serializeOrder(db,findAuthorized(db,id,token));
  });
}
