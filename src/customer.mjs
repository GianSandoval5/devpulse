import {randomBytes,createHash} from 'node:crypto';
import {api} from './github.mjs';
import {renderAnalytics} from './customer-analytics.mjs';
const HOST='https://devpulse-api-872396870501.us-east1.run.app';
const CALLBACK=HOST+'/customer/callback';
const rand=()=>randomBytes(32).toString('base64url');
const keyPattern=/^[A-Za-z0-9_-]{43}$/;
const id=n=>Number.isSafeInteger(n)&&n>0;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cookie=(name,value,age)=>name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
function getCookie(req,name){
 const matches=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
 if(matches.length!==1)return '';
 const value=matches[0].slice(name.length+1);return keyPattern.test(value)?value:'';
}
const stateName='__Host-dp_oauth',sessionName='__Host-dp_session';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
function page(content){return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mi cuenta | DevPulse Mobile</title><link rel="stylesheet" href="/assets/dashboard.css"></head><body><header class="top"><a class="brand" href="/">DevPulse Mobile</a><nav><a href="/">Analizador</a><a href="/plans">Planes</a></nav></header><main class="plans-page"><p class="eyebrow">CUSTOMER / PRIVATE PREVIEW</p>'+content+'</main><footer>DevPulse Mobile · Beta privada</footer></body></html>';}
function html(res,status,content,extra={}){res.writeHead(status,{...headers,'Content-Type':'text/html; charset=utf-8',...extra});res.end(page(content));return true;}
function redirect(res,location,cookies=[]){res.writeHead(303,{...headers,Location:location,'Set-Cookie':cookies});res.end();return true;}
export function parseCustomerConfig(env){
 const mode=env.DEVPULSE_CUSTOMER||'off';
 if(mode==='off')return null;
 if(mode!=='private'||env.DEVPULSE_MODE!=='queue')throw Error('Invalid customer mode');
 const clientId=env.DEVPULSE_GITHUB_CLIENT_ID,clientSecret=env.DEVPULSE_GITHUB_CLIENT_SECRET;
 if(!/^[A-Za-z0-9_.-]{8,100}$/.test(clientId||'')||typeof clientSecret!=='string'||clientSecret.length<20||clientSecret.length>256)throw Error('Invalid customer credentials');
 const users=JSON.parse(env.DEVPULSE_CUSTOMER_USERS||'[]');
 if(!Array.isArray(users)||!users.length||users.length>10||users.some(x=>!id(x)))throw Error('Invalid customer allowlist');
 return {clientId,clientSecret,users:new Set(users)};
}
const oauthReasons=new Set(['incorrect_client_credentials','redirect_uri_mismatch','bad_verification_code','unverified_user_email','access_denied']);
class OAuthFailure extends Error {
 constructor(reason){super('GitHub authorization failed');this.reason=reason;}
}
export async function exchangeCode({clientId,clientSecret,code,verifier,fetcher=fetch}){
 const r=await fetcher('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,code,code_verifier:verifier,redirect_uri:CALLBACK}),redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw new OAuthFailure('oauth_http_failure');
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw Error('Invalid token response');}chunks.push(value);}}finally{reader.releaseLock();}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(oauthReasons.has(data?.error))throw new OAuthFailure(data.error);
 if(data?.error)throw new OAuthFailure('oauth_rejected');
 if(typeof data?.access_token!=='string'||!/^ghu_[A-Za-z0-9_]{20,200}$/.test(data.access_token)||data.token_type?.toLowerCase()!=='bearer')throw new OAuthFailure('invalid_user_token');
 if(!Number.isSafeInteger(data.expires_in)||data.expires_in<1)throw new OAuthFailure('token_expiry_required');
 // Never retain refresh tokens. Session lifetime is capped locally.
 return {token:data.access_token,seconds:Math.min(data.expires_in,900)};
}
export function createCustomer({config,github=api,exchange=exchangeCode,analytics=null,now=Date.now,log=()=>{}}={}){
 const pending=new Map(),sessions=new Map();
 const remember=(map,key,value)=>{map.set(key,value);const timer=setTimeout(()=>{if(map.get(key)===value)map.delete(key);},Math.max(0,value.until-now()));timer.unref();};
 let active=0;
 const sweep=()=>{for(const map of [pending,sessions])for(const [k,v] of map)if(v.until<=now())map.delete(k);};
 const read=(path,token)=>github(path,token,{timeoutMs:4000,maxBytes:2000000});
 const signIn='<h1>Tu espacio de trabajo</h1><div class="panel"><p>Consulta los repositorios que GitHub autoriza para tu cuenta y DevPulse. Acceso de prueba restringido.</p><a class="primary" href="/customer/login">Continuar con GitHub</a></div>';
 return async(req,res)=>{
  let url;
  if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//'))return false;
  try{url=new URL(req.url,'https://invalid.local');}catch{return false;}
  if(!['/customer','/customer/login','/customer/callback','/customer/logout'].includes(url.pathname))return false;
  if(!config)return html(res,503,'<h1>Mi cuenta</h1><div class="panel"><p>Acceso privado en preparación. El analizador local sigue disponible.</p><a href="/">Volver al analizador</a></div>');
  if(active>=4)return html(res,503,'<h1>Intenta nuevamente</h1>');
  active++;
  let stage='customer_request';
  try{
   sweep();
   const path=url.pathname;
   if(path==='/customer/logout'){
    if(req.method!=='POST'||req.headers.origin!==HOST)return html(res,403,'<h1>Solicitud no autorizada</h1>');
    sessions.delete(getCookie(req,sessionName));return redirect(res,'/customer',[cookie(sessionName,'',0),cookie(stateName,'',0)]);
   }
   if(req.method!=='GET')return html(res,405,'<h1>Método no permitido</h1>');
   if(path==='/customer/login'){
    if(pending.size>=100)return html(res,503,'<h1>Intenta nuevamente</h1>');
    pending.delete(getCookie(req,stateName));
    const state=rand(),verifier=rand();
    remember(pending,state,{verifier,until:now()+300000});
    const query=new URLSearchParams({client_id:config.clientId,redirect_uri:CALLBACK,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',scope:'offline_access'});
    return redirect(res,'https://github.com/login/oauth/authorize?'+query,[cookie(stateName,state,300)]);
   }
   if(path==='/customer/callback'){
    const state=getCookie(req,stateName),saved=pending.get(state);
    pending.delete(state);
    const code=url.searchParams.get('code');
    if(!saved||url.searchParams.getAll('state').length!==1||url.searchParams.get('state')!==state||url.searchParams.getAll('code').length!==1||!code||!/^[A-Za-z0-9_-]{1,200}$/.test(code))return html(res,403,'<h1>Autorización inválida o vencida</h1><a href="/customer">Volver</a>',{'Set-Cookie':cookie(stateName,'',0)});
    if(sessions.size>=100)return html(res,503,'<h1>Intenta nuevamente</h1>');
    stage='oauth_exchange';
    const auth=await exchange({...config,code,verifier:saved.verifier});
    stage='oauth_identity';
    const user=await read('/user',auth.token);
    if(!id(user.id)||!config.users.has(user.id))return html(res,403,'<h1>Cuenta no autorizada para esta beta</h1>',{'Set-Cookie':cookie(stateName,'',0)});
    sessions.delete(getCookie(req,sessionName));
    const sid=rand();remember(sessions,sid,{token:auth.token,userId:user.id,until:now()+auth.seconds*1000});
    return redirect(res,'/customer',[cookie(sessionName,sid,auth.seconds),cookie(stateName,'',0)]);
   }
   const sid=getCookie(req,sessionName),session=sessions.get(sid);
   if(!session)return html(res,200,signIn);
   // Every read uses the current user's token, never the app installation token.
   stage='customer_identity';
   const user=await read('/user',session.token);
   if(user.id!==session.userId||!config.users.has(user.id)){sessions.delete(sid);return html(res,403,'<h1>Acceso revocado</h1>',{'Set-Cookie':cookie(sessionName,'',0)});}
   stage='customer_installations';
   const list=await read('/user/installations?per_page=30',session.token);
   if(!Array.isArray(list.installations))throw Error('Invalid installations');
   const installs=list.installations.filter(i=>id(i.id)&&i.suspended_at===null).slice(0,30);
   const selected=url.searchParams.get('installation');
   if(url.searchParams.getAll('installation').length>1||selected!==null&&!installs.some(i=>String(i.id)===selected))return html(res,403,'<h1>Instalación no autorizada</h1>');
   let content='<h1>Hola, '+esc(user.login)+'</h1><div class="panel"><h2>Instalaciones autorizadas</h2><p>Primera página (hasta 30 instalaciones).</p><ul>'+installs.map(i=>'<li><a href="/customer?installation='+i.id+'">'+esc(i.account?.login||'Instalación')+'</a></li>').join('')+'</ul>'+(!installs.length?'<p>No hay instalaciones accesibles.</p>':'')+'</div>';
   const selectedRepo=url.searchParams.get('repository');
   if(url.searchParams.getAll('repository').length>1||selectedRepo!==null&&selected===null)return html(res,403,'<h1>Repositorio no autorizado</h1>');
   if(selected!==null){
    stage='customer_repositories';
    const repos=await read('/user/installations/'+selected+'/repositories?per_page=30',session.token);
    if(!Array.isArray(repos.repositories))throw Error('Invalid repositories');
    content+='<div class="panel"><h2>Repositorios autorizados</h2><p>Primera página (hasta 30 repositorios).</p><ul>'+repos.repositories.slice(0,30).filter(r=>id(r.id)).map(r=>'<li>'+ (analytics?'<a href="/customer?installation='+selected+'&amp;repository='+r.id+'">'+esc(r.full_name)+'</a>':esc(r.full_name))+'</li>').join('')+'</ul></div>';
    if(selectedRepo!==null){
     if(!repos.repositories.slice(0,30).some(r=>id(r.id)&&String(r.id)===selectedRepo))return html(res,403,'<h1>Repositorio no autorizado</h1>');
     if(analytics){try{content+=renderAnalytics(await analytics({installation:selected,repository:selectedRepo,token:session.token}));}catch{log({event:'customer_failed',stage:'customer_analytics',reason:'upstream_failure'});content+='<div class="panel"><p>Estadísticas privadas no disponibles para esta cuenta o temporalmente inaccesibles.</p></div>';}}
    }
   }
   if(!analytics||selectedRepo===null)content+='<div class="panel"><h2>Historial y consumo</h2><p>'+ (analytics?'Selecciona un repositorio autorizado.':'Consulta autenticada en preparación.')+'</p></div>';
   content+='<form method="post" action="/customer/logout"><button type="submit">Cerrar sesión</button></form>';
   return html(res,200,content);
  }catch(error){
   const reason=error instanceof OAuthFailure?error.reason:'upstream_failure';
   log({event:'customer_failed',stage,reason});
   const hint=reason==='token_expiry_required'?'GitHub no entregó un token con expiración. Reinicia la autorización.':reason==='bad_verification_code'?'La autorización ya no es válida. Inicia sesión nuevamente.':'No se pudo completar esta operación. Intenta iniciar sesión nuevamente.';
   const extra=url.pathname==='/customer/callback'?{'Set-Cookie':cookie(stateName,'',0)}:{};
   return html(res,503,'<h1>Servicio temporalmente no disponible</h1><p>'+hint+'</p><p>Etapa: '+esc(stage)+'</p><a href="/customer/login">Reintentar con GitHub</a> · <a href="/customer">Volver a mi cuenta</a>',extra);
  }
  finally{active--;}
 };
}
