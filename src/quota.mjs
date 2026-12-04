import {jobFromPayload} from './webhook.mjs';
import {PLANS,utcMonth,decideAdmission} from './plans.mjs';
const DAY=86400000;
const string=stringValue=>({stringValue});
const integer=n=>({integerValue:String(n)});
const timestamp=n=>({timestampValue:new Date(n).toISOString()});
const ok=r=>r.status>=200&&r.status<300;
function number(v){if(!/^\d+$/.test(v?.integerValue??''))throw Error('Invalid quota counter');const n=Number(v.integerValue);if(!Number.isSafeInteger(n))throw Error('Invalid quota counter');return n;}
// All admitted jobs atomically increment installation and global counters with a stable reservation.
// Only the private worker may call this; paid entitlements are deliberately not wired.
export function createQuotaStore({request,settings,now=Date.now,globalLimit=5000}){
 if(!Number.isSafeInteger(globalLimit)||globalLimit<1)throw Error('Invalid global limit');
 const db='projects/'+settings.project+'/databases/'+settings.database;
 const root='https://firestore.googleapis.com/v1/'+db+'/documents';
 async function get(path){
  const r=await request(root+'/'+path);
  if(r.status===404)return null;
  if(!ok(r)||typeof r.data?.updateTime!=='string'||!r.data.fields)throw Error('Quota lookup failed');
  return r.data;
 }
 function write(path,prior,fields){
  return {update:{name:db+'/documents/'+path,fields},currentDocument:prior?{updateTime:prior.updateTime}:{exists:false}};
 }
 return async(payload,key)=>{
  const job=jobFromPayload(payload);
  if(job.kind!=='job'||job.key!==key)throw Error('Invalid quota job');
  const install=String(payload.installation.id),repo=String(payload.repository.id),time=now(),month=utcMonth(time);
  const expiry=timestamp(time+90*DAY);
  const reservation='quotaReservations/'+key;
  const usage='quotaUsage/'+month+'_'+install;
  const global='quotaGlobal/'+month;
  for(let attempt=0;attempt<3;attempt++){
   const saved=await get(reservation);
   if(saved){
    const s=saved.fields;
    if(s.installation?.stringValue!==install||s.repository?.stringValue!==repo||s.plan?.stringValue!=='community'||! /^\d{4}-\d{2}$/.test(s.month?.stringValue??''))throw Error('Invalid quota reservation');
    return {allowed:true,plan:'community',month:s.month.stringValue,maxProjects:PLANS.community.maxProjects,reused:true};
   }
   const [u,g]=await Promise.all([get(usage),get(global)]);
   const analyses=u?number(u.fields.analyses):0;
   const total=g?number(g.fields.analyses):0;
   const values=u?.fields.repositories?.arrayValue;
   if(u&&(!values||typeof values!=='object'||(values.values!==undefined&&!Array.isArray(values.values))))throw Error('Invalid repository counter');
   const repos=(values?.values??[]).map(x=>x.stringValue);
   if(repos.some(x=>typeof x!=='string'||!/^[1-9]\d*$/.test(x))||new Set(repos).size!==repos.length||repos.length>PLANS.community.monthlyRepositories)throw Error('Invalid repository counter');
   const decision=decideAdmission({plan:'community',analyses,repositoryCount:repos.length,repositorySeen:repos.includes(repo)});
   if(!decision.allowed||total>=globalLimit){
    // Another attempt could have committed this same job after our initial read.
    if(await get(reservation))continue;
    return {allowed:false,plan:'community',month,reason:!decision.allowed?decision.reason:'service-capacity-limit'};
   }
   const nextRepos=repos.includes(repo)?repos:[...repos,repo];
   const writes=[
    write(usage,u,{analyses:integer(analyses+1),repositories:{arrayValue:{values:nextRepos.map(string)}},expiresAt:expiry}),
    write(global,g,{analyses:integer(total+1),expiresAt:expiry}),
    write(reservation,null,{installation:string(install),repository:string(repo),plan:string('community'),month:string(month),expiresAt:expiry})
   ];
   const result=await request(root+':commit','POST',{writes});
   if(ok(result))return {...decision,plan:'community',month,reused:false};
   // REST failed precondition may be 400; bounded rereads never grant access on failure.
   if(![400,409,412].includes(result.status))throw Error('Quota commit failed');
  }
  throw Error('Quota contention');
 };
}
export function quotaSummary(result){
 if(result.allowed)return '';
 const reasons={'monthly-analysis-limit':'50 analysis jobs per UTC calendar month reached.','monthly-repository-limit':'Two distinct repositories per UTC calendar month reached.','service-capacity-limit':'Private beta service-wide capacity reached.'};
 return '## DevPulse Community — analysis not performed\n\n'+(reasons[result.reason]||'Usage limit reached.')+'\n\nNo additional charge. A new eligible PR revision can be analyzed in a later UTC month. Browser-local analysis remains available. Professional billing is not active.';
}
