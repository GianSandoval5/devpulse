import {createSubscriptionManager} from './subscriptions.mjs';
// Shared private-beta entitlement reader. No billing or writes.
// Only trusted operator-provisioned documents may grant benefits.
const validId=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DAY=86400000;
const community=()=>({plan:'community',source:'default',validUntil:null});
function parseTime(value){
 if(typeof value!=='string'||!iso.test(value))throw Error('Invalid entitlement timestamp');
 const n=Date.parse(value);
 if(!Number.isFinite(n)||new Date(n).toISOString()!==value)throw Error('Invalid entitlement timestamp');
 return n;
}
export function decodeEntitlement(doc,{installation,documentName,now}){
 if(!validId(installation)||!Number.isFinite(now))throw Error('Invalid entitlement lookup');
 const f=doc?.fields;
 if(doc?.name!==documentName||f?.installation?.stringValue!==installation||f?.schemaVersion?.integerValue!=='1'||f?.source?.stringValue!=='private-beta'||!['active','revoked'].includes(f?.state?.stringValue)||f?.plan?.stringValue!=='professional')throw Error('Invalid entitlement document');
 const expiry=parseTime(f.validUntil?.timestampValue);
 if(f.state.stringValue==='revoked'||expiry<=now||expiry>now+30*DAY)return community();
 return {plan:'professional',source:'private-beta',validUntil:expiry};
}
export function createEntitlementReader({request,settings,now=Date.now}){
 if(typeof request!=='function'||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(settings?.project||'')||!/^[a-zA-Z0-9_-]{1,100}$/.test(settings?.database||''))throw Error('Invalid entitlement reader configuration');
 const base='projects/'+settings.project+'/databases/'+settings.database+'/documents/entitlements/';
 return async installation=>{
  if(!validId(installation))throw Error('Invalid entitlement installation');
  const documentName=base+installation;
  const r=await request('https://firestore.googleapis.com/v1/'+documentName,'GET',undefined,{timeoutMs:4000,maxBytes:16384});
  if(r.status===404)return community();
  if(r.status!==200)throw Error('Entitlement lookup unavailable');
  // Use time after the network response; never reuse stale elevated access.
  return decodeEntitlement(r.data,{installation,documentName,now:now()});
 };
}

export function createRuntimePlanResolver({env,settings,request,legacyGrants='',now=Date.now}){
 const mode=env.DEVPULSE_ENTITLEMENTS||'legacy';
 if(!['legacy','shared'].includes(mode))throw Error('Invalid entitlement mode');
 if(mode==='legacy'){
  if(env.DEVPULSE_ENTITLEMENTS_PROJECT||env.DEVPULSE_ENTITLEMENTS_DATABASE)throw Error('Unexpected shared entitlement configuration');
  return createSubscriptionManager(legacyGrants);
 }
 if(!['worker','analytics'].includes(env.DEVPULSE_MODE)||env.DEVPULSE_MODE==='worker'&&env.DEVPULSE_QUOTAS!=='community'||legacyGrants)throw Error('Shared entitlements require isolated runtime without legacy grants');
 const project=env.DEVPULSE_ENTITLEMENTS_PROJECT,database=env.DEVPULSE_ENTITLEMENTS_DATABASE;
 if(!settings||!project||project===settings.project||!database||database==='(default)')throw Error('Separate entitlement project and named database required');
 const reader=createEntitlementReader({request,settings:{project,database},now});
 return async installation=>(await reader(installation)).plan;
}
