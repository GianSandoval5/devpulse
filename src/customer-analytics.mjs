import {api} from './github.mjs';
import {PLANS,utcMonth} from './plans.mjs';
const positive=n=>Number.isSafeInteger(n)&&n>0;
const decimal=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s)&&positive(Number(s));
const tokenPattern=/^ghu_[A-Za-z0-9_]{20,200}$/;
const keyPattern=/^[a-f0-9]{64}$/;
const categories=['readme','lockfile','tests','ci','static-analysis','architecture','dependencies','review'];
const scores=[0,20,40,60,80,100];
const integer=v=>{if(typeof v?.integerValue!=='string'||!/^\d+$/.test(v.integerValue)||!Number.isSafeInteger(Number(v.integerValue)))throw Error('Invalid metric');return Number(v.integerValue);};
const arr=v=>{if(!v?.arrayValue||!Array.isArray(v.arrayValue.values??[]))throw Error('Invalid array');return v.arrayValue.values??[];};
const time=v=>{const n=Date.parse(v?.timestampValue);if(!Number.isFinite(n))throw Error('Invalid timestamp');return n;};
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function analyticsOwner(env){
 const raw=env.DEVPULSE_ANALYTICS_OWNER||'';
 if(!raw)return null;
 if(env.DEVPULSE_MODE!=='analytics'||!decimal(raw))throw Error('Invalid analytics owner');
 return Number(raw);
}
export function createAnalyticsReader({request,settings,owner,resolvePlan,consented,requireProfessional=false,github=api,now=Date.now}){
 const base='projects/'+settings.project+'/databases/'+settings.database+'/documents';
 const url='https://firestore.googleapis.com/v1/'+base;
 const read=(path,token)=>github(path,token,{timeoutMs:4000,maxBytes:2000000});
 async function doc(path){const r=await request(url+'/'+path,'GET',undefined,{maxBytes:32768});if(r.status===404)return null;if(r.status!==200||!r.data?.fields)throw Error('Metrics unavailable');return r.data.fields;}
 return async({installation,repository,token})=>{
  if(!positive(owner)||!decimal(installation)||!decimal(repository)||!tokenPattern.test(token||''))return null;
  // No installation token; verify current GitHub user and personal account ownership on every request.
  const user=await read('/user',token);
  if(user.id!==owner)return null;
  const list=await read('/user/installations?per_page=30',token);
  if(!Array.isArray(list.installations))throw Error('Invalid installation list');
  if(!list.installations.slice(0,30).some(i=>String(i.id)===installation&&i.suspended_at===null&&i.account?.id===owner&&i.account?.type==='User'))return null;
  const repos=await read('/user/installations/'+installation+'/repositories?per_page=30',token);
  if(!Array.isArray(repos.repositories))throw Error('Invalid repo list');
  if(!repos.repositories.slice(0,30).some(r=>String(r.id)===repository&&r.owner?.id===owner&&r.owner?.type==='User'))return null;
  const plan=await resolvePlan(installation,now()),current=now(),month=utcMonth(current);
  if(!Object.hasOwn(PLANS,plan))throw Error('Invalid current plan');
  if(requireProfessional&&plan!=='professional')return null;
  const [usage,ai]=await Promise.all([doc('quotaUsage/'+month+'_'+installation),plan==='professional'?doc('aiUsage/'+month+'_'+installation):null]);
  const analyses=usage?integer(usage.analyses):0;
  const repoIds=usage?arr(usage.repositories).map(v=>v.stringValue):[];
  if(repoIds.some(v=>!decimal(v))||new Set(repoIds).size!==repoIds.length||repoIds.length>15)throw Error('Invalid repository usage');
  const aiCount=ai?integer(ai.count):0;
  const result={month,plan,analyses,repositories:repoIds.length,aiCount,historyAvailable:plan==='professional'&&consented(Number(installation),Number(repository)),history:[],truncated:false};
  if(!result.historyAvailable)return result;
  // Composite index: installation ASC, repository ASC, recordedAt DESC.
  const filter=(field,value)=>({fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:{stringValue:value}}});
  const query={structuredQuery:{from:[{collectionId:'analysisHistory'}],where:{compositeFilter:{op:'AND',filters:[filter('installation',installation),filter('repository',repository)]}},orderBy:[{field:{fieldPath:'recordedAt'},direction:'DESCENDING'}],limit:21}};
  const response=await request(url+':runQuery','POST',query,{timeoutMs:4000,maxBytes:262144});
  if(response.status!==200||!Array.isArray(response.data))throw Error('History unavailable');
  const docs=response.data.filter(x=>x.document).map(x=>x.document);
  if(docs.length>21)throw Error('Too many history results');
  result.truncated=docs.length>20;
  for(const d of docs.slice(0,20)){
   const v=d.fields;
   if(v?.installation?.stringValue!==installation||v?.repository?.stringValue!==repository||!keyPattern.test(v?.jobKey?.stringValue||'')||d.name!==base+'/analysisHistory/'+installation+'_'+repository+'_'+v.jobKey.stringValue)throw Error('History scope mismatch');
   if(time(v.expiresAt)<=current)continue;
   if(integer(v.schemaVersion)!==1||integer(v.scoreVersion)!==1)continue;
   const projects=arr(v.projects).map(p=>{
    const x=p.mapValue?.fields,score=integer(x?.score),framework=x?.framework?.stringValue,projectKey=x?.projectKey?.stringValue;
    if(!scores.includes(score)||!['flutter','react-native'].includes(framework)||!keyPattern.test(projectKey||''))throw Error('Invalid project metric');
    return {projectKey,framework,score};
   });
   const priorities=arr(v.aiPriorities).map(x=>x.stringValue);
   if(projects.length<1||projects.length>4||priorities.length>3||new Set(priorities).size!==priorities.length||priorities.some(x=>!categories.includes(x)))throw Error('Invalid history metric');
   result.history.push({recordedAt:new Date(time(v.recordedAt)).toISOString(),pullRequest:integer(v.pullRequest),projects,priorities});
  }
  return result;
 };
}
export function createAnalyticsEndpoint({reader}={}){
 let active=0;
 return async(req,res)=>{
  const url=new URL(req.url,'https://invalid.local');
  if(url.pathname!=='/internal/customer-analytics')return false;
  const finish=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));return true;};
  if(!reader||req.method!=='GET')return finish(404,{error:'Not found'});
  if(active>=2)return finish(503,{error:'Unavailable'});
  active++;
  try{
   const auth=req.headers.authorization||'';
   if(typeof auth!=='string'||!auth.startsWith('Bearer ')||url.searchParams.getAll('installation').length!==1||url.searchParams.getAll('repository').length!==1)return finish(403,{error:'Forbidden'});
   const data=await reader({installation:url.searchParams.get('installation'),repository:url.searchParams.get('repository'),token:auth.slice(7)});
   return data?finish(200,data):finish(403,{error:'Forbidden'});
  }catch{return finish(503,{error:'Unavailable'});}
  finally{active--;}
 };
}
async function bounded(response,max){
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error('Response too large');}chunks.push(value);}}
 finally{reader.releaseLock();}
 return Buffer.concat(chunks).toString('utf8');
}
export function createAnalyticsClient({readerUrl,workerUrl,fetcher=fetch}){
 const target=new URL(readerUrl);
 if(target.protocol!=='https:'||!target.hostname.startsWith('devpulse-analytics-')||!target.hostname.endsWith('.run.app')||target.origin===new URL(workerUrl).origin||target.pathname!=='/'||target.username||target.password||target.port||target.search||target.hash)throw Error('Invalid analytics target');
 return async({installation,repository,token})=>{
  if(!decimal(installation)||!decimal(repository)||!tokenPattern.test(token||''))throw Error('Invalid analytics request');
  const identity=await fetcher('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?'+new URLSearchParams({audience:target.origin}),{headers:{'Metadata-Flavor':'Google'},redirect:'error',signal:AbortSignal.timeout(2000)});
  if(!identity.ok)throw Error('Service identity unavailable');
  const oidc=await bounded(identity,8192);
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(oidc))throw Error('Invalid identity token');
  const r=await fetcher(target.origin+'/internal/customer-analytics?'+new URLSearchParams({installation,repository}),{headers:{Authorization:'Bearer '+token,'X-Serverless-Authorization':'Bearer '+oidc},redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Analytics unavailable');
  return JSON.parse(await bounded(r,65536));
 };
}
export function renderAnalytics(d){
 const limits=PLANS[d?.plan];
 if(!limits||!/^\d{4}-\d{2}$/.test(d.month)||![d.analyses,d.repositories,d.aiCount].every(n=>Number.isSafeInteger(n)&&n>=0)||!Array.isArray(d.history)||d.history.length>20)throw Error('Invalid analytics response');
 const stat=(label,used,limit)=>'<div class="panel"><p>'+label+'</p><h2>'+used+' / '+limit+'</h2><p>Disponibles: '+Math.max(0,limit-used)+'</p></div>';
 let out='<section><h2>Consumo de la instalación · '+escape(d.month)+' (UTC)</h2><p>'+ (d.plan==='professional'?'Professional · referencia de prueba':'Community')+' · Límites de referencia, no una verificación del plan activo del worker. Los contadores son reales; los límites globales también se aplican. Sin cobros activos.</p><div class="plans-grid">'+stat('Análisis utilizados',d.analyses,limits.monthlyAnalyses)+stat('Repositorios utilizados',d.repositories,limits.monthlyRepositories)+(d.plan==='professional'?stat('Intentos de IA utilizados',d.aiCount,limits.monthlyAiReviews):'')+'</div></section>';
 out+='<section class="panel"><h2>Historial del repositorio</h2>';
 if(!d.historyAvailable)return out+'<p>Requiere Professional vigente y autorización de historial.</p></section>';
 if(!d.history.length)return out+'<p>No hay registros disponibles.</p></section>';
 out+='<p>Hasta 20 registros recientes; las puntuaciones son señales de presencia de archivos, no certificaciones. Comparaciones entre PR no representan necesariamente la rama principal.</p>';
 if(d.truncated)out+='<p>Existen registros adicionales no mostrados.</p>';
 for(const r of d.history){
  if(!positive(r.pullRequest)||!Array.isArray(r.projects)||r.projects.length>4||!Array.isArray(r.priorities)||r.priorities.some(x=>!categories.includes(x)))throw Error('Invalid history response');
  out+='<article class="analytics-entry"><h3>PR #'+r.pullRequest+' · '+escape(new Date(r.recordedAt).toISOString())+'</h3><ul>';
  for(const p of r.projects){
   if(!keyPattern.test(p.projectKey)||!scores.includes(p.score)||!['flutter','react-native'].includes(p.framework))throw Error('Invalid project response');
   out+='<li>'+escape(p.framework)+' · Proyecto '+escape(p.projectKey.slice(0,12))+' · <strong>'+p.score+'/100</strong></li>';
  }
  out+='</ul><p>Prioridades IA: '+(r.priorities.length?r.priorities.map(escape).join(', '):'No registradas')+'</p></article>';
 }
 return out+'</section>';
}
