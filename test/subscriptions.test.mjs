import test from 'node:test';
import assert from 'node:assert/strict';
import {createSubscriptionManager} from '../src/subscriptions.mjs';
const now=Date.UTC(2026,11,4);
const grant=(id,delta)=>({installation:id,expiresAt:new Date(now+delta).toISOString()});
test('private grants are installation-scoped, expiring and off by default',()=>{
 const resolve=createSubscriptionManager(JSON.stringify([grant('1',86400000)]));
 assert.equal(resolve('1',now),'professional');assert.equal(resolve('2',now),'community');assert.equal(resolve('1',now+86400000),'community');
 assert.equal(createSubscriptionManager()('1',now),'community');
 assert.equal(createSubscriptionManager(JSON.stringify([grant('1',31*86400000)]))('1',now),'community');
});
test('malformed, ambiguous and duplicate grants fail closed',()=>{
 for(const raw of ['{}','not-json',JSON.stringify([grant('01',1)]),JSON.stringify([grant('1',1),grant('1',2)]),JSON.stringify([{installation:'1',expiresAt:'2026-02-30T00:00:00.000Z'}])])assert.throws(()=>createSubscriptionManager(raw));
 assert.throws(()=>createSubscriptionManager()('0',now));
});
