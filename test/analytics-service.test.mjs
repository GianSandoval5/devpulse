import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnalyticsService} from '../src/analytics-service.mjs';
const now=Date.UTC(2026,11,4),env={DEVPULSE_MODE:'analytics',DEVPULSE_PROJECT:'devpulse-mobile',DEVPULSE_ANALYTICS_OWNER:'1',DEVPULSE_ANALYTICS_GRANTS:JSON.stringify([{installation:'2',expiresAt:new Date(now+86400000).toISOString()}]),DEVPULSE_ANALYTICS_OPT_IN:'[["2","3"]]'};
const token='ghu_'+'a'.repeat(36),path='/internal/customer-analytics?installation=2&repository=3';
async function call(handler,url,method='GET',headers={authorization:'Bearer '+token}){
 const r={};await handler({url,method,headers},{writeHead:status=>r.status=status,end:body=>r.body=body});return r;
}
test('isolated read service cannot execute jobs or expose arbitrary paths',async()=>{
 let calls=0;const h=createAnalyticsService({env,now:()=>now,request:async()=>{calls++;throw Error('unexpected');}});
 assert.equal((await call(h,'/health')).status,200);
 for(const p of ['/internal/jobs','/webhook','/customer','/internal/customer-analytics/other'])assert.equal((await call(h,p,'POST')).status,404);
 assert.equal(calls,0);assert.throws(()=>createAnalyticsService({env:{...env,DEVPULSE_MODE:'worker'}}));
});
test('no reads without exact pair and unexpired independent read grant',async()=>{
 let calls=0;const github=async()=>{calls++;throw Error('unexpected');};
 const request=github;
 const h=createAnalyticsService({env,now:()=>now,github,request});
 assert.equal((await call(h,path.replace('repository=3','repository=4'))).status,403);
 assert.equal((await call(h,path.replace('installation=2','installation=9'))).status,403);
 const expired=createAnalyticsService({env,now:()=>now+86400000,github,request});
 assert.equal((await call(expired,path)).status,403);
 assert.equal(calls,0);
});
test('authorized private reader returns actual zero usage only after fresh GitHub authorization',async()=>{
 const github=async(p,t)=>{assert.equal(t,token);if(p==='/user')return {id:1};if(p.startsWith('/user/installations?'))return {installations:[{id:2,suspended_at:null,account:{id:1,type:'User'}}]};return {repositories:[{id:3,owner:{id:1,type:'User'}}]};};
 const request=async(url,method)=>url.endsWith(':runQuery')?{status:200,data:[]}:{status:404};
 const h=createAnalyticsService({env,now:()=>now,github,request});
 const r=await call(h,path);assert.equal(r.status,200);assert.equal(JSON.parse(r.body).analyses,0);
});

test('shared reader checks GitHub before entitlement and denies revocation before response',async()=>{
 const shared={...env,DEVPULSE_ANALYTICS_GRANTS:'',DEVPULSE_ENTITLEMENTS:'shared',DEVPULSE_ENTITLEMENTS_PROJECT:'separate-entitlements',DEVPULSE_ENTITLEMENTS_DATABASE:'subscriptions'};
 let reads=0,owner=9,entitlements=0,revoked=false;
 const github=async p=>p==='/user'?{id:owner}:p.startsWith('/user/installations?')?{installations:[{id:2,suspended_at:null,account:{id:1,type:'User'}}]}:{repositories:[{id:3,owner:{id:1,type:'User'}}]};
 const name='projects/separate-entitlements/databases/subscriptions/documents/entitlements/2';
 const request=async(url)=>{reads++;if(url.endsWith(name)){entitlements++;return {status:200,data:{name,fields:{installation:{stringValue:'2'},schemaVersion:{integerValue:'1'},source:{stringValue:'private-beta'},plan:{stringValue:'professional'},state:{stringValue:revoked||entitlements===2?'revoked':'active'},validUntil:{timestampValue:new Date(now+86400000).toISOString()}}}};}return url.endsWith(':runQuery')?{status:200,data:[]}:{status:404};};
 const h=createAnalyticsService({env:shared,now:()=>now,github,request});
 assert.equal((await call(h,path)).status,403);assert.equal(reads,0);
 owner=1;assert.equal((await call(h,path)).status,403);assert.equal(entitlements,2);
 revoked=true;const before=reads;assert.equal((await call(h,path)).status,403);assert.equal(reads,before+1);
});
