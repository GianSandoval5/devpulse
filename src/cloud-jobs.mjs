import {jobFromPayload} from './webhook.mjs';
const keyPattern=/^[a-f0-9]{64}$/;
const projectPattern=/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const resourcePattern=/^[a-zA-Z0-9_-]{1,100}$/;
export function minimalJob(payload,key){
 const checked=jobFromPayload(payload);
 if(checked.kind!=='job'||checked.key!==key)throw Error('Invalid job');
 const {action,installation,repository,pull_request:pr}=payload;
 return {key,payload:{action,installation:{id:installation.id},repository:{id:repository.id,owner:{login:repository.owner.login},name:repository.name},pull_request:{number:pr.number,head:{repo:{id:pr.head.repo.id},sha:pr.head.sha},base:{sha:pr.base.sha}}}};
}
export function config(env){
 const project=env.DEVPULSE_PROJECT,region=env.DEVPULSE_REGION||'us-east1',queue=env.DEVPULSE_QUEUE||'devpulse-analysis',database=env.DEVPULSE_DATABASE||'devpulse-jobs';
 if(!projectPattern.test(project||'')||![region,queue,database].every(x=>resourcePattern.test(x)))throw Error('Invalid cloud job configuration');
 return {project,region,queue,database};
}
export function cloudClient({fetcher=fetch,now=Date.now}={}){
 let cache=null;
 async function token(){
  if(cache&&cache.expires>now()+60000)return cache.value;
  const r=await fetcher('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'},redirect:'error',signal:AbortSignal.timeout(2000)});
  if(!r.ok)throw Error('Cloud identity unavailable');
  const t=await r.json();
  if(typeof t.access_token!=='string'||!Number.isFinite(t.expires_in))throw Error('Invalid cloud identity');
  cache={value:t.access_token,expires:now()+1000*t.expires_in};return cache.value;
 }
 return async(url,method='GET',body,{timeoutMs=4000,maxBytes=undefined}={})=>{
  const bearer=await token();
  const r=await fetcher(url,{method,headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
  if(!r.ok)return {status:r.status};
  if(r.status===204)return {status:r.status,data:null};
  if(maxBytes===undefined)return {status:r.status,data:await r.json()};
  const reader=r.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('Cloud response exceeds limit');}chunks.push(value);}}
  finally{reader.releaseLock();}
  return {status:r.status,data:JSON.parse(Buffer.concat(chunks).toString('utf8'))};
 };
}
export function createQueue({request,settings,workerUrl,invoker,log=()=>{}}){
 const target=new URL(workerUrl);
 if(target.protocol!=='https:'||!target.hostname.endsWith('.run.app')||target.pathname!=='/'||target.username||target.password||target.port||target.search||target.hash)throw Error('Invalid worker URL');
 if(!/^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(invoker||'')||!invoker.endsWith('@'+settings.project+'.iam.gserviceaccount.com'))throw Error('Invalid task identity');
 const parent='projects/'+settings.project+'/locations/'+settings.region+'/queues/'+settings.queue;
 return async(payload,key)=>{
  const job=minimalJob(payload,key);
  // Auto-generated task IDs allow legitimate redelivery after retry exhaustion.
  // Distributed duplicate suppression is the worker's responsibility.
  const body={task:{dispatchDeadline:'60s',httpRequest:{httpMethod:'POST',url:target.origin+'/internal/jobs',headers:{'Content-Type':'application/json'},oidcToken:{serviceAccountEmail:invoker,audience:target.origin},body:Buffer.from(JSON.stringify(job)).toString('base64')}}};
  const start=Date.now();
  try{
   const r=await request('https://cloudtasks.googleapis.com/v2/'+parent+'/tasks','POST',body);
   if(r.status<200||r.status>=300)throw Error('Queue acceptance failed');
   log({event:'queue_accepted',durationMs:Date.now()-start});
  }catch(err){log({event:'queue_failed',durationMs:Date.now()-start});throw err;}
 };
}
const asString=v=>({stringValue:v});
const asTime=v=>({timestampValue:new Date(v).toISOString()});
export function createJobStore({request,settings,now=Date.now,leaseMs=180000,retentionMs=7*86400000}){
 const root='https://firestore.googleapis.com/v1/projects/'+settings.project+'/databases/'+settings.database+'/documents/jobs/';
 const success=r=>r.status>=200&&r.status<300;
 const conflict=r=>[409,412].includes(r.status)||r.status===400;
 function url(key){if(!keyPattern.test(key))throw Error('Invalid job key');return root+key;}
 async function patch(path,precondition,fields){
  return request(path+'?'+new URLSearchParams(precondition),'PATCH',{fields});
 }
 return {
  async claim(key){
   const path=url(key),r=await request(path),time=now();
   if(r.status!==404&&!success(r))throw Error('Job lookup failed');
   const doc=r.data;
   if(doc?.fields?.state?.stringValue==='completed')return {state:'completed'};
   if(doc?.fields?.state?.stringValue==='running'&&Date.parse(doc.fields.leaseUntil?.timestampValue)>time)return {state:'busy'};
   const precondition=r.status===404?{'currentDocument.exists':'false'}:{'currentDocument.updateTime':doc.updateTime};
   if(r.status!==404&&!doc.updateTime)throw Error('Job version unavailable');
   const write=await patch(path,precondition,{state:asString('running'),leaseUntil:asTime(time+leaseMs),expiresAt:asTime(time+retentionMs)});
   if(conflict(write))return {state:'busy'};
   if(!success(write)||!write.data?.updateTime)throw Error('Job claim failed');
   return {state:'claimed',version:write.data.updateTime};
  },
  async finish(key,version,done){
   if(typeof version!=='string'||!version)throw Error('Missing lease version');
   const time=now();
   const r=await patch(url(key),{'currentDocument.updateTime':version},{state:asString(done?'completed':'retryable'),leaseUntil:asTime(time),expiresAt:asTime(time+retentionMs)});
   if(!success(r))throw Error('Job completion conflict');
  }
 };
}
export function createWorker({store,handle,log=()=>{},maxBody=8192}){
 return async(req,res)=>{
  const finish=(code,msg)=>{res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(msg);};
  if(req.method==='GET'&&req.url==='/health')return finish(200,'ok');
  if(req.method!=='POST'||req.url!=='/internal/jobs')return finish(404,'Not found');
  const start=Date.now();let stage='request';
  // This handler MUST be deployed only on a separate IAM-protected Cloud Run service.
  // Task headers are not authentication. Cloud Run authenticates the invoker before this code.
  try{
   const chunks=[];let bytes=0;
   for await(const chunk of req.iterator({destroyOnReturn:false})){
    bytes+=chunk.length;if(bytes>maxBody){log({event:'worker_invalid'});return finish(413,'Payload too large');}chunks.push(chunk);
   }
   let job;
   try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));job=minimalJob(value.payload,value.key);}catch{log({event:'worker_invalid'});return finish(400,'Invalid job');}
   stage='claim';const claim=await store.claim(job.key);
   if(claim.state==='completed'){log({event:'worker_duplicate',durationMs:Date.now()-start});return finish(200,'Already processed');}
   if(claim.state!=='claimed'){log({event:'worker_busy',durationMs:Date.now()-start});return finish(503,'Lease busy');}
   stage='analysis';try{await handle(job.payload,job.key);}
   catch{await store.finish(job.key,claim.version,false);throw Error('Analysis failed');}
   // If the Check succeeded but this write fails, retry reconciles the Check via external_id.
   stage='persist';await store.finish(job.key,claim.version,true);
   log({event:'worker_completed',durationMs:Date.now()-start});return finish(200,'ok');
  }catch{log({event:'worker_failed',stage,durationMs:Date.now()-start});if(!res.headersSent&&!res.destroyed)return finish(503,'Retry later');}
 };
}
