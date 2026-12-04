import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {appJwt,api} from './github.mjs';
import {createWebhookHandler} from './webhook.mjs';
import {createTelemetry} from './telemetry.mjs';
import {createQuotaStore,quotaSummary} from './quota.mjs';
import {createSubscriptionManager,planName} from './subscriptions.mjs';
import {aiConfig,createAiBudget,createAiPrioritizer,optionalAi} from './ai.mjs';
import {createHistoryStore,optionalHistory} from './history.mjs';
import {analyzeRepository,reportRepository,projectScope} from './analyze.mjs';
import {MAX_MANIFEST_BYTES,inspectDependencies} from './dependencies.mjs';
import {serveDashboard} from './dashboard.mjs';
import {parseCustomerConfig,createCustomer} from './customer.mjs';
import {analyticsOwner,createAnalyticsReader,createAnalyticsEndpoint,createAnalyticsClient} from './customer-analytics.mjs';
import {inspectReview} from './review.mjs';
import {config,cloudClient,createQueue,createJobStore,createWorker} from './cloud-jobs.mjs';
const {GITHUB_APP_ID,WEBHOOK_SECRET,GITHUB_PRIVATE_KEY_PATH,PORT='8080',DEVPULSE_MODE='sync'}=process.env;
if(!['sync','queue','worker'].includes(DEVPULSE_MODE))throw new Error('Invalid service mode');
if(DEVPULSE_MODE!=='worker'&&!WEBHOOK_SECRET)throw new Error('Missing webhook secret');
if(DEVPULSE_MODE!=='queue'&&(!GITHUB_APP_ID||!GITHUB_PRIVATE_KEY_PATH))throw new Error('Missing GitHub App configuration');
const key=DEVPULSE_MODE==='queue'?null:readFileSync(GITHUB_PRIVATE_KEY_PATH,'utf8');
async function handle(payload,jobKey){
  const started=Date.now();
  const {action,installation,repository,pull_request:pr}=payload;
  if(!['opened','reopened','synchronize'].includes(action)||!installation||!repository||!pr)return;
  // Installation may not have access to the head of a fork. Do not read or execute fork code.
  if(pr.head.repo?.id!==repository.id)return;
  const repo='/repos/'+encodeURIComponent(repository.owner.login)+'/'+encodeURIComponent(repository.name);
  const {token}=await api('/app/installations/'+installation.id+'/access_tokens',appJwt(GITHUB_APP_ID,key),{method:'POST',body:{repository_ids:[repository.id]},timeoutMs:3000,maxBytes:65536});
  // Best-effort cross-restart deduplication. A concurrent instance may still race.
  const checkName='DevPulse / Mobile hygiene';
  const existing=await api(repo+'/commits/'+pr.head.sha+'/check-runs?filter=all&per_page=100&app_id='+encodeURIComponent(GITHUB_APP_ID)+'&check_name='+encodeURIComponent(checkName),token,{timeoutMs:3000,maxBytes:4000000});
  if(existing.check_runs?.some(c=>c.external_id===jobKey&&c.name===checkName&&String(c.app?.id)===String(GITHUB_APP_ID)&&c.status==='completed'))return;
  const admission=reserveQuota?await reserveQuota(payload,jobKey):null;
  if(admission&&!admission.allowed){
    log({event:'quota_denied'});
    await api(repo+'/check-runs',token,{method:'POST',body:{name:checkName,external_id:jobKey,head_sha:pr.head.sha,status:'completed',conclusion:'neutral',output:{title:'DevPulse usage limit',summary:quotaSummary(admission)}},timeoutMs:3000,maxBytes:524288});
    return;
  }
  if(admission)log({event:admission.reused?'quota_reused':'quota_reserved'});
  const tree=await api(repo+'/git/trees/'+encodeURIComponent(pr.head.sha)+'?recursive=1',token,{timeoutMs:5000,maxBytes:16000000});
  let summary='Repository tree is truncated; no score generated.';
  let historyInventory=null,historyPriorities=[];
  if(!tree.truncated){
    const inventory=analyzeRepository(tree.tree,admission?{maxProjects:admission.maxProjects}:undefined);
    const scopes=new Set(inventory.boundaries);
    const manifestEntries=new Map(tree.tree.filter(e=>e.type==='blob'&&['100644','100755'].includes(e.mode)).map(e=>[e.path,e]));
    const compare=async()=>{
      if(!inventory.projects.length||!(/^[a-f0-9]{40}$/.test(pr.base?.sha||'')&&/^[a-f0-9]{40}$/.test(pr.head?.sha||'')))return null;
      try{
        const diff=await api(repo+'/compare/'+pr.base.sha+'...'+pr.head.sha+'?per_page=1',token,{timeoutMs:3000,maxBytes:1500000});
        return Array.isArray(diff.files)?diff.files:null;
      }catch{return null;}
    };
    // At most four bounded manifest requests and one immutable comparison, concurrently.
    const [,changes]=await Promise.all([Promise.all(inventory.projects.map(async({root,result})=>{
      const manifest=result.framework==='Flutter candidate'?'pubspec.yaml':'package.json';
      const path=root==='.'?manifest:root+'/'+manifest;
      const entry=manifestEntries.get(path);
      result.dependencies={status:'not-provided',manifest};
      if(entry&&Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=MAX_MANIFEST_BYTES&&/^[a-f0-9]{40}$/.test(entry.sha)){
        try{
          const blob=await api(repo+'/git/blobs/'+entry.sha,token,{timeoutMs:3000,maxBytes:MAX_MANIFEST_BYTES*2+4096});
          if(blob.encoding!=='base64'||typeof blob.content!=='string'||blob.content.length>MAX_MANIFEST_BYTES*2)throw Error('Invalid manifest blob');
          const bytes=Buffer.from(blob.content,'base64');
          result.dependencies=bytes.length>MAX_MANIFEST_BYTES?{status:'too-large',manifest}:inspectDependencies(result.framework,new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        }catch{result.dependencies={status:'unavailable',manifest};}
      }else if(entry)result.dependencies={status:'too-large',manifest};
    })),compare()]);
    for(const {root,result} of inventory.projects){
      result.review={status:'unavailable'};
      if(changes){
        const scope=root==='.'?'':root;
        const local=changes.filter(f=>f&&typeof f.filename==='string'&&projectScope(f.filename,scopes)===scope).map(f=>({...f,filename:scope?f.filename.slice(scope.length+1):f.filename}));
        result.review=inspectReview(local);
        if(changes.length>=300&&result.review.status==='analyzed')result.review.status='partial';
      }
    }
    summary=reportRepository(inventory);
    historyInventory=inventory;
    if(aiEnabled)summary+=await optionalAi({payload,key:jobKey,admission,inventory,consented,resolvePlan,reserve:reserveAi,prioritize:async signals=>{const ids=await prioritize(signals);historyPriorities=ids;return ids;},log,started});
  }
  if(admission)summary+='\n\n'+planName(admission.plan)+' usage: one reserved job for '+admission.month+' (UTC). Retries reuse the reservation.';
  const published=await api(repo+'/check-runs',token,{method:'POST',body:{name:checkName,external_id:jobKey,head_sha:pr.head.sha,status:'completed',conclusion:'neutral',output:{title:'Mobile repository hygiene',summary}},timeoutMs:3000,maxBytes:524288});
  if(historyEnabled)await optionalHistory({payload,key:jobKey,inventory:historyInventory,priorities:historyPriorities,checkId:published.id,admission,consented:historyConsent,resolvePlan,store:saveHistory,log,started});
}
const log=createTelemetry({mode:DEVPULSE_MODE});
const settings=DEVPULSE_MODE==='sync'?null:config(process.env);
const request=DEVPULSE_MODE==='sync'?null:cloudClient();
const quotaMode=process.env.DEVPULSE_QUOTAS||'off';
if(!['off','community'].includes(quotaMode)||quotaMode!=='off'&&DEVPULSE_MODE!=='worker')throw Error('Invalid quota mode');
const grants=process.env.DEVPULSE_PRIVATE_PRO_GRANTS||'';
if(grants&&(DEVPULSE_MODE!=='worker'||quotaMode!=='community'))throw Error('Private grants require worker quota enforcement');
const resolvePlan=createSubscriptionManager(grants);
const reserveQuota=quotaMode==='community'?createQuotaStore({request,settings,resolvePlan}):null;
const aiMode=process.env.DEVPULSE_AI||'off';
if(!['off','signals'].includes(aiMode)||aiMode==='signals'&&(DEVPULSE_MODE!=='worker'||quotaMode!=='community'))throw Error('Invalid AI mode');
const aiEnabled=aiMode==='signals';
const consented=aiConfig(process.env.DEVPULSE_AI_OPT_IN||'');
const reserveAi=aiEnabled?createAiBudget({request,settings}):null;
const prioritize=aiEnabled?createAiPrioritizer({request,settings}):null;
const historyMode=process.env.DEVPULSE_HISTORY||'off';
if(!['off','metrics'].includes(historyMode)||historyMode==='metrics'&&(DEVPULSE_MODE!=='worker'||quotaMode!=='community'))throw Error('Invalid history mode');
const historyEnabled=historyMode==='metrics';
const historyConsent=aiConfig(process.env.DEVPULSE_HISTORY_OPT_IN||'');
const saveHistory=historyEnabled?createHistoryStore({request,settings}):null;
const customerConfig=parseCustomerConfig(process.env);
const analyticsMode=process.env.DEVPULSE_CUSTOMER_ANALYTICS||'off';
if(!['off','private'].includes(analyticsMode)||analyticsMode==='private'&&(!customerConfig||DEVPULSE_MODE!=='queue'))throw Error('Invalid customer analytics mode');
const owner=analyticsOwner(process.env);
const analyticsEndpoint=createAnalyticsEndpoint({reader:owner?createAnalyticsReader({request,settings,owner,resolvePlan,consented:(i,r)=>historyEnabled&&historyConsent(i,r)}):null});
const customer=createCustomer({config:customerConfig,analytics:analyticsMode==='private'?createAnalyticsClient({workerUrl:process.env.DEVPULSE_WORKER_URL}):null});
let listener;
if(DEVPULSE_MODE==='worker'){
  const worker=createWorker({store:createJobStore({request,settings}),handle,log});
  listener=async(req,res)=>{if(await analyticsEndpoint(req,res))return;await worker(req,res);};
}else{
  const processJob=DEVPULSE_MODE==='queue'?createQueue({request,settings,workerUrl:process.env.DEVPULSE_WORKER_URL,invoker:process.env.DEVPULSE_TASK_INVOKER,log}):handle;
  const webhook=createWebhookHandler({secret:WEBHOOK_SECRET,handle:processJob,log});
  listener=async(req,res)=>{
    if(await customer(req,res))return;
    if(serveDashboard(req,res))return;
    if(req.method==='GET'&&req.url==='/health'){
      res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});return res.end('ok');
    }
    await webhook(req,res);
  };
}
createServer({requestTimeout:10000,headersTimeout:5000,connectionsCheckingInterval:1000,maxHeaderSize:16384},listener).listen(Number(PORT),'0.0.0.0');
