import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {createGuard,createWebhookHandler,jobFromPayload} from '../src/webhook.mjs';
const payload=()=>({action:'opened',installation:{id:1},repository:{id:2,owner:{login:'owner'},name:'repo'},pull_request:{number:3,head:{repo:{id:2},sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)}}});
test('job key is stable across actions and distinct for another base',()=>{
 const a=payload(),b=payload();b.action='synchronize';
 assert.equal(jobFromPayload(a).key,jobFromPayload(b).key);b.pull_request.base.sha='c'.repeat(40);assert.notEqual(jobFromPayload(a).key,jobFromPayload(b).key);
});
test('rejects malformed payload and ignores fork and unsupported action',()=>{
 const p=payload();p.pull_request.head.sha='bad';assert.equal(jobFromPayload(p).kind,'invalid');const fork=payload();fork.pull_request.head.repo.id=9;assert.equal(jobFromPayload(fork).kind,'ignored');assert.equal(jobFromPayload({action:'closed'}).kind,'ignored');assert.equal(jobFromPayload(null).kind,'invalid');
});
test('guard bounds concurrency, retries failures, expires successful jobs',()=>{
 let time=0;const g=createGuard({maxActive:1,ttlMs:10,now:()=>time});
 assert.equal(g.begin('a'),'accepted');assert.equal(g.begin('a'),'busy');assert.equal(g.begin('b'),'busy');g.end('a',false);assert.equal(g.begin('a'),'accepted');g.end('a',true);assert.equal(g.begin('a'),'completed');time=10;assert.equal(g.begin('a'),'accepted');
});
test('guard caps remembered jobs',()=>{const g=createGuard({maxCompleted:1});g.begin('a');g.end('a',true);g.begin('b');g.end('b',true);assert.equal(g.begin('a'),'accepted');});
async function withServer(fn,opts={}){
 let calls=0;const logs=[];
 const server=createServer(createWebhookHandler({secret:'test-secret',handle:async()=>{calls++;},log:e=>logs.push(e),...opts}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const send=(body,{signature,event='pull_request'}={})=>fetch(base+'/webhook',{method:'POST',headers:{'x-github-event':event,'x-hub-signature-256':signature??'sha256='+createHmac('sha256','test-secret').update(body).digest('hex')},body});
 try{await fn(send,()=>calls,logs);}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test('HTTP rejects tampered signatures and invalid JSON without processing',async()=>withServer(async(send,calls)=>{
 assert.equal((await send('{}',{signature:'sha256='+'0'.repeat(64)})).status,401);
 assert.equal((await send('{')).status,400);assert.equal(calls(),0);
}));
test('HTTP signed valid payload is processed only once per instance',async()=>withServer(async(send,calls,logs)=>{
 const body=JSON.stringify(payload());assert.equal((await send(body)).status,200);const r=await send(body);assert.equal(await r.text(),'Already processed');assert.equal(calls(),1);assert.ok(logs.some(e=>e.event==='webhook_duplicate_completed'));assert.doesNotMatch(JSON.stringify(logs),/owner|test-secret/);
}));
test('HTTP rejects oversized body and ignores ping',async()=>withServer(async(send,calls)=>{
 assert.equal((await send('x'.repeat(1001))).status,413);assert.equal((await send('{}',{event:'ping'})).status,200);assert.equal(calls(),0);
},{maxBody:1000}));
test('HTTP processing failure is retryable',async()=>{let count=0;await withServer(async(send)=>{
 const body=JSON.stringify(payload());assert.equal((await send(body)).status,500);assert.equal((await send(body)).status,200);assert.equal(count,2);
},{handle:async()=>{if(++count===1)throw Error('private data');}});});
