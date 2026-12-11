import test from 'node:test';
import assert from 'node:assert/strict';
import {historySnapshot,createHistoryStore,optionalHistory} from '../src/history.mjs';
import {jobFromPayload} from '../src/webhook.mjs';
const settings={project:'devpulse-mobile',database:'devpulse-jobs'};
const payload={action:'opened',installation:{id:1},repository:{id:2,owner:{login:'secret-owner'},name:'secret-repo'},pull_request:{number:3,head:{repo:{id:2},sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)}}};
const key=jobFromPayload(payload).key,now=Date.UTC(2026,11,4);
const inventory={omitted:0,ambiguous:0,projects:[{root:'secret/path',result:{framework:'Flutter candidate',score:20,diagnostics:[{label:'README',ok:true,evidence:['secret/path']}],architecture:{signals:[{id:'clean',detected:true}]},dependencies:{status:'analyzed',total:2,findings:[{name:'secret-package'}]},review:{status:'analyzed',findings:[{path:'secret/path',message:'secret text'}]}}}]};
const args={payload,key,inventory,priorities:['review'],checkId:10};
test('history retains only bounded metrics and scoped identity, with TTL',()=>{
 const r=historySnapshot({...args,now});
 assert.equal(r.id,'1_2_'+key);assert.equal(r.fields.expiresAt.timestampValue,new Date(now+90*86400000).toISOString());
 const p=r.fields.projects.arrayValue.values[0].mapValue.fields;assert.equal(p.score.integerValue,'20');assert.equal(p.dependencyDeclarations.integerValue,'2');assert.equal(p.reviewSignals.integerValue,'1');
 assert.equal(p.signals.arrayValue.values[0].booleanValue,true);assert.equal(p.architecture.arrayValue.values[0].booleanValue,true);assert.doesNotMatch(JSON.stringify(r),/secret|path/);
});
test('project keys differ across installations and repositories; same root stable across jobs',()=>{
 const snap=p=>historySnapshot({...args,payload:p,key:jobFromPayload(p).key,now}).fields.projects.arrayValue.values[0].mapValue.fields.projectKey.stringValue;
 assert.notEqual(snap(payload),snap({...payload,installation:{id:9}}));
 assert.notEqual(snap(payload),snap({...payload,repository:{...payload.repository,id:8},pull_request:{...payload.pull_request,head:{...payload.pull_request.head,repo:{id:8}}}}));
 assert.equal(snap(payload),snap({...payload,pull_request:{...payload.pull_request,number:4}}));
});
test('invalid identity and AI output rejected, missing metrics remain null',()=>{
 assert.throws(()=>historySnapshot({...args,key:'bad',now}));assert.throws(()=>historySnapshot({...args,priorities:['secret'],now}));assert.throws(()=>historySnapshot({...args,checkId:0,now}));
 const r=historySnapshot({...args,inventory:{...inventory,projects:[{root:'.',result:{framework:'Flutter candidate',score:0}}]},now});
 assert.deepEqual(r.fields.projects.arrayValue.values[0].mapValue.fields.dependencyDeclarations,{nullValue:null});
});
test('create-only history is idempotent without overwriting',async()=>{
 const docs=new Map();const request=async(url,method='GET',body)=>{
  const path=url.split('?')[0];if(method==='GET')return docs.has(path)?{status:200,data:docs.get(path)}:{status:404};
  assert.match(url,/currentDocument.exists=false$/);if(docs.has(path))return {status:412};docs.set(path,structuredClone(body));return {status:200};
 };
 const store=createHistoryStore({request,settings,now:()=>now});
 assert.equal(await store(args),'created');assert.equal(await store({...args,checkId:20}),'existing');assert.equal(docs.size,1);assert.equal([...docs.values()][0].fields.checkId.integerValue,'10');
});
test('history skips Community, revoked grant, absent independent consent and unsupported inventory',async()=>{
 let calls=0;const config={...args,admission:{plan:'professional'},consented:()=>true,resolvePlan:()=> 'professional',store:async()=>{calls++;return 'created';},now:()=>now};
 await optionalHistory({...config,admission:{plan:'community'}});await optionalHistory({...config,resolvePlan:()=> 'community'});await optionalHistory({...config,consented:()=>false});await optionalHistory({...config,inventory:{projects:[]}});await optionalHistory({...config,started:now-43000});assert.equal(calls,0);
 await optionalHistory(config);assert.equal(calls,1);
});
test('storage failure is surfaced only as fixed telemetry and does not invalidate Check',async()=>{
 const events=[];const store=createHistoryStore({settings,request:async()=>({status:403}),now:()=>now});
 await optionalHistory({...args,admission:{plan:'professional'},consented:()=>true,resolvePlan:()=> 'professional',store,log:x=>events.push(x),now:()=>now});assert.deepEqual(events,[{event:'history_failed'}]);
});

test('async entitlement failure does not invalidate an already published check',async()=>{
 const events=[];let writes=0;
 await optionalHistory({...args,admission:{plan:'professional'},consented:()=>true,resolvePlan:async()=>{throw Error('unavailable');},store:async()=>{writes++;},log:x=>events.push(x),now:()=>now});
 assert.equal(writes,0);assert.deepEqual(events,[{event:'history_failed'}]);
});
