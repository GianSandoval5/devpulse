import {analyticsOwner,createAnalyticsReader,createAnalyticsEndpoint} from './customer-analytics.mjs';
import {createRuntimePlanResolver} from './entitlements.mjs';
import {aiConfig} from './ai.mjs';
import {config,cloudClient} from './cloud-jobs.mjs';

// Dedicated read-only process. No job handler, signing key, OAuth secret or webhook.
export function createAnalyticsService({env,request,github,now=Date.now}){
 if(env.DEVPULSE_MODE!=='analytics')throw Error('Invalid analytics service mode');
 const owner=analyticsOwner(env);
 if(!owner)throw Error('Missing analytics owner');
 const settings=config(env);
 // Independent temporary authorization to VIEW historical metrics, not a worker entitlement.
 const client=request??cloudClient();
 const shared=env.DEVPULSE_ENTITLEMENTS==='shared';
 const resolvePlan=createRuntimePlanResolver({env,settings,request:client,legacyGrants:env.DEVPULSE_ANALYTICS_GRANTS||'',now});
 const consented=aiConfig(env.DEVPULSE_ANALYTICS_OPT_IN||'');
 const read=createAnalyticsReader({request:client,settings,owner,resolvePlan,consented,requireProfessional:shared,github,now});
 const endpoint=createAnalyticsEndpoint({reader:async args=>{
  if(typeof args.installation!=='string'||!/^[1-9]\d{0,15}$/.test(args.installation)||!Number.isSafeInteger(Number(args.installation))||
     typeof args.repository!=='string'||!/^[1-9]\d{0,15}$/.test(args.repository)||!Number.isSafeInteger(Number(args.repository)))return null;
  if(!consented(Number(args.installation),Number(args.repository)))return null;
  if(!shared&&await resolvePlan(args.installation,now())!=='professional')return null;
  const data=await read(args);
  // Recheck expiry before returning any metrics after remote reads.
  return data&&data.plan==='professional'&&await resolvePlan(args.installation,now())==='professional'?data:null;
 }});
 return async(req,res)=>{
  if(req.method==='GET'&&req.url==='/health'){
   res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});return res.end('ok');
  }
  if(req.url?.startsWith('/internal/customer-analytics?')||req.url==='/internal/customer-analytics'){
   if(await endpoint(req,res))return;
  }
  res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end('Not found');
 };
}
