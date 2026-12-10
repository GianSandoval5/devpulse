import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelemetry} from '../src/telemetry.mjs';
import {createQueue,createWorker} from '../src/cloud-jobs.mjs';
import {jobFromPayload} from '../src/webhook.mjs';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const payload={action:'opened',installation:{id:1},repository:{id:2,owner:{login:'private-owner'},name:'private-repo'},pull_request:{number:3,head:{repo:{id:2},sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)}}};
const key=jobFromPayload(payload).key;
test('telemetry only retains allowlisted fields and severity',()=>{
 const out=[];const log=createTelemetry({mode:'worker',write:x=>out.push(JSON.parse(x))});
 log({event:'worker_failed',stage:'analysis',durationMs:12.7,token:'secret',payload,exception:'secret'});
 log({event:'secret event'});log({event:'worker_completed',stage:'secret',durationMs:-1});
 assert.deepEqual(out,[{severity:'ERROR',component:'worker',event:'worker_failed',schemaVersion:1,durationMs:13,stage:'analysis'},{severity:'INFO',component:'worker',event:'worker_completed',schemaVersion:1}]);
});
test('queue logs acceptance and failure distinctly without leaking payload',async()=>{
 const events=[];let status=200;
 const queue=createQueue({request:async()=>({status}),settings:{project:'devpulse-mobile',region:'us-east1',queue:'devpulse-analysis'},workerUrl:'https://worker-example.run.app',invoker:'devpulse-task-invoker@devpulse-mobile.iam.gserviceaccount.com',log:createTelemetry({mode:'queue',write:x=>events.push(JSON.parse(x))})});
 await queue(payload,key);status=503;await assert.rejects(queue(payload,key));
 assert.deepEqual(events.map(x=>x.event),['queue_accepted','queue_failed']);assert.doesNotMatch(JSON.stringify(events),/private/);
});
test('worker logs duplicate, busy and claim failure without source data',async()=>{
 const events=[];let state='completed';
 const server=createServer(createWorker({store:{claim:async()=>{if(state==='fail')throw Error('secret');return {state};}},handle:async()=>{throw Error('unexpected');},log:createTelemetry({mode:'worker',write:x=>events.push(JSON.parse(x))})}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/internal/jobs',send=()=>fetch(url,{method:'POST',body:JSON.stringify({payload,key})});
 try{assert.equal((await send()).status,200);state='busy';assert.equal((await send()).status,503);state='fail';assert.equal((await send()).status,503);assert.deepEqual(events.map(x=>x.event),['worker_duplicate','worker_busy','worker_failed']);assert.equal(events[2].stage,'claim');assert.doesNotMatch(JSON.stringify(events),/secret|private/);}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('alert templates target actual queue and allowlisted failure events',()=>{
 const failure=JSON.parse(readFileSync(new URL('../ops/alerts/processing-failure.json',import.meta.url)));
 const backlog=JSON.parse(readFileSync(new URL('../ops/alerts/queue-backlog.json',import.meta.url)));
 assert.match(failure.conditions[0].conditionMatchedLog.filter,/queue_failed/);assert.match(failure.conditions[0].conditionMatchedLog.filter,/worker_failed/);
 assert.equal(failure.alertStrategy.notificationRateLimit.period,'900s');
 assert.match(backlog.conditions[0].conditionThreshold.filter,/devpulse-analysis/);assert.equal(backlog.conditions[0].conditionThreshold.thresholdValue,20);
 assert.equal(failure.notificationChannels,undefined);assert.equal(backlog.notificationChannels,undefined);
});

test('customer failure logs fixed stages and reasons only',()=>{
 const out=[];const log=createTelemetry({mode:'queue',write:x=>out.push(JSON.parse(x))});
 log({event:'customer_failed',stage:'oauth_exchange',reason:'incorrect_client_credentials',token:'secret',code:'secret',url:'secret'});
 log({event:'customer_failed',stage:'secret',reason:'secret'});
 assert.deepEqual(out,[{severity:'WARNING',component:'queue',event:'customer_failed',schemaVersion:1,stage:'oauth_exchange',reason:'incorrect_client_credentials'},{severity:'WARNING',component:'queue',event:'customer_failed',schemaVersion:1}]);
});
