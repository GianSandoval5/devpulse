import test from 'node:test';
import assert from 'node:assert/strict';
import {createQuotaStore,quotaSummary} from '../src/quota.mjs';
import {jobFromPayload} from '../src/webhook.mjs';
import {analyzeRepository,reportRepository} from '../src/analyze.mjs';
const settings={project:'devpulse-mobile',database:'devpulse-jobs'};
const payload=(n=1,repo=2,install=1)=>({action:'opened',installation:{id:install},repository:{id:repo,owner:{login:'owner'},name:'repo'},pull_request:{number:n,head:{repo:{id:repo},sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)}}});
function mock(){
 const docs=new Map();let version=0;
 const request=async(url,method='GET',body)=>{
  if(method==='GET'){const d=docs.get(url.split('/documents/')[1]);return d?{status:200,data:structuredClone(d)}:{status:404};}
  assert.match(url,/documents:commit$/);
  for(const w of body.writes){const key=w.update.name.split('/documents/')[1],old=docs.get(key),p=w.currentDocument;if(p.exists===false&&old||p.updateTime&&old?.updateTime!==p.updateTime)return {status:412};}
  for(const w of body.writes)docs.set(w.update.name.split('/documents/')[1],{fields:structuredClone(w.update.fields),updateTime:String(++version)});
  return {status:200};
 };
 return {docs,request};
}
const reserve=(store,p)=>store(p,jobFromPayload(p).key);
test('concurrent duplicate reserves once, including month rollover',async()=>{
 let time=Date.UTC(2026,11,31);const m=mock(),s=createQuotaStore({request:m.request,settings,now:()=>time});
 const r=await Promise.all([reserve(s,payload()),reserve(s,payload())]);assert.equal(r.filter(x=>!x.reused).length,1);
 time=Date.UTC(2027,0,1);assert.equal((await reserve(s,payload())).month,'2026-12');assert.equal(m.docs.get('quotaUsage/2026-12_1').fields.analyses.integerValue,'1');assert.equal(m.docs.has('quotaUsage/2027-01_1'),false);
 assert.equal((await reserve(s,payload(2))).month,'2027-01');
});
test('repository and monthly admission limits are enforced',async()=>{
 const m=mock(),s=createQuotaStore({request:m.request,settings,now:()=>Date.UTC(2026,11,1)});
 await reserve(s,payload(1,2));await reserve(s,payload(2,3));
 assert.equal((await reserve(s,payload(3,4))).reason,'monthly-repository-limit');
 for(let n=3;n<=50;n++)assert.equal((await reserve(s,payload(n,2))).allowed,true);
 assert.equal((await reserve(s,payload(51,2))).reason,'monthly-analysis-limit');
 assert.equal(m.docs.get('quotaUsage/2026-12_1').fields.analyses.integerValue,'50');
 assert.equal((await reserve(s,payload(1,2,2))).allowed,true);
});
test('global cap is atomic across installations',async()=>{
 const m=mock(),s=createQuotaStore({request:m.request,settings,globalLimit:1});
 const r=await Promise.all([reserve(s,payload(1,2,1)),reserve(s,payload(1,2,2))]);
 assert.equal(r.filter(x=>x.allowed).length,1);assert.equal(r.find(x=>!x.allowed).reason,'service-capacity-limit');
});
test('storage failures never grant quota and failed commits do not increment counters',async()=>{
 const m=mock(),s=createQuotaStore({request:async(...a)=>a[1]==='POST'?{status:503}:m.request(...a),settings});
 await assert.rejects(reserve(s,payload()));assert.equal(m.docs.size,0);
 await assert.rejects(createQuotaStore({request:async()=>({status:403}),settings})(payload(),jobFromPayload(payload()).key));
});
test('untrusted payload plan cannot elevate community quota',async()=>{
 const m=mock(),s=createQuotaStore({request:m.request,settings});
 const p={...payload(),plan:'professional',verified:true};const r=await reserve(s,p);assert.equal(r.plan,'community');assert.equal(r.maxProjects,2);
 assert.match(quotaSummary({allowed:false,reason:'monthly-analysis-limit'}),/50 analysis/);
});
test('project cap preserves default browser limit and reports omitted projects',()=>{
 const files=Array.from({length:4},(_,i)=>['apps/a'+i+'/pubspec.yaml','apps/a'+i+'/lib/main.dart']).flat().map(path=>({type:'blob',path}));
 const r=analyzeRepository(files,{maxProjects:2});assert.equal(r.projects.length,2);assert.equal(r.omitted,2);assert.match(reportRepository(r),/2-project limit/);assert.equal(analyzeRepository(files).projects.length,4);
});

test('server-side Pro upgrade keeps usage, downgrade applies original Community limits',async()=>{
 const m=mock();let plan='community';
 const s=createQuotaStore({request:m.request,settings,now:()=>Date.UTC(2026,11,4),resolvePlan:()=>plan});
 await reserve(s,payload(1,2));await reserve(s,payload(2,3));
 plan='professional';const pro=await reserve(s,payload(3,4));assert.equal(pro.plan,'professional');assert.equal(pro.maxProjects,4);assert.equal(pro.remainingAnalyses,997);
 plan='community';assert.equal((await reserve(s,payload(4,4))).reason,'monthly-repository-limit');
 const r=await reserve(s,payload(3,4));assert.equal(r.reused,true);assert.equal(r.plan,'professional');assert.equal(r.maxProjects,4);
 assert.equal((await reserve(s,payload(5,2))).allowed,true);assert.equal(m.docs.get('quotaUsage/2026-12_1').fields.analyses.integerValue,'4');
});
test('professional quota remains bounded and cannot bypass service cap',async()=>{
 const m=mock(),s=createQuotaStore({request:m.request,settings,globalLimit:2,resolvePlan:()=> 'professional'});
 assert.equal((await reserve(s,payload(1))).remainingAnalyses,999);
 assert.equal((await reserve(s,payload(2))).remainingAnalyses,998);
 assert.equal((await reserve(s,payload(3))).reason,'service-capacity-limit');
 assert.match(quotaSummary({allowed:false,plan:'professional',reason:'monthly-analysis-limit'}),/1000 analysis/);
});
test('unknown server plan cannot grant usage',async()=>{
 const m=mock(),s=createQuotaStore({request:m.request,settings,resolvePlan:()=> 'unlimited'});
 await assert.rejects(reserve(s,payload()));assert.equal(m.docs.size,0);
});

test('async shared resolver controls admission and outage leaves counters untouched',async()=>{
 const m=mock();let plan='professional',fail=false;
 const s=createQuotaStore({request:m.request,settings,resolvePlan:async()=>{if(fail)throw Error('unavailable');return plan;}});
 assert.equal((await reserve(s,payload())).plan,'professional');
 plan='community';assert.equal((await reserve(s,payload(2))).plan,'community');
 fail=true;await assert.rejects(reserve(s,payload(3)));
 assert.equal([...m.docs.values()].filter(d=>d.fields.analyses).length,2);
 assert.equal((await reserve(s,payload())).reused,true);
});
