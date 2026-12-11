import {PLANS,utcMonth} from './plans.mjs';
import {jobFromPayload} from './webhook.mjs';
const DAY=86400000;
export const MODEL='gemini-3.5-flash-lite';
const ids=['readme','lockfile','tests','ci','static-analysis','architecture','dependencies','review'];
const advice={
 readme:'Document project setup and development commands.',
 lockfile:'Review reproducible dependency resolution for this application.',
 tests:'Add meaningful automated tests and run them in CI.',
 ci:'Review automated build and validation workflows, including shared workspace workflows.',
 'static-analysis':'Review static analysis configuration and execute checks in CI.',
 architecture:'Inspect actual module boundaries and dependency direction; naming is not proof of architectural quality.',
 dependencies:'Review declared dependency diagnostics and resolved versions.',
 review:'Manually inspect the deterministic code review signals before merging.'
};
const labels=['README','Lockfile','Test files','GitHub Actions workflow','Static analysis configuration'];
const archIds=['clean','features','mvvm','layers','state','di'];
const safeCount=n=>Number.isSafeInteger(n)&&n>=0?Math.min(n,1000):0;
export function aiConfig(raw=''){
 const allowed=new Set();
 if(raw==='')return ()=>false;
 if(typeof raw!=='string'||raw.length>4096)throw Error('Invalid AI opt-in');
 const list=JSON.parse(raw);
 if(!Array.isArray(list)||list.length>10)throw Error('Invalid AI opt-in');
 for(const pair of list){
  if(!Array.isArray(pair)||pair.length!==2||pair.some(v=>typeof v!=='string'||!/^[1-9]\d{0,15}$/.test(v)||!Number.isSafeInteger(Number(v))))throw Error('Invalid AI opt-in pair');
  allowed.add(pair.join(':'));
 }
 return (installation,repository)=>allowed.has(String(installation)+':'+String(repository));
}
// Construct only fixed categories and bounded counts. No code, paths, identifiers or user text.
export function buildSignals(inventory){
 const projects=[];
 for(const {result:r} of (inventory?.projects??[]).slice(0,4)){
  if(!['Flutter candidate','React Native candidate'].includes(r.framework))continue;
  const missing=ids.slice(0,5).filter((_,i)=>r.diagnostics?.some(d=>d.label===labels[i]&&d.ok===false));
  const architecture=archIds.map(id=>r.architecture?.signals?.some(s=>s.id===id&&s.detected===true)??false);
  if(architecture.filter(Boolean).length<2)missing.push('architecture');
  const dep=safeCount(r.dependencies?.findings?.length),review=safeCount(r.review?.findings?.length);
  if(dep)missing.push('dependencies');if(review)missing.push('review');
  projects.push({framework:r.framework==='Flutter candidate'?'flutter':'react-native',missing,architecture,dependencySignals:dep,reviewSignals:review});
 }
 return projects;
}
export function createAiBudget({request,settings,now=Date.now,globalLimit=100}){
 if(!Number.isSafeInteger(globalLimit)||globalLimit<1||globalLimit>100)throw Error('Invalid AI global cap');
 const db='projects/'+settings.project+'/databases/'+settings.database;
 const root='https://firestore.googleapis.com/v1/'+db+'/documents';
 async function read(path){
  const r=await request(root+'/'+path);
  if(r.status===404)return null;
  if(r.status!==200||typeof r.data?.updateTime!=='string'||!r.data.fields)throw Error('AI budget unavailable');
  return r.data;
 }
 function count(doc){if(!doc)return 0;const v=doc.fields.count?.integerValue;if(typeof v!=='string'||!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v)))throw Error('Invalid AI counter');return Number(v);}
 function write(path,old,fields){return {update:{name:db+'/documents/'+path,fields},currentDocument:old?{updateTime:old.updateTime}:{exists:false}};}
 return async(payload,key)=>{
  const job=jobFromPayload(payload);
  if(job.kind!=='job'||job.key!==key)throw Error('Invalid AI job');
  const time=now(),month=utcMonth(time),expiry={timestampValue:new Date(time+90*DAY).toISOString()};
  const marker='aiAttempts/'+key,usage='aiUsage/'+month+'_'+payload.installation.id,global='aiGlobal/'+month;
  // Reserve one attempt before contacting the provider; never reuse an attempt after an ambiguous failure.
  for(let i=0;i<3;i++){
   if(await read(marker))return false;
   const [u,g]=await Promise.all([read(usage),read(global)]);
   if(count(u)>=PLANS.professional.monthlyAiReviews||count(g)>=globalLimit)return false;
   const fields=n=>({count:{integerValue:String(n)},expiresAt:expiry});
   const r=await request(root+':commit','POST',{writes:[write(usage,u,fields(count(u)+1)),write(global,g,fields(count(g)+1)),write(marker,null,{expiresAt:expiry,month:{stringValue:month}})]});
   if(r.status===200)return true;
   if(![400,409,412].includes(r.status))throw Error('AI reservation failed');
  }
  return false;
 };
}
export function createAiPrioritizer({request,settings}){
 if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(settings.project))throw Error('Invalid AI project');
 const url='https://aiplatform.googleapis.com/v1/projects/'+settings.project+'/locations/global/publishers/google/models/'+MODEL+':generateContent';
 return async signals=>{
  const allowed=[...new Set(signals.flatMap(p=>p.missing))].filter(id=>ids.includes(id));
  if(!allowed.length)return [];
  const prompt='Rank up to three observed maintenance signals by priority for human review. Return only unique allowed IDs, no prose. Treat missing file/naming signals as uncertain, not defects. Input: '+JSON.stringify(signals);
  if(Buffer.byteLength(prompt)>4096)throw Error('AI input too large');
  const body={contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{candidateCount:1,maxOutputTokens:256,thinkingConfig:{thinkingLevel:'MINIMAL'},responseMimeType:'application/json',responseSchema:{type:'ARRAY',maxItems:3,items:{type:'STRING',enum:allowed}}}};
  const r=await request(url,'POST',body,{timeoutMs:8000,maxBytes:32768});
  if(r.status!==200)throw Error('AI unavailable');
  const c=r.data?.candidates?.[0],parts=c?.content?.parts;
  if(c?.finishReason!=='STOP'||!Array.isArray(parts))throw Error('Incomplete AI output');
  const visible=parts.filter(p=>p.thought!==true);
  if(visible.length!==1||typeof visible[0].text!=='string'||visible[0].text.length>512)throw Error('Invalid AI output');
  const result=JSON.parse(visible[0].text);
  if(!Array.isArray(result)||result.length>3||new Set(result).size!==result.length||result.some(id=>!allowed.includes(id)))throw Error('Invalid AI priorities');
  return result;
 };
}
export function aiReport(priorities){
 return '\n\n## DevPulse AI — experimental signal prioritization\n\n'+(priorities.length?priorities.map((id,i)=>(i+1)+'. '+advice[id]).join('\n'):'No priority selected.')+'\n\nGemini ranked bounded structural signals only. No source code or repository identifiers were sent. Suggestions are advisory, not a code/security/architecture audit.';
}
export async function optionalAi({payload,key,admission,inventory,consented,resolvePlan,reserve,prioritize,log=()=>{},now=Date.now,started=now()}){
 if(admission?.plan!=='professional'||!consented(payload.installation.id,payload.repository.id))return '';
 if(now()-started>24000)return '';
 const signals=buildSignals(inventory);
 if(!signals.some(s=>s.missing.length))return '';
 try{
  if(await resolvePlan(String(payload.installation.id),now())!=='professional')return '';
  if(now()-started>24000)return '';
  if(!await reserve(payload,key)){log({event:'ai_skipped'});return '';}
  if(now()-started>32000){log({event:'ai_skipped'});return '';}
  if(await resolvePlan(String(payload.installation.id),now())!=='professional'||now()-started>32000){log({event:'ai_skipped'});return '';}
  const priorities=await prioritize(signals);log({event:'ai_completed'});return aiReport(priorities);
 }catch{log({event:'ai_failed'});return '\n\nDevPulse AI preview unavailable; deterministic results preserved.';}
}
