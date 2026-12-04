// Manifest-only diagnostics. Never display or fetch dependency specifier URLs.
export const MAX_MANIFEST_BYTES=131072;
const MAX_ENTRIES=2000;
const MAX_FINDINGS=20;
const npmName=/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;
const dartName=/^[a-z][a-z0-9_]*$/;
const plainObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validName=(name,flutter)=>name.length<=214&&(flutter?dartName:npmName).test(name);
function classify(spec,flutter){
 if(typeof spec!=='string'||!spec.trim())return 'unrecognized';
 const v=spec.trim();
 if(v==='*'||v==='any')return 'unbounded';
 if(flutter&&/^\d+\.\d+\.\d+(?:[-+][a-z0-9.+-]+)?$/i.test(v))return 'exact';
 if(!flutter&&/^v?\d+\.\d+\.\d+(?:[-+][a-z0-9.+-]+)?$/i.test(v))return 'exact';
 if(/^(?:file:|link:|workspace:|portal:)/i.test(v))return 'local';
 if(/^(?:git(?:\+[^:]+)?:|https?:|ssh:|github:|gitlab:|bitbucket:|git@)/i.test(v)||!flutter&&/^[\w.-]+\/[\w.-]+(?:#.*)?$/.test(v))return 'external';
 if(/^[~^<>=\d]/.test(v))return 'range';
 return 'unrecognized';
}
function npmManifest(text){
 const m=JSON.parse(text);
 if(!plainObject(m))throw Error('invalid');
 const rows=[];
 for(const group of ['dependencies','devDependencies','optionalDependencies','peerDependencies']){
  if(!Object.hasOwn(m,group))continue;
  if(!plainObject(m[group]))throw Error('invalid');
  for(const [name,spec] of Object.entries(m[group])){
   if(!validName(name,false)||typeof spec!=='string')throw Error('invalid');
   rows.push({name,group,kind:classify(spec,false)});
  }
 }
 return {rows,overrides:Object.hasOwn(m,'overrides')||Object.hasOwn(m,'resolutions'),partial:false};
}
// Deliberately conservative YAML subset: block mappings with plain package keys.
// Unsupported syntax yields an explicit partial report, never a guessed value.
function dartManifest(text){
 const rows=[];let section=null,entry=null,partial=false,overrides=false,seen=new Set();
 let sectionIndent=null;
 const finish=()=>{if(entry){if(entry.kind==='pending'){entry.kind='unrecognized';partial=true;}rows.push(entry);entry=null;}};
 for(const raw of text.split(/\r?\n/)){
  if(!raw.trim()||raw.trimStart().startsWith('#'))continue;
  if(/\t/.test(raw)){partial=true;continue;}
  const top=raw.match(/^([a-z_][a-z0-9_]*):\s*(.*)$/i);
  if(!raw.startsWith(' ')){
   finish();section=null;sectionIndent=null;
   if(!top){partial=true;continue;}
   if(top[1]==='dependency_overrides'){overrides=true;}
   if(!['dependencies','dev_dependencies','dependency_overrides'].includes(top[1]))continue;
   if(seen.has(top[1]))throw Error('duplicate section');
   seen.add(top[1]);section=top[1];
   if(top[2].trim()&&!top[2].trim().startsWith('#')&&top[2].trim()!=='{}'){partial=true;section=null;}
   continue;
  }
  if(!section)continue;
  const indent=raw.match(/^ */)[0].length;
  if(sectionIndent===null)sectionIndent=indent;
  if(indent===sectionIndent){
   finish();
   const match=raw.trim().match(/^([a-z][a-z0-9_]*):(?:\s+(.*)|\s*)$/);
   if(!match||!validName(match[1],true)){partial=true;continue;}
   if(rows.some(r=>r.name===match[1]&&r.group===section))throw Error('duplicate dependency');
   const value=(match[2]||'').replace(/\s+#.*$/,'').trim();
   let kind='pending';
   if(value&&!value.startsWith('#')){
    const quoted=value.match(/^(['"])([^'"]*)\1$/);
    const scalar=quoted?quoted[2]:value;
    if(/[{}\[\]&*|>]/.test(scalar)&&scalar!=='*'){kind='unrecognized';partial=true;}
    else kind=classify(scalar,true);
   }
   entry={name:match[1],group:section,kind};
  }else if(indent>sectionIndent&&entry){
   const nested=raw.trim().match(/^([a-z_][a-z0-9_]*):(?:\s+.*|\s*)$/);
   if(nested&&entry.kind==='pending'){
    const k=nested[1];
    if(k==='sdk')entry.kind='sdk';
    else if(k==='git'||k==='hosted')entry.kind='external';
    else if(k==='path')entry.kind='local';
    else if(k==='version'){entry.kind='unrecognized';partial=true;}
    else{entry.kind='unrecognized';partial=true;}
   }
  }else partial=true;
 }
 finish();
 return {rows,overrides,partial};
}
export function inspectDependencies(framework,text){
 const flutter=framework==='Flutter candidate';
 const manifest=flutter?'pubspec.yaml':'package.json';
 if(!flutter&&framework!=='React Native candidate')return {status:'unsupported',manifest:null};
 if(typeof text!=='string'||!text.trim())return {status:'not-provided',manifest};
 if(new TextEncoder().encode(text).length>MAX_MANIFEST_BYTES)return {status:'too-large',manifest};
 try{
  const {rows,overrides,partial}=flutter?dartManifest(text):npmManifest(text);
  if(rows.length>MAX_ENTRIES)return {status:'too-large',manifest};
  const counts={exact:0,range:0,unbounded:0,external:0,local:0,sdk:0,unrecognized:0};
  for(const r of rows)counts[r.kind]++;
  const messages={unbounded:'Review unconstrained version declarations and reproducibility.',external:'Review external or Git sources and pin immutable revisions where appropriate.',local:'Verify local/workspace dependency portability in CI.',unrecognized:'Review this declaration manually; its version/source was not classified.'};
  const flagged=rows.filter(r=>Object.hasOwn(messages,r.kind));
  const findings=flagged.slice(0,MAX_FINDINGS).map(r=>({...r,recommendation:messages[r.kind]}));
  if(overrides)findings.push({name:'',group:manifest,kind:'overrides',recommendation:'Review overrides or resolutions; they can replace normal dependency resolution.'});
  return {status:partial?'partial':'analyzed',manifest,total:rows.length,counts,findings,omitted:Math.max(0,flagged.length-MAX_FINDINGS),overrides};
 }catch{return {status:'invalid',manifest};}
}
export const dependencyNote='Declared dependencies only. No registry lookups, resolved versions, vulnerability database, or package execution. Exact versions do not imply safety; no raw version strings or URLs are published.';
