import test from 'node:test';
import assert from 'node:assert/strict';
import {minimalJob,createQueue,createJobStore,createWorker} from '../src/cloud-jobs.mjs';
import {jobFromPayload} from '../src/webhook.mjs';
import {createServer} from 'node:http';
const settings={project:'devpulse-mobile',region:'us-east1',queue:'devpulse-analysis',database:'devpulse-jobs'};
const payload={action:'opened',installation:{id:1,token:'private'},repository:{id:2,owner:{login:'owner'},name:'repo'},pull_request:{number:3,head:{repo:{id:2},sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)},body:'private code'}};
const key=jobFromPayload(payload).key;
test('queue minimizes payload and validates job identity',()=>{
 const j=minimalJob(payload,key);assert.doesNotMatch(JSON.stringify(j),/private/);assert.equal(j.payload.pull_request.number,3);assert.throws(()=>minimalJob(payload,'bad'));
});
test('queue uses private OIDC target and acknowledges only acceptance',async()=>{
 const calls=[];const q=createQueue({settings,workerUrl:'https://worker-example.run.app',invoker:'devpulse-task-invoker@devpulse-mobile.iam.gserviceaccount.com',request:async(...a)=>{calls.push(a);return {status:200};}});
 await q(payload,key);const task=calls[0][2].task;assert.equal(task.httpRequest.url,'https://worker-example.run.app/internal/jobs');assert.equal(task.httpRequest.oidcToken.audience,'https://worker-example.run.app');assert.equal(task.name,undefined);assert.deepEqual(JSON.parse(Buffer.from(task.httpRequest.body,'base64')),minimalJob(payload,key));
 const bad=createQueue({settings,workerUrl:'https://worker-example.run.app',invoker:'devpulse-task-invoker@devpulse-mobile.iam.gserviceaccount.com',request:async()=>({status:403})});await assert.rejects(bad(payload,key));assert.throws(()=>createQueue({settings,workerUrl:'https://example.test',invoker:'x',request:async()=>{}}));
});
function mockStore(){
 let doc=null,version=0;const requests=[];
 const request=async(url,method='GET',body)=>{
  requests.push([url,method,body]);
  if(method==='GET')return doc?{status:200,data:structuredClone(doc)}:{status:404};
  const p=new URL(url).searchParams;
  if(p.get('currentDocument.exists')==='false'&&doc)return {status:409};
  if(p.has('currentDocument.updateTime')&&p.get('currentDocument.updateTime')!==doc?.updateTime)return {status:412};
  doc={fields:body.fields,updateTime:new Date(++version*1000).toISOString()};return {status:200,data:structuredClone(doc)};
 };
 return {request,requests};
}
test('conditional store lease prevents concurrent claims and reconciles completion',async()=>{
 const m=mockStore(),store=createJobStore({request:m.request,settings});
 const claims=await Promise.all([store.claim(key),store.claim(key)]);
 assert.deepEqual(claims.map(c=>c.state).sort(),['busy','claimed']);
 await store.finish(key,claims.find(c=>c.state==='claimed').version,true);
 assert.equal((await store.claim(key)).state,'completed');
});
test('expired lease may be reclaimed; stale writer cannot finish',async()=>{
 let time=10000;const m=mockStore(),store=createJobStore({request:m.request,settings,now:()=>time,leaseMs:100});
 const a=await store.claim(key);assert.equal((await store.claim(key)).state,'busy');time+=101;
 const b=await store.claim(key);assert.equal(b.state,'claimed');await assert.rejects(store.finish(key,a.version,true));await store.finish(key,b.version,false);assert.equal((await store.claim(key)).state,'claimed');
});
test('worker retries failures and avoids rerunning completed jobs',async()=>{
 const m=mockStore(),store=createJobStore({request:m.request,settings});let calls=0;
 const server=createServer(createWorker({store,handle:async()=>{if(++calls===1)throw Error('private');}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port,send=()=>fetch(base+'/internal/jobs',{method:'POST',body:JSON.stringify(minimalJob(payload,key))});
 try{assert.equal((await send()).status,503);assert.equal((await send()).status,200);assert.equal((await send()).status,200);assert.equal(calls,2);assert.equal((await fetch(base+'/webhook',{method:'POST',body:'{}'})).status,404);}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
