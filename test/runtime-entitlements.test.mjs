import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntimePlanResolver} from '../src/entitlements.mjs';
const settings={project:'devpulse-mobile',database:'devpulse-jobs'},now=Date.UTC(2026,11,10);
const env={DEVPULSE_MODE:'worker',DEVPULSE_QUOTAS:'community',DEVPULSE_ENTITLEMENTS:'shared',DEVPULSE_ENTITLEMENTS_PROJECT:'separate-entitlements',DEVPULSE_ENTITLEMENTS_DATABASE:'subscriptions'};
const grant=JSON.stringify([{installation:'2',expiresAt:new Date(now+86400000).toISOString()}]);
test('legacy default remains compatible and shared configuration cannot coexist with grants',()=>{
 assert.equal(createRuntimePlanResolver({env:{},settings,legacyGrants:grant})('2',now),'professional');
 for(const e of [{...env,DEVPULSE_ENTITLEMENTS_PROJECT:settings.project},{...env,DEVPULSE_ENTITLEMENTS_DATABASE:''},{...env,DEVPULSE_MODE:'queue'},{...env,DEVPULSE_QUOTAS:'off'},{...env,DEVPULSE_ENTITLEMENTS:'legacy'}])assert.throws(()=>createRuntimePlanResolver({env:e,settings,request:async()=>{}}));
 assert.throws(()=>createRuntimePlanResolver({env,settings,legacyGrants:grant,request:async()=>{}}));
});
test('both runtimes consult the same independent document and never fall back on failure',async()=>{
 const name='projects/separate-entitlements/databases/subscriptions/documents/entitlements/2';let state='active',status=200,calls=0;
 const request=async(url,method)=>{calls++;assert.equal(url,'https://firestore.googleapis.com/v1/'+name);assert.equal(method,'GET');return {status,data:{name,fields:{installation:{stringValue:'2'},schemaVersion:{integerValue:'1'},source:{stringValue:'private-beta'},plan:{stringValue:'professional'},state:{stringValue:state},validUntil:{timestampValue:new Date(now+86400000).toISOString()}}}};};
 const worker=createRuntimePlanResolver({env,settings,request,now:()=>now});
 const analytics=createRuntimePlanResolver({env:{...env,DEVPULSE_MODE:'analytics'},settings,request,now:()=>now});
 assert.equal(await worker('2'),'professional');assert.equal(await analytics('2'),'professional');
 state='revoked';assert.equal(await worker('2'),'community');assert.equal(await analytics('2'),'community');
 status=503;await assert.rejects(worker('2'));await assert.rejects(analytics('2'));assert.equal(calls,6);
});
