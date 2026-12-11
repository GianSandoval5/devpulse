import test from 'node:test';
import assert from 'node:assert/strict';
import {createEntitlementReader} from '../src/entitlements.mjs';
const now=Date.UTC(2026,11,10),day=86400000,settings={project:'devpulse-mobile',database:'devpulse-jobs'};
const name='projects/devpulse-mobile/databases/devpulse-jobs/documents/entitlements/2';
const S=stringValue=>({stringValue});
function record({state='active',expires=now+day,installation='2',source='private-beta',plan='professional'}={}){
 return {name,fields:{installation:S(installation),schemaVersion:{integerValue:'1'},source:S(source),state:S(state),plan:S(plan),validUntil:{timestampValue:new Date(expires).toISOString()}}};
}
const reader=(data,status=200)=>createEntitlementReader({settings,now:()=>now,request:async()=>({status,data})});
test('trusted active grant resolves Professional and exact document is read',async()=>{
 const read=createEntitlementReader({settings,now:()=>now,request:async(url,method,body,options)=>{assert.equal(url,'https://firestore.googleapis.com/v1/'+name);assert.equal(method,'GET');assert.equal(body,undefined);assert.equal(options.maxBytes,16384);return {status:200,data:record()};}});
 assert.deepEqual(await read('2'),{plan:'professional',source:'private-beta',validUntil:now+day});
});
test('missing, expired, revoked and excessive-duration grants do not elevate access',async()=>{
 const expected={plan:'community',source:'default',validUntil:null};
 assert.deepEqual(await reader(null,404)('2'),expected);
 for(const opts of [{state:'revoked'},{expires:now},{expires:now-1},{expires:now+31*day}])assert.deepEqual(await reader(record(opts))('2'),expected);
});
test('foreign installation, name, schema or source is rejected',async()=>{
 for(const d of [record({installation:'9'}),{...record(),name:name+'9'},record({source:'marketplace'}),record({plan:'enterprise'}),{...record(),fields:{...record().fields,schemaVersion:{integerValue:'2'}}}])await assert.rejects(reader(d)('2'));
});
test('malformed timestamps and states fail closed',async()=>{
 for(const value of ['2026-02-30T00:00:00.000Z','not-a-time',undefined]){
  const d=record();d.fields.validUntil={timestampValue:value};await assert.rejects(reader(d)('2'));
 }
 await assert.rejects(reader(record({state:'unknown'}))('2'));
});
test('unavailable database never produces a valid plan',async()=>{
 for(const status of [403,429,500,503])await assert.rejects(reader(null,status)('2'));
});
test('invalid IDs do not make network requests',async()=>{
 let calls=0;const read=createEntitlementReader({settings,request:async()=>{calls++;}});
 for(const id of ['0','02','2/other','9007199254740992',2])await assert.rejects(read(id));
 assert.equal(calls,0);
});
test('every lookup is fresh and expiration is checked after network access',async()=>{
 let time=now,calls=0;
 const read=createEntitlementReader({settings,now:()=>time,request:async()=>{calls++;if(calls===2)time+=day;return {status:200,data:record()};}});
 assert.equal((await read('2')).plan,'professional');
 assert.equal((await read('2')).plan,'community');assert.equal(calls,2);
});
