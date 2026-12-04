import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {appJwt,api,validSignature} from './github.mjs';
import {analyze,report} from './analyze.mjs';
import {MAX_MANIFEST_BYTES,inspectDependencies} from './dependencies.mjs';
import {serveDashboard} from './dashboard.mjs';
import {inspectReview} from './review.mjs';
const {GITHUB_APP_ID,WEBHOOK_SECRET,GITHUB_PRIVATE_KEY_PATH,PORT='8080'}=process.env;
if(!GITHUB_APP_ID||!WEBHOOK_SECRET||!GITHUB_PRIVATE_KEY_PATH) throw new Error('Missing GitHub App configuration');
const key=readFileSync(GITHUB_PRIVATE_KEY_PATH,'utf8');
async function handle(payload){
  const {action,installation,repository,pull_request:pr}=payload;
  if(!['opened','reopened','synchronize'].includes(action)||!installation||!repository||!pr)return;
  // Installation may not have access to the head of a fork. Do not read or execute fork code.
  if(pr.head.repo?.id!==repository.id)return;
  const repo='/repos/'+encodeURIComponent(repository.owner.login)+'/'+encodeURIComponent(repository.name);
  const {token}=await api('/app/installations/'+installation.id+'/access_tokens',appJwt(GITHUB_APP_ID,key),{method:'POST',body:{repository_ids:[repository.id]}});
  const tree=await api(repo+'/git/trees/'+encodeURIComponent(pr.head.sha)+'?recursive=1',token);
  let summary='Repository tree is truncated; no score generated.';
  if(!tree.truncated){
    const result=analyze(tree.tree);
    if(result.framework){
      const manifest=result.framework==='Flutter candidate'?'pubspec.yaml':'package.json';
      const entry=tree.tree.find(e=>e.path===manifest&&e.type==='blob'&&['100644','100755'].includes(e.mode));
      result.dependencies={status:'not-provided',manifest};
      if(entry&&Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=MAX_MANIFEST_BYTES&&/^[a-f0-9]{40}$/.test(entry.sha)){
        try{
          const blob=await api(repo+'/git/blobs/'+entry.sha,token,{timeoutMs:3000});
          if(blob.encoding!=='base64'||typeof blob.content!=='string'||blob.content.length>MAX_MANIFEST_BYTES*2)throw Error('Invalid manifest blob');
          const bytes=Buffer.from(blob.content,'base64');
          if(bytes.length>MAX_MANIFEST_BYTES)result.dependencies={status:'too-large',manifest};
          else result.dependencies=inspectDependencies(result.framework,new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        }catch{result.dependencies={status:'unavailable',manifest};}
      }else if(entry)result.dependencies={status:'too-large',manifest};
    }
    if(result.framework){
      result.review={status:'unavailable'};
      // Compare immutable PR base/head SHA, not a moving pull-request file list.
      if(/^[a-f0-9]{40}$/.test(pr.base?.sha||'')&&/^[a-f0-9]{40}$/.test(pr.head?.sha||'')){
        try{
          const diff=await api(repo+'/compare/'+pr.base.sha+'...'+pr.head.sha+'?per_page=1',token,{timeoutMs:3000,maxBytes:1500000});
          result.review=inspectReview(diff.files);
        }catch{ /* Advisory section unavailable; preserve existing diagnostics. */ }
      }
    }
    summary=report(result);
  }
  await api(repo+'/check-runs',token,{method:'POST',body:{name:'DevPulse / Mobile hygiene',head_sha:pr.head.sha,status:'completed',conclusion:'neutral',output:{title:'Mobile repository hygiene',summary}}});
}
createServer(async(req,res)=>{
  if(serveDashboard(req,res))return;
  const finish=(code,msg)=>{res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'});res.end(msg);};
  if(req.method==='GET'&&req.url==='/health')return finish(200,'ok');
  if(req.method!=='POST'||req.url!=='/webhook')return finish(404,'Not found');
  const chunks=[];let size=0;
  try{
    for await(const chunk of req){size+=chunk.length;if(size>2_000_000){finish(413,'Payload too large');return;}chunks.push(chunk);}
    const raw=Buffer.concat(chunks);
    if(!validSignature(raw,req.headers['x-hub-signature-256'],WEBHOOK_SECRET))return finish(401,'Invalid signature');
    const event=req.headers['x-github-event'];
    if(event!=='pull_request')return finish(200,'Ignored');
    await handle(JSON.parse(raw.toString('utf8')));
    return finish(200,'ok');
  }catch(err){console.error(err.message);if(!res.headersSent)finish(500,'Processing failed');}
}).listen(Number(PORT),'0.0.0.0');
