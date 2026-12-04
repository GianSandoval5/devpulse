import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {appJwt,api,validSignature} from './github.mjs';
import {analyzeRepository,reportRepository,projectScope} from './analyze.mjs';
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
    const inventory=analyzeRepository(tree.tree);
    const scopes=new Set(inventory.boundaries);
    const manifestEntries=new Map(tree.tree.filter(e=>e.type==='blob'&&['100644','100755'].includes(e.mode)).map(e=>[e.path,e]));
    const compare=async()=>{
      if(!inventory.projects.length||!(/^[a-f0-9]{40}$/.test(pr.base?.sha||'')&&/^[a-f0-9]{40}$/.test(pr.head?.sha||'')))return null;
      try{
        const diff=await api(repo+'/compare/'+pr.base.sha+'...'+pr.head.sha+'?per_page=1',token,{timeoutMs:3000,maxBytes:1500000});
        return Array.isArray(diff.files)?diff.files:null;
      }catch{return null;}
    };
    // At most four bounded manifest requests and one immutable comparison, concurrently.
    const [,changes]=await Promise.all([Promise.all(inventory.projects.map(async({root,result})=>{
      const manifest=result.framework==='Flutter candidate'?'pubspec.yaml':'package.json';
      const path=root==='.'?manifest:root+'/'+manifest;
      const entry=manifestEntries.get(path);
      result.dependencies={status:'not-provided',manifest};
      if(entry&&Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=MAX_MANIFEST_BYTES&&/^[a-f0-9]{40}$/.test(entry.sha)){
        try{
          const blob=await api(repo+'/git/blobs/'+entry.sha,token,{timeoutMs:3000,maxBytes:MAX_MANIFEST_BYTES*2+4096});
          if(blob.encoding!=='base64'||typeof blob.content!=='string'||blob.content.length>MAX_MANIFEST_BYTES*2)throw Error('Invalid manifest blob');
          const bytes=Buffer.from(blob.content,'base64');
          result.dependencies=bytes.length>MAX_MANIFEST_BYTES?{status:'too-large',manifest}:inspectDependencies(result.framework,new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        }catch{result.dependencies={status:'unavailable',manifest};}
      }else if(entry)result.dependencies={status:'too-large',manifest};
    })),compare()]);
    for(const {root,result} of inventory.projects){
      result.review={status:'unavailable'};
      if(changes){
        const scope=root==='.'?'':root;
        const local=changes.filter(f=>f&&typeof f.filename==='string'&&projectScope(f.filename,scopes)===scope).map(f=>({...f,filename:scope?f.filename.slice(scope.length+1):f.filename}));
        result.review=inspectReview(local);
        if(changes.length>=300&&result.review.status==='analyzed')result.review.status='partial';
      }
    }
    summary=reportRepository(inventory);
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
