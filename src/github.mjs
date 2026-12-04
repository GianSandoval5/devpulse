import {createSign,createHmac,timingSafeEqual} from 'node:crypto';
export function validSignature(body, signature, secret) {
  if (typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const expected = Buffer.from('sha256='+createHmac('sha256',secret).update(body).digest('hex'));
  return timingSafeEqual(expected,Buffer.from(signature));
}
export function appJwt(appId,key,now=Math.floor(Date.now()/1000)) {
  const enc = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const input = enc({alg:'RS256',typ:'JWT'})+'.'+enc({iat:now-60,exp:now+540,iss:String(appId)});
  return input+'.'+createSign('RSA-SHA256').update(input).end().sign(key).toString('base64url');
}
export async function api(path,token,{method='GET',body,timeoutMs=12000,maxBytes=undefined}={}) {
  const response=await fetch('https://api.github.com'+path,{method,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'DevPulse','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok) throw new Error('GitHub API '+method+' returned '+response.status);
  if(maxBytes===undefined)return response.json();
  const chunks=[];let size=0;
  const reader=response.body.getReader();
  try{
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw new Error('GitHub response exceeds limit');}chunks.push(value);}
  }finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
