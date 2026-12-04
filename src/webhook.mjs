import {validSignature} from './github.mjs';
import {createHash} from 'node:crypto';
const actions=new Set(['opened','reopened','synchronize']);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const owner=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/.test(x);
const repoName=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(x)&&x!=='.'&&x!=='..';
export function jobFromPayload(p){
 if(!p||typeof p!=='object'||Array.isArray(p))return {kind:'invalid'};
 if(!actions.has(p.action))return {kind:'ignored'};
 const {installation,repository,pull_request:pr}=p;
 if(!id(installation?.id)||!id(repository?.id)||!owner(repository?.owner?.login)||!repoName(repository?.name)||!id(pr?.number)||!id(pr?.head?.repo?.id)||!sha(pr?.head?.sha)||!sha(pr?.base?.sha))return {kind:'invalid'};
 if(pr.head.repo.id!==repository.id)return {kind:'ignored'};
 const key=createHash('sha256').update([installation.id,repository.id,pr.number,pr.base.sha,pr.head.sha].join(':')).digest('hex');
 return {kind:'job',key,payload:p};
}
// Per-instance admission and duplicate suppression. Not durable or distributed.
export function createGuard({maxActive=2,maxCompleted=1024,ttlMs=600000,now=Date.now}={}){
 const active=new Set(),completed=new Map();
 return {
  begin(key){
   const time=now();
   for(const [k,until] of completed){if(until<=time)completed.delete(k);}
   if(completed.has(key))return 'completed';
   if(active.has(key))return 'busy';
   if(active.size>=maxActive)return 'busy';
   active.add(key);return 'accepted';
  },
  end(key,success){
   if(!active.delete(key))return;
   if(success){completed.set(key,now()+ttlMs);while(completed.size>maxCompleted)completed.delete(completed.keys().next().value);}
  }
 };
}
export function createWebhookHandler({secret,handle,guard=createGuard(),maxBody=2000000,maxReading=8,log=()=>{}}){
 let reading=0;
 return async(req,res)=>{
  const finish=(code,msg,extra={})=>{res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra});res.end(msg);};
  if(req.method!=='POST'||req.url!=='/webhook')return finish(404,'Not found');
  if(reading>=maxReading)return finish(503,'Busy',{'Retry-After':'30','Connection':'close'});
  const length=req.headers['content-length'];
  if(length!==undefined&&(!/^\d+$/.test(length)||Number(length)>maxBody))return finish(413,'Payload too large',{'Connection':'close'});
  if(typeof req.headers['x-hub-signature-256']!=='string')return finish(401,'Invalid signature',{'Connection':'close'});
  let raw;
  reading++;
  try{
   const chunks=[];let size=0;
   for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>maxBody)return finish(413,'Payload too large',{'Connection':'close'});
    chunks.push(chunk);
   }
   raw=Buffer.concat(chunks);
  }catch{if(!res.destroyed&&!res.headersSent)finish(400,'Invalid body',{'Connection':'close'});return;}
  finally{reading--;}
  if(!validSignature(raw,req.headers['x-hub-signature-256'],secret))return finish(401,'Invalid signature');
  if(req.headers['x-github-event']!=='pull_request')return finish(200,'Ignored');
  let payload;
  try{payload=JSON.parse(raw.toString('utf8'));}catch{return finish(400,'Invalid payload');}
  const job=jobFromPayload(payload);
  if(job.kind==='invalid')return finish(400,'Invalid payload');
  if(job.kind==='ignored')return finish(200,'Ignored');
  const decision=guard.begin(job.key);
  if(decision==='completed'){log({event:'webhook_duplicate_completed'});return finish(200,'Already processed');}
  if(decision==='busy'){log({event:'webhook_busy'});return finish(503,'Busy',{'Retry-After':'30'});}
  let success=false;const start=Date.now();
  try{
   await handle(job.payload,job.key);success=true;
   log({event:'webhook_completed',durationMs:Date.now()-start});
   return finish(200,'ok');
  }catch{
   log({event:'webhook_failed',durationMs:Date.now()-start});
   if(!res.headersSent&&!res.destroyed)return finish(500,'Processing failed');
  }finally{guard.end(job.key,success);}
 };
}
