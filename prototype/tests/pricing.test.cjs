// Offline safety net for the demonstration-calculator rules.
// Run from the repo root: node --test prototype/tests/pricing.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
const dummy={addEventListener(){}};
const ctx=vm.createContext({document:{querySelectorAll:()=>[],getElementById:()=>dummy,querySelector:()=>dummy}});
vm.runInContext(source,ctx);
const model={
 S:{subscription:2900,trial:3500,rent:300,buy:1500},
 M:{subscription:4900,trial:5500,rent:500,buy:2500},
 L:{subscription:7900,trial:8900,rent:700,buy:4500}
};
const delivery=[700,1200,1800,null];
let count=0;
for(const kind of ['subscription','trial'])for(const [format,r] of Object.entries(model))for(const vase of ['own','rent','buy'])for(const [zone,shipping] of delivery.entries())for(const q of [1,2,20]){
 test([kind,format,vase,'zone '+zone,'quantity '+q].join(' / '),()=>{
   const actual=vm.runInContext('state='+JSON.stringify({kind,format,vase,quantity:q,zone})+';calculate()',ctx);
   const composition=r[kind]*q;
   const rent=(vase==='rent'?r.rent:0)*q;
   const buy=(vase==='buy'?r.buy:0)*q;
   const deposit=(vase==='rent'?r.buy:0)*q;
   const subtotal=composition+rent+buy+deposit;
   assert.equal(actual.composition,composition);
   assert.equal(actual.rent,rent);
   assert.equal(actual.buy,buy);
   assert.equal(actual.deposit,deposit);
   assert.equal(actual.delivery,shipping);
   assert.equal(actual.subtotal,subtotal);
   assert.equal(actual.first,shipping===null?null:subtotal+shipping);
   assert.equal(actual.later,kind==='trial'||shipping===null?null:composition+rent+shipping);
 });count++;
}
assert.equal(count,216);
