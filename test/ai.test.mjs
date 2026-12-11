import test from 'node:test';
import assert from 'node:assert/strict';
import {aiConfig,buildSignals,createAiBudget,createAiPrioritizer,optionalAi,MODEL} from '../src/ai.mjs';
import {jobFromPayload} from '../src/webhook.mjs';
const settings={project:'devpulse-mobile',database:'devpulse-jobs'};
const payload={action:'opened',installation:{id:1},repository:{id:2,owner:{login:'private-owner'},name:'private-repo'},pull_request:{number:3,head:{repo:{id:2},sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)}}};
const key=jobFromPayload(payload).key;
const inventory={projects:[{root:'secret/path',result:{framework:'Flutter candidate',diagnostics:[{label:'README',ok:false,evidence:['secret/path']}],architecture:{signals:[]},review:{findings:[{path:'secret/path',message:'secret text'}]},dependencies:{findings:[{name:'secret-package'}]}}}]};
test('AI opt-in exact installation and repo, off by default',()=>{
 const enabled=aiConfig('[["1","2"]]');assert.equal(enabled(1,2),true);assert.equal(enabled(2,2),false);assert.equal(enabled(1,3),false);assert.equal(aiConfig()(1,2),false);assert.throws(()=>aiConfig('[[1,2]]'));
});
test('AI input contains only fixed categories and counters',()=>{
 const s=buildSignals(inventory);assert.deepEqual(s[0].missing,['readme','architecture','dependencies','review']);assert.doesNotMatch(JSON.stringify(s),/secret|private|path/);
});
test('model bounded schema and strict output validation',async()=>{
 let value='["readme","review"]',finish='STOP';const calls=[];
 const prioritize=createAiPrioritizer({settings,request:async(...a)=>{calls.push(a);return {status:200,data:{candidates:[{finishReason:finish,content:{parts:[{text:value}]}}]}};}});
 assert.deepEqual(await prioritize(buildSignals(inventory)),['readme','review']);
 assert.match(calls[0][0],new RegExp(MODEL+':generateContent$'));assert.equal(calls[0][2].generationConfig.maxOutputTokens,256);assert.equal(calls[0][3].maxBytes,32768);assert.doesNotMatch(JSON.stringify(calls[0]),/secret|private/);
 value='["ci"]';await assert.rejects(prioritize(buildSignals(inventory)));value='["readme","readme"]';await assert.rejects(prioritize(buildSignals(inventory)));finish='MAX_TOKENS';await assert.rejects(prioritize(buildSignals(inventory)));
});
function mock(){
 const docs=new Map();let v=0;
 return {docs,request:async(url,method='GET',body)=>{
  if(method==='GET'){const d=docs.get(url.split('/documents/')[1]);return d?{status:200,data:structuredClone(d)}:{status:404};}
  for(const w of body.writes){const k=w.update.name.split('/documents/')[1],old=docs.get(k),p=w.currentDocument;if(p.exists===false&&old||p.updateTime&&old?.updateTime!==p.updateTime)return {status:412};}
  for(const w of body.writes)docs.set(w.update.name.split('/documents/')[1],{fields:w.update.fields,updateTime:String(++v)});
  return {status:200};
 }};
}
test('AI reservations atomic and duplicates do not call provider again',async()=>{
 const m=mock(),s=createAiBudget({request:m.request,settings,globalLimit:1,now:()=>Date.UTC(2026,11,4)});
 const results=await Promise.all([s(payload,key),s(payload,key)]);assert.equal(results.filter(Boolean).length,1);
 const p={...payload,pull_request:{...payload.pull_request,number:4}};assert.equal(await s(p,jobFromPayload(p).key),false);
 assert.equal(m.docs.get('aiGlobal/2026-12').fields.count.integerValue,'1');
});
test('AI budget rejects storage failure',async()=>{
 const s=createAiBudget({settings,request:async()=>({status:403})});await assert.rejects(s(payload,key));
});
test('AI requires current Pro, reserved Pro and consent; failures preserve deterministic result',async()=>{
 let calls=0;const args={payload,key,inventory,admission:{plan:'professional'},consented:()=>true,resolvePlan:()=> 'professional',reserve:async()=>{calls++;return true;},prioritize:async()=>['readme']};
 assert.equal(await optionalAi({...args,admission:{plan:'community'}}),'');assert.equal(await optionalAi({...args,resolvePlan:()=> 'community'}),'');assert.equal(await optionalAi({...args,consented:()=>false}),'');assert.equal(calls,0);
 assert.match(await optionalAi(args),/Document project setup/);assert.equal(calls,1);
 assert.match(await optionalAi({...args,prioritize:async()=>{throw Error('private');}}),/deterministic results preserved/);
 assert.equal(await optionalAi({...args,reserve:async()=>false}),'');
});

test('async entitlement outage or revocation before provider preserves deterministic analysis',async()=>{
 let provider=0,reads=0;const args={payload,key,inventory,admission:{plan:'professional'},consented:()=>true,reserve:async()=>true,prioritize:async()=>{provider++;return ['readme'];}};
 assert.match(await optionalAi({...args,resolvePlan:async()=>{throw Error('unavailable');}}),/deterministic results preserved/);
 assert.equal(await optionalAi({...args,resolvePlan:async()=>++reads===1?'professional':'community'}),'');
 assert.equal(provider,0);
});
