import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoDb, getCatalog } from '../src/db.js';
import { quote, ValidationError } from '../src/quote.js';

const db=createDemoDb();
const catalog=getCatalog(db);
test.after(()=>db.close());

// Independent expectations in RUB from the approved-for-demo price sheet.
const prices={S:[2900,3500,300,1500,1500],M:[4900,5500,500,2500,2500],L:[7900,8900,700,4500,4500]};
const deliveries={inside_mkad:700,outside_0_20:1200,outside_20_50:1800,individual:null};
for(const kind of ['subscription','trial']) for(const [format,[sub,trial,rent,buy,deposit]] of Object.entries(prices))
  for(const vase of ['own','rent','buy']) for(const [deliveryZone,delivery] of Object.entries(deliveries))
    for(const quantity of [1,2,20]) {
      test([kind,format,vase,deliveryZone,quantity].join(' '),()=>{
        const input={kind,format,quantity,vase,deliveryZone,...(kind==='subscription'?{periodDays:14,oldComposition:'take'}:{})};
        const actual=quote(catalog,input);
        const composition=quantity*(kind==='subscription'?sub:trial);
        const known=composition+quantity*(vase==='rent'?rent+deposit:vase==='buy'?buy:0)+(delivery??0);
        const next=composition+(delivery??0)+(vase==='rent'?quantity*rent:0);
        assert.equal(actual.subtotalKopecks,known*100);
        assert.equal(actual.pricingComplete,delivery!==null);
        assert.equal(actual.totalKopecks,delivery===null?null:known*100);
        assert.equal(actual.nextTotalKopecks,kind==='subscription'&&delivery!==null?next*100:null);
        assert.equal(actual.payable,false);
        assert.equal(actual.demo,true);
        assert.equal(actual.currency,'RUB');
        assert.equal(actual.priceVersion,'demo-1');
        assert.equal(actual.lines.find(x=>x.code==='delivery').quantity,1);
        assert.equal(actual.lines.find(x=>x.code==='delivery').amountKopecks,delivery===null?null:delivery*100);
        assert.equal(actual.lines.filter(x=>x.refundable).length,vase==='rent'?1:0);
        if(vase==='rent') assert.equal(actual.lines.find(x=>x.refundable).amountKopecks,quantity*deposit*100);
        assert.deepEqual(actual.normalizedSelection,input);
      });
    }

for(const nominalKopecks of [300000,500000,1000000]) test('certificate '+nominalKopecks,()=>{
  const q=quote(catalog,{kind:'certificate',nominalKopecks});
  assert.equal(q.totalKopecks,nominalKopecks);
  assert.equal(q.nextTotalKopecks,null);
  assert.equal(q.payable,false);
  assert.equal(q.demo,true);
  assert.deepEqual(q.lines,[{code:'certificate',quantity:1,unitKopecks:nominalKopecks,amountKopecks:nominalKopecks,refundable:false}]);
});
const good={kind:'subscription',format:'M',quantity:1,periodDays:14,vase:'rent',deliveryZone:'inside_mkad'};
for(const periodDays of [7,14,30]) test('period '+periodDays+' has same per-delivery price and default old composition',()=>{
  const q=quote(catalog,{...good,periodDays});
  assert.equal(q.totalKopecks,860000);
  assert.equal(q.nextTotalKopecks,610000);
  assert.equal(q.normalizedSelection.oldComposition,'leave');
});
const invalidCases=[
  ['null',null],['array',[]],['empty',{}],['wrong kind',{...good,kind:'other'}],
  ['low quantity',{...good,quantity:0}],['high quantity',{...good,quantity:21}],['fraction',{...good,quantity:1.5}],
  ['string quantity',{...good,quantity:'2'}],['null quantity',{...good,quantity:null}],['NaN',{...good,quantity:NaN}],
  ['missing quantity',Object.fromEntries(Object.entries(good).filter(([k])=>k!=='quantity'))],
  ['format',{...good,format:'XL'}],['vase',{...good,vase:'free'}],['delivery',{...good,deliveryZone:'unknown'}],
  ['period',{...good,periodDays:8}],['string period',{...good,periodDays:'14'}],['missing period',Object.fromEntries(Object.entries(good).filter(([k])=>k!=='periodDays'))],
  ['replacement',{...good,oldComposition:'discard'}],['price injection',{...good,totalKopecks:1}],
  ['PII rejected',{...good,phone:'synthetic-not-a-number'}],['trial period',{...good,kind:'trial'}],
  ['trial old composition',{kind:'trial',format:'M',quantity:1,vase:'own',deliveryZone:'inside_mkad',oldComposition:'take'}],
  ['invalid certificate',{kind:'certificate',nominalKopecks:1}],['certificate string',{kind:'certificate',nominalKopecks:'300000'}],
  ['certificate extras',{kind:'certificate',nominalKopecks:300000,format:'M'}],
  ['prototype injection',JSON.parse('{"kind":"certificate","nominalKopecks":300000,"__proto__":{}}')]
];
for(const [name,input] of invalidCases) test('reject '+name,()=>assert.throws(()=>quote(catalog,input),ValidationError));
test('SQLite seeded, versioned, read-only and in-memory',()=>{
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,1);
  assert.equal(db.prepare('PRAGMA query_only').get().query_only,1);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  assert.equal(catalog.formats.length,3);
  assert.equal(catalog.deliveryZones.length,4);
  assert.deepEqual(catalog.certificateNominalsKopecks,[300000,500000,1000000]);
  assert.throws(()=>db.exec("DELETE FROM format_prices"));
});
