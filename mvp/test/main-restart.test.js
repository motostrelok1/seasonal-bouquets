import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtempSync,rmSync,existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const entry=fileURLToPath(new URL('../src/main.js',import.meta.url));
async function start(home){
  const probe=createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port=probe.address().port;
  const closed=once(probe,'close');probe.close();await closed;
  const child=spawn(process.execPath,[entry],{
    env:{...process.env,HOME:home,USERPROFILE:home,PORT:String(port),DEMO_STORAGE:'file'},
    stdio:['ignore','pipe','pipe']
  });
  let out='',err='';
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',s=>out+=s);child.stderr.on('data',s=>err+=s);
  const base='http://127.0.0.1:'+port;
  const exit=once(child,'exit');
  try {
    const deadline=Date.now()+5000;
    while(Date.now()<deadline){
      if(child.exitCode!==null||child.signalCode!==null) throw new Error('test server stopped: '+err);
      if(out.includes('test API: '+base)) {
        const r=await fetch(base+'/api/health');
        if(r.status===200)return {child,base,exit};
      }
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    throw new Error('test server startup timeout: '+err);
  } catch(e){child.kill();await exit;throw e;}
}
async function stop(p){
  p.child.kill('SIGTERM');
  await p.exit;
}
test('npm start entrypoint, file persistence and HTTP replay across clean restart',{timeout:20000},async()=>{
  const home=mkdtempSync(join(tmpdir(),'bouquet-main-home-'));
  let p;
  const key=randomUUID();
  const body=JSON.stringify({locationCode:'demo_cafe',selection:{kind:'subscription',format:'M',quantity:1,periodDays:14,vase:'rent',deliveryZone:'inside_mkad'}});
  const create=base=>fetch(base+'/api/test/orders',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body});
  try {
    p=await start(home);
    const h=await fetch(p.base+'/api/health');assert.equal((await h.json()).database,'sqlite-file');
    const r=await create(p.base);assert.equal(r.status,201);
    const x=await r.json();
    assert.equal(x.order.price.totalKopecks,860000);
    const c=await fetch(p.base+'/api/test/orders/'+x.order.id+'/transition',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+x.accessToken},body:JSON.stringify({action:'confirm'})});
    assert.equal(c.status,200);const confirmed=(await c.json()).order;
    await stop(p);p=null;
    assert.equal(existsSync(join(home,'.seasonal-bouquets-demo','stage42.sqlite')),true);
    p=await start(home);
    const look=await fetch(p.base+'/api/test/orders/'+x.order.id,{headers:{Authorization:'Bearer '+x.accessToken}});
    assert.equal(look.status,200);assert.deepEqual((await look.json()).order,confirmed);
    const replay=await create(p.base);assert.equal(replay.status,200);
    const rr=await replay.json();assert.equal(rr.replay,true);assert.equal(rr.accessToken,x.accessToken);
    assert.deepEqual(rr.order,confirmed);
  }finally{if(p)await stop(p);rmSync(home,{recursive:true,force:true});}
});
