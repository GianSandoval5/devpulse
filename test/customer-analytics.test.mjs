import test from 'node:test';
import assert from 'node:assert/strict';
import {analyticsOwner,createAnalyticsReader,createAnalyticsClient,createAnalyticsEndpoint,renderAnalytics} from '../src/customer-analytics.mjs';
const now=Date.UTC(2026,11,4),token='ghu_'+'a'.repeat(36),settings={project:'devpulse-mobile',database:'devpulse-jobs'};
const base='projects/devpulse-mobile/databases/devpulse-jobs/documents',key='a'.repeat(64);
const input={installation:'2',repository:'3',token};
const S=stringValue=>({stringValue}),N=n=>({integerValue:String(n)}),A=values=>({arrayValue:{values}}),T=n=>({timestampValue:new Date(n).toISOString()});
const record={name:base+'/analysisHistory/2_3_'+key,fields:{installation:S('2'),repository:S('3'),jobKey:S(key),schemaVersion:N(1),scoreVersion:N(1),expiresAt:T(now+86400000),recordedAt:T(now-1000),pullRequest:N(24),projects:A([{mapValue:{fields:{projectKey:S(key),score:N(40),framework:S('flutter')}}}]),aiPriorities:A([S('tests')])}};
function setup({user=1,account=1,repo=3,plan='professional',consent=true,doc=record,fail=false}={}){
 const reads=[];
 const github=async(path,t)=>{assert.equal(t,token);if(path==='/user')return {id:user};if(path.startsWith('/user/installations?'))return {installations:[{id:2,suspended_at:null,account:{id:account,type:'User'}}]};if(path==='/user/installations/2/repositories?per_page=30')return {repositories:[{id:repo,owner:{id:1,type:'User'}}]};throw Error('Unexpected GitHub call');};
 const request=async(url,method,body)=>{reads.push({url,method,body});if(fail)return {status:503};if(url.includes('quotaUsage'))return {status:200,data:{fields:{analyses:N(3),repositories:A([S('3')])}}};if(url.includes('aiUsage'))return {status:200,data:{fields:{count:N(2)}}};return {status:200,data:[{document:doc}]};};
 return {reads,reader:createAnalyticsReader({request,settings,owner:1,resolvePlan:()=>plan,consented:()=>consent,github,now:()=>now})};
}
test('personal owner and repository authorization precede every database read',async()=>{
 for(const config of [{user:9},{account:9},{repo:4}]){
  const {reader,reads}=setup(config);assert.equal(await reader(input),null);assert.equal(reads.length,0);
 }
 const {reader,reads}=setup();assert.equal(await reader({...input,repository:'3/evil'}),null);assert.equal(reads.length,0);
});
test('actual usage and bounded scoped history query',async()=>{
 const {reader,reads}=setup(),d=await reader(input);
 assert.equal(d.analyses,3);assert.equal(d.aiCount,2);assert.equal(d.history[0].projects[0].score,40);
 const query=reads.at(-1).body.structuredQuery;assert.equal(query.limit,21);assert.equal(query.orderBy[0].direction,'DESCENDING');assert.deepEqual(query.where.compositeFilter.filters.map(x=>x.fieldFilter.value.stringValue),['2','3']);
 assert.match(renderAnalytics(d),/40\/100/);assert.doesNotMatch(renderAnalytics(d),/ghu_/);
});
test('current Community or absent consent never reads historical data',async()=>{
 for(const config of [{plan:'community'},{consent:false}]){
  const {reader,reads}=setup(config),d=await reader(input);assert.equal(d.historyAvailable,false);assert.equal(d.history.length,0);assert.ok(!reads.some(x=>x.url.includes(':runQuery')));
 }
});
test('expired history filtered, foreign record and database failure fail closed',async()=>{
 let x=setup({doc:{...record,fields:{...record.fields,expiresAt:T(now)}}});assert.equal((await x.reader(input)).history.length,0);
 x=setup({doc:{...record,fields:{...record.fields,repository:S('9')}}});await assert.rejects(x.reader(input));
 x=setup({fail:true});await assert.rejects(x.reader(input));
});
test('owner flag restricted to isolated reader and route disabled by default',async()=>{
 assert.equal(analyticsOwner({}),null);assert.throws(()=>analyticsOwner({DEVPULSE_ANALYTICS_OWNER:'1',DEVPULSE_MODE:'queue'}));
 const h=createAnalyticsEndpoint();const out={};assert.equal(await h({url:'/internal/customer-analytics',method:'GET',headers:{}},{writeHead:s=>out.status=s,end:()=>{}}),true);assert.equal(out.status,404);
});
test('client forwards user and service identity in separate headers only',async()=>{
 const calls=[],fetcher=async(url,opts)=>{calls.push({url,opts});return new Response(calls.length===1?'aaa.bbb.ccc':'{}');};
 const client=createAnalyticsClient({readerUrl:'https://devpulse-analytics-example.run.app',workerUrl:'https://worker.run.app',fetcher});await client(input);
 assert.match(calls[0].url,/metadata.google.internal/);assert.equal(calls[1].opts.headers.Authorization,'Bearer '+token);assert.equal(calls[1].opts.headers['X-Serverless-Authorization'],'Bearer aaa.bbb.ccc');assert.ok(!calls[1].url.includes(token));assert.equal(calls[1].opts.redirect,'error');
});

test('client refuses the analysis worker as destination',()=>{
 assert.throws(()=>createAnalyticsClient({readerUrl:'https://devpulse-worker-example.run.app',workerUrl:'https://devpulse-worker-example.run.app'}));
 assert.throws(()=>createAnalyticsClient({readerUrl:'https://devpulse-analytics-example.run.app',workerUrl:'https://devpulse-analytics-example.run.app'}));
});
