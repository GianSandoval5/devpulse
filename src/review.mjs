// Deterministic, advisory review of added lines. Never execute or reproduce source.
const MAX_FILES=80, MAX_PATCH=50000, MAX_LINES=8000, MAX_FINDINGS=24;
const rules=[
 {id:'debug',message:'Review debug logging before release; avoid logging sensitive data.',test:/\b(?:console\.(?:log|debug)|debugPrint|print)\s*\(/},
 {id:'todo',message:'Review TODO/FIXME markers before merging.',test:/\b(?:TODO|FIXME)\b/},
 {id:'dynamic-eval',message:'Review dynamic code evaluation and whether safer alternatives exist.',test:/\b(?:eval\s*\(|new\s+Function\s*\()/},
 {id:'cleartext',message:'Review cleartext HTTP endpoints; verify HTTPS or a deliberate development exception.',test:/['"]http:\/\//i}
];
const eligible=p=>typeof p==='string'&&/^(?:lib|src|app)\/.*\.(?:dart|[jt]sx?)$/.test(p)&&!/(?:^|\/)(?:generated|node_modules|build|dist|test|tests|__tests__|__mocks__)(?:\/|$)|(?:_test|\.test|\.spec|\.g|\.freezed|\.generated|\.d)\.[^.]+$/.test(p);
const testPath=p=>typeof p==='string'&&/(?:^|\/)(?:test\/.*_test\.dart|__tests__\/.*\.[jt]sx?|[^/]+\.(?:test|spec)\.[jt]sx?)$/.test(p);
export function inspectReview(changed){
 if(!Array.isArray(changed))return {status:'unavailable'};
 let partial=changed.length>=300, inspected=0, added=0, omitted=0, candidates=0;
 const findings=[];
 const scoped=changed.filter(f=>f&&f.status!=='removed'&&eligible(f.filename));
 if(scoped.length>MAX_FILES)partial=true;
 for(const f of scoped.slice(0,MAX_FILES)){
  candidates++;
  if(typeof f.patch!=='string'||f.patch.length>MAX_PATCH){partial=true;continue;}
  inspected++;
  let line=null,hunkCount=0;
  for(const row of f.patch.split('\n')){
   const h=row.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
   if(h){line=Number(h[1]);hunkCount++;continue;}
   if(line===null)continue;
   if(row.startsWith('+')){
    if(added>=MAX_LINES){partial=true;break;}
    added++;
    for(const rule of rules){
     if(!rule.test.test(row.slice(1)))continue;
     if(findings.length<MAX_FINDINGS)findings.push({rule:rule.id,path:f.filename,line,message:rule.message});
     else omitted++;
    }
    line++;
   }else if(row.startsWith(' '))line++;
   else if(!row.startsWith('-')&&!row.startsWith('\\'))line=null;
  }
  if(!hunkCount)partial=true;
  if(added>=MAX_LINES){partial=true;break;}
 }
 return {status:partial?'partial':'analyzed',inspected,candidates,added,findings,omitted,testsChanged:changed.some(f=>f&&f.status!=='removed'&&testPath(f.filename))};
}
export const reviewNote='Deterministic text heuristics on available added lines; not AI, a security scan, semantic analysis, or a substitute for review. Missing findings do not establish safety. Test-file changes do not establish coverage.';
