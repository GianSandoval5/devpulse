import {createHash} from 'node:crypto';
import {jobFromPayload} from './webhook.mjs';
const DAY=86400000;
const count=n=>Number.isSafeInteger(n)&&n>=0?Math.min(n,100000):null;
const status=(s,allowed)=>allowed.includes(s)?s:'unavailable';
const ids=['readme','lockfile','tests','ci','static-analysis','architecture','dependencies','review'];
const architectureIds=['clean','features','mvvm','layers','state','di'];
const str=stringValue=>({stringValue});
const num=n=>n===null?{nullValue:null}:{integerValue:String(n)};
const bool=booleanValue=>({booleanValue});
const stamp=n=>({timestampValue:new Date(n).toISOString()});
const array=values=>({arrayValue:{values}});
const map=fields=>({mapValue:{fields}});
export function historySnapshot({payload,key,inventory,priorities=[],checkId,now=Date.now()}){
 const job=jobFromPayload(payload);
 if(job.kind!=='job'||job.key!==key||!Number.isSafeInteger(checkId)||checkId<1||!Number.isFinite(now))throw Error('Invalid history identity');
 const installation=String(payload.installation.id),repository=String(payload.repository.id);
 if(!Array.isArray(inventory?.projects)||!inventory.projects.length||inventory.projects.length>4)throw Error('Invalid history inventory');
 const projects=inventory.projects.map(({root,result:r})=>{
  if(typeof root!=='string'||!['Flutter candidate','React Native candidate'].includes(r.framework)||![0,20,40,60,80,100].includes(r.score))throw Error('Invalid history project');
  // A scoped pseudonymous key, not an anonymous identifier. Never persist a raw root path.
  const projectKey=createHash('sha256').update(JSON.stringify([installation,repository,root])).digest('hex');
  return map({projectKey:str(projectKey),framework:str(r.framework==='Flutter candidate'?'flutter':'react-native'),score:num(r.score),
   signals:array(['README','Lockfile','Test files','GitHub Actions workflow','Static analysis configuration'].map(label=>bool(r.diagnostics?.some(d=>d.label===label&&d.ok===true)??false))),
   architecture:array(architectureIds.map(id=>bool(r.architecture?.signals?.some(s=>s.id===id&&s.detected===true)??false))),
   dependencyStatus:str(status(r.dependencies?.status,['analyzed','partial','not-provided','too-large'])),
   dependencyDeclarations:num(count(r.dependencies?.total)),dependencySignals:num(count(r.dependencies?.findings?.length)),
   reviewStatus:str(status(r.review?.status,['analyzed','partial'])),reviewSignals:num(count(r.review?.findings?.length))});
 });
 if(!Array.isArray(priorities)||priorities.length>3||new Set(priorities).size!==priorities.length||priorities.some(x=>!ids.includes(x)))throw Error('Invalid history AI categories');
 return {id:installation+'_'+repository+'_'+key,fields:{schemaVersion:num(1),scoreVersion:num(1),installation:str(installation),repository:str(repository),jobKey:str(key),
  pullRequest:num(payload.pull_request.number),headSha:str(payload.pull_request.head.sha),checkId:num(checkId),recordedAt:stamp(now),expiresAt:stamp(now+90*DAY),
  omitted:num(count(inventory.omitted)),ambiguous:num(count(inventory.ambiguous)),projects:array(projects),aiPriorities:array(priorities.map(str))}};
}
export function createHistoryStore({request,settings,now=Date.now}){
 const db='projects/'+settings.project+'/databases/'+settings.database;
 const root='https://firestore.googleapis.com/v1/'+db+'/documents/analysisHistory/';
 return async args=>{
  const record=historySnapshot({...args,now:now()});
  // Create-only; duplicate jobs never overwrite existing history.
  const url=root+record.id;
  const r=await request(url+'?currentDocument.exists=false','PATCH',{fields:record.fields});
  if(r.status===200)return 'created';
  if(![400,409,412].includes(r.status))throw Error('History write failed');
  const existing=await request(url);
  const fields=existing.data?.fields;
  if(existing.status===200&&['installation','repository','jobKey'].every(k=>fields?.[k]?.stringValue===record.fields[k].stringValue))return 'existing';
  throw Error('History conflict');
 };
}
export async function optionalHistory({payload,key,inventory,priorities,checkId,admission,consented,resolvePlan,store,log=()=>{},now=Date.now,started=now()}){
 if(admission?.plan!=='professional'||!inventory?.projects?.length||now()-started>42000)return;
 if(!consented(payload.installation.id,payload.repository.id))return;
 try{if(await resolvePlan(String(payload.installation.id),now())!=='professional'||now()-started>42000)return;const result=await store({payload,key,inventory,priorities,checkId});log({event:result==='created'?'history_saved':'history_duplicate'});}
 catch{log({event:'history_failed'});}
}
