import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomer,parseCustomerConfig,exchangeCode} from '../src/customer.mjs';
const config={clientId:'client-preview',clientSecret:'not-a-real-secret-for-test',users:new Set([1])};
const host='https://devpulse-api-872396870501.us-east1.run.app';
const token='synthetic-user-token';
const setup=()=>{
 let time=1000;const calls=[];
 const github=async(path,t)=>{assert.equal(t,token);calls.push(path);if(path==='/user')return {id:1,login:'<script>bad</script>'};if(path.startsWith('/user/installations?'))return {installations:[{id:2,suspended_at:null,account:{login:'owner'}},{id:3,suspended_at:'date'}]};if(path==='/user/installations/2/repositories?per_page=30')return {repositories:[{id:4,full_name:'owner/<unsafe>'}]};throw Error('unexpected path');};
 const handler=createCustomer({config,github,now:()=>time,exchange:async()=>({token,seconds:900})});
 return {handler,calls,advance:n=>time+=n};
};
async function call(handler,url,headers={},method='GET'){
 const out={};out.handled=await handler({url,headers,method},{writeHead:(status,h)=>Object.assign(out,{status,headers:h}),end:body=>out.body=body});return out;
}
const jar=(r,i=0)=>r.headers['Set-Cookie'][i].split(';')[0];
async function login(handler){
 const start=await call(handler,'/customer/login'),url=new URL(start.headers.Location);
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('scope'),'offline_access');assert.ok(url.searchParams.get('code_challenge'));
 const cb='/customer/callback?code=sample&state='+url.searchParams.get('state');
 const finish=await call(handler,cb,{cookie:jar(start)});
 assert.equal(finish.status,303);return {start,cb,session:jar(finish)};
}
test('disabled preview fails closed and ignores unrelated routes',async()=>{
 const h=createCustomer();assert.equal((await call(h,'/customer')).status,503);assert.equal((await call(h,'/health')).handled,false);
 assert.equal(parseCustomerConfig({}),null);assert.throws(()=>parseCustomerConfig({DEVPULSE_CUSTOMER:'private',DEVPULSE_MODE:'worker'}));
});
test('PKCE login uses single-use browser state and server-side token',async()=>{
 const {handler}=setup(),{start,cb,session}=await login(handler);
 assert.match(start.headers['Set-Cookie'][0],/Secure; HttpOnly; SameSite=Lax/);
 assert.equal((await call(handler,cb,{cookie:jar(start)})).status,403);
 const r=await call(handler,'/customer?installation=2',{cookie:session});assert.equal(r.status,200);assert.match(r.body,/owner\/&lt;unsafe&gt;/);assert.doesNotMatch(r.body,/synthetic-user-token|<script>/);assert.equal(r.headers['Cache-Control'],'no-store');
});
test('unlisted or suspended installation is rejected before repository read',async()=>{
 const {handler,calls}=setup(),{session}=await login(handler);
 for(const n of ['3','9','2%2Frepositories'])assert.equal((await call(handler,'/customer?installation='+n,{cookie:session})).status,403);
 assert.ok(!calls.some(x=>x.includes('/repositories')));
});
test('invalid callback state and non-allowlisted user cannot create session',async()=>{
 const {handler}=setup(),start=await call(handler,'/customer/login');
 assert.equal((await call(handler,'/customer/callback?code=sample&state=wrong',{cookie:jar(start)})).status,403);
 const h=createCustomer({config,exchange:async()=>({token,seconds:900}),github:async()=>({id:9})});
 const r=await call(h,'/customer/login');const cb='/customer/callback?code=sample&state='+new URL(r.headers.Location).searchParams.get('state');
 assert.equal((await call(h,cb,{cookie:jar(r)})).status,403);
});
test('logout checks origin and expires sessions',async()=>{
 const {handler,advance}=setup(),{session}=await login(handler);
 assert.equal((await call(handler,'/customer/logout',{cookie:session,origin:'https://evil.example'},'POST')).status,403);
 assert.equal((await call(handler,'/customer/logout',{cookie:session,origin:host},'POST')).status,303);
 assert.match((await call(handler,'/customer',{cookie:session})).body,/Continuar con GitHub/);
 const second=await login(handler);advance(901000);assert.match((await call(handler,'/customer',{cookie:second.session})).body,/Continuar con GitHub/);
});
test('token exchange uses fixed redirect and PKCE, retains no refresh token',async()=>{
 const valid='ghu_'+'a'.repeat(36);let expires_in=28800;
 const fetcher=async(url,options)=>{assert.equal(url,'https://github.com/login/oauth/access_token');assert.equal(options.body.get('redirect_uri'),host+'/customer/callback');assert.equal(options.body.get('code_verifier'),'verifier');return new Response(JSON.stringify({access_token:valid,token_type:'bearer',expires_in,refresh_token:'not-retained'}));};
 assert.deepEqual(await exchangeCode({...config,code:'sample',verifier:'verifier',fetcher}),{token:valid,seconds:900});
 expires_in=undefined;await assert.rejects(exchangeCode({...config,code:'sample',verifier:'verifier',fetcher}));
});

test('provider error is classified without disclosing response or credentials',async()=>{
 const events=[];
 const h=createCustomer({config,log:x=>events.push(x),exchange:args=>exchangeCode({...args,fetcher:async()=>new Response(JSON.stringify({error:'incorrect_client_credentials',error_description:'sensitive provider detail'}))})});
 const start=await call(h,'/customer/login');
 const cb='/customer/callback?code=privatecode&state='+new URL(start.headers.Location).searchParams.get('state');
 const r=await call(h,cb,{cookie:jar(start)});
 assert.equal(r.status,503);assert.match(r.body,/oauth_exchange/);assert.doesNotMatch(r.body,/privatecode|sensitive provider detail|incorrect_client_credentials/);
 assert.deepEqual(events,[{event:'customer_failed',stage:'oauth_exchange',reason:'incorrect_client_credentials'}]);
 assert.equal((await call(h,cb,{cookie:jar(start)})).status,403);
});
test('missing token expiration remains rejected and is distinguishable',async()=>{
 const events=[];
 const h=createCustomer({config,log:x=>events.push(x),exchange:args=>exchangeCode({...args,fetcher:async()=>new Response(JSON.stringify({access_token:'ghu_'+'a'.repeat(36),token_type:'bearer'}))})});
 const start=await call(h,'/customer/login');
 const r=await call(h,'/customer/callback?code=sample&state='+new URL(start.headers.Location).searchParams.get('state'),{cookie:jar(start)});
 assert.equal(r.status,503);assert.equal(events[0].reason,'token_expiry_required');assert.doesNotMatch(r.body,/ghu_/);
});
test('identity and installation failures are distinguishable without leaking exception',async()=>{
 const events=[];let fail=false;
 const h=createCustomer({config,log:x=>events.push(x),exchange:async()=>({token,seconds:900}),github:async path=>{if(path==='/user'&&!fail)return {id:1,login:'owner'};throw Error('private upstream detail');}});
 const {session}=await login(h);
 const r=await call(h,'/customer',{cookie:session});assert.equal(r.status,503);assert.equal(events.at(-1).stage,'customer_installations');
 fail=true;const r2=await call(h,'/customer',{cookie:session});assert.equal(r2.status,503);assert.equal(events.at(-1).stage,'customer_identity');assert.doesNotMatch(r2.body,/private upstream detail/);
});
