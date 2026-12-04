import {dependencyNote} from './dependencies.mjs';
const byName = (names) => path => names.includes(path);
const matches = (pattern) => path => pattern.test(path);
const lockfiles = ['package-lock.json','yarn.lock','pnpm-lock.yaml','bun.lock','bun.lockb'];
const MAX_EVIDENCE = 3;


const ARCH_LIMIT = 3;
const architectureNote = 'Structural naming signals only. No imports, dependency direction, state behavior, or architectural correctness are verified.';
export function inspectArchitecture(paths, flutter) {
  // Inspect source files only, not documentation, tests, generated files or assets.
  const source=paths.filter(p=>{
    if(!/^(?:lib\/|src\/|app\/)/.test(p))return false;
    if(flutter ? !p.startsWith('lib/') || !p.endsWith('.dart') : !/\.[jt]sx?$/.test(p))return false;
    return !/(?:^|\/)(?:test|tests|__tests__|__mocks__|generated|node_modules|build|dist|\.dart_tool)(?:\/|$)|(?:_test|\.test|\.spec|\.g|\.freezed|\.generated|\.d)\.[^.]+$/.test(p);
  });
  const groups=new Map(), featureFiles=[], featureNames=new Set();
  const layerMap={domain:'domain',data:'data',presentation:'ui',ui:'ui'};
  const view=[],viewmodel=[],model=[],state=[],di=[];
  for(const path of source){
    const parts=path.split('/'), dirs=parts.slice(1,-1).map(x=>x.toLowerCase());
    const stem=parts.at(-1).replace(/\.[^.]+$/,'').toLowerCase();
    const featureIndex=dirs.indexOf('features');
    if(featureIndex>=0&&dirs.length>featureIndex+1){
      featureFiles.push(path);featureNames.add(parts.slice(0,featureIndex+3).join('/'));
    }
    for(let i=0;i<dirs.length;i++){
      const layer=Object.hasOwn(layerMap,dirs[i])?layerMap[dirs[i]]:null;
      if(!layer)continue;
      const scope=parts.slice(0,i+1).join('/');
      if(!groups.has(scope))groups.set(scope,new Map());
      const layers=groups.get(scope);if(!layers.has(layer))layers.set(layer,path);
      break;
    }
    if(dirs.some(x=>['views','view'].includes(x))||/(?:^|[_-])view$/.test(stem)||/view$/.test(stem)&&parts.at(-1).includes('View'))view.push(path);
    if(dirs.some(x=>['viewmodels','view_models','viewmodel','view_model'].includes(x))||/(?:view[_-]?model)$/.test(stem))viewmodel.push(path);
    if(dirs.some(x=>['models','model'].includes(x))||/(?:^|[_-])model$/.test(stem))model.push(path);
    if(dirs.some(x=>['bloc','blocs','cubit','cubits','providers','store','stores','redux','state','reducers'].includes(x))||/(?:[_-](?:bloc|cubit|provider|store|reducer)|(?:Bloc|Cubit|Provider|Store|Reducer))\.[^.]+$/.test(parts.at(-1)))state.push(path);
    if(dirs.some(x=>['di','injection','dependency_injection'].includes(x))||/^(?:injection|service_locator|dependency_injection|injector|di)$/.test(stem))di.push(path);
  }
  const complete=[...groups].filter(([,l])=>['domain','data','ui'].every(k=>l.has(k)));
  const layered=[...groups].filter(([,l])=>l.size>=2);
  const evidence=files=>[...new Set(files)].sort().slice(0,ARCH_LIMIT);
  const signals=[
    {id:'clean',label:'Clean Architecture',detected:complete.length>0,evidence:complete.length?[...complete[0][1].values()].sort():[],detail:complete.length?complete.length+' scope(s) contain domain, data and presentation/UI names.':'No common scope with all three named layers.',recommendation:'Review dependency direction and domain isolation before calling this Clean Architecture.'},
    {id:'features',label:'Feature First',detected:featureNames.size>0,evidence:evidence(featureFiles),detail:featureNames.size+' named feature folder(s).',recommendation:'Review feature boundaries and shared code; feature folders alone do not prove modularity.'},
    {id:'mvvm',label:'MVVM',detected:!!(view.length&&viewmodel.length&&model.length),evidence:view.length&&viewmodel.length&&model.length?evidence([view[0],viewmodel[0],model[0]]):[],detail:'Looks for separate model, view and viewmodel naming signals across source files.',recommendation:'Check that viewmodels expose presentation state and keep UI behavior separate.'},
    {id:'layers',label:'Layer separation',detected:layered.length>0,evidence:layered.length?evidence([...layered[0][1].values()]):[],detail:layered.length+' scope(s) contain at least two distinct named layers.',recommendation:'Inspect imports and responsibilities across layers.'},
    {id:'state',label:'State management',detected:state.length>0,evidence:evidence(state),detail:'Recognizes common state, provider, store, BLoC and Cubit naming conventions.',recommendation:'Verify the actual state management implementation; hooks or other approaches may be invisible.'},
    {id:'di',label:'Dependency injection',detected:di.length>0,evidence:evidence(di),detail:'Recognizes DI, injector and service locator naming conventions.',recommendation:'Inspect composition roots, dependency lifetimes and constructor injection.'}
  ];
  return {sourceCount:source.length,signals,note:architectureNote};
}

export function analyze(entries) {
  // Git symlinks and submodules are not evidence of regular project files.
  const paths = [...new Set(entries.filter(e => e.type === 'blob' && (!e.mode || ['100644','100755'].includes(e.mode))).map(e => e.path))].sort();
  const pathSet = new Set(paths);
  const has = p => pathSet.has(p);
  const some = re => paths.some(p => re.test(p));
  const flutter = has('pubspec.yaml') && (has('lib/main.dart') || has('.metadata') || some(/^lib\/.*\.dart$/));
  const js = has('package.json') && (['metro.config.js','metro.config.cjs','metro.config.mjs','metro.config.ts'].some(has) || has('app.json') && (has('android/build.gradle') || has('android/build.gradle.kts') || some(/^ios\/[^/]+\.xcodeproj\//)));
  if (flutter && js) return {framework:null,score:null,checks:[],reason:'ambiguous'};
  const framework = flutter ? 'Flutter candidate' : js ? 'React Native candidate' : null;
  if (!framework) return {framework:null,score:null,checks:[]};
  const rules = [
    ['README',matches(/^readme(?:\.[^/]+)?$/i),'Document setup, prerequisites, and development commands.'],
    ['Lockfile',byName(flutter ? ['pubspec.lock'] : lockfiles),flutter ? 'For a Flutter application, generate and commit pubspec.lock with flutter pub get. Reusable packages may intentionally omit it.' : 'Use your chosen package manager to generate and commit its lockfile.'],
    ['Test files',matches(flutter ? /^test\/.*_test\.dart$/ : /(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec))\.[cm]?[jt]sx?$/),'Add meaningful automated tests and run them in CI.'],
    ['GitHub Actions workflow',matches(/^\.github\/workflows\/[^/]+\.ya?ml$/),'Add a workflow that runs your project checks; other CI providers may be valid alternatives.'],
    ['Static analysis configuration',flutter ? byName(['analysis_options.yaml']) : matches(/^(?:eslint\.config\.[^/]+|\.eslintrc(?:\.[^/]+)?|tsconfig\.json)$/),flutter ? 'Configure Dart analysis and run flutter analyze.' : 'Configure ESLint or TypeScript checks and run them in CI.']
  ];
  const diagnostics = rules.map(([label,predicate,recommendation]) => {
    const found = paths.filter(predicate);
    return {label,ok:found.length>0,evidence:found.slice(0,MAX_EVIDENCE),matchCount:found.length,recommendation};
  });
  return {framework,score:diagnostics.filter(d=>d.ok).length*20,checks:diagnostics.map(d=>[d.label,d.ok]),diagnostics,architecture:inspectArchitecture(paths,flutter)};
}

// Only a conservative subset of repository path characters is emitted into Markdown.
const safePath = path => path.slice(0,180).replace(/[^a-zA-Z0-9_./@+-]/g,'?');
export function report(result) {
  if (!result.framework) return result.reason==='ambiguous'
    ? 'Both Flutter and React Native root-level markers detected. No score generated for an ambiguous repository.'
    : 'No supported root-level mobile project detected. Monorepos and projects without recognizable markers are not evaluated.';
  const lines = result.diagnostics.map(d => {
    const evidence=d.evidence.map(p=>'    - '+String.fromCharCode(96)+safePath(p)+String.fromCharCode(96)).join('\n');
    return '- '+(d.ok?'✅':'⚪')+' **'+d.label+'** — '+(d.ok?'+20':'0')+' pts'
      +(d.ok?'\n'+evidence+(d.matchCount>d.evidence.length?'\n    - '+(d.matchCount-d.evidence.length)+' additional matching file(s)':''):'\n    - Suggestion: '+d.recommendation);
  });
  const arch=result.architecture;
  const structural=arch?'\n\n## Architecture Inspector\n\n'+arch.signals.map(s=>'- '+(s.detected?'🔎':'○')+' **'+s.label+'** — '+(s.detected?'Naming signals found':'Not observed')+'\n    - '+s.detail+(s.evidence.length?'\n'+s.evidence.map(p=>'    - '+String.fromCharCode(96)+safePath(p)+String.fromCharCode(96)).join('\n'):'')+'\n    - '+s.recommendation).join('\n')+'\n\n'+arch.note:'';
  return 'Detected: '+result.framework+'\n\nRepository hygiene score: **'+result.score+'/100**\n\n'+lines.join('\n')+'\n\nPresence-only heuristic (20 points per signal). Matching files may be unrelated to the mobile project; Hygiene and architecture checks do not read file contents or execute code. Does not establish architecture quality, security, test coverage, or release readiness.'+structural+dependencyReport(result.dependencies)+reviewReport(result.review);
}

function dependencyReport(d){
 if(!d)return '';
 const heading='\n\n## Dependency Doctor\n\n';
 if(!['analyzed','partial'].includes(d.status))return heading+'Manifest: '+(d.manifest||'not supported')+' — '+d.status+'. '+dependencyNote;
 const counts=Object.entries(d.counts).map(([k,n])=>k+': '+n).join(' · ');
 const findings=d.findings.map(f=>'- '+(f.name?'**'+safePath(f.name)+'** ('+f.group+') — ':'')+f.recommendation).join('\n');
 return heading+'Manifest: '+d.manifest+' · '+d.total+' declaration(s) · '+d.status+'\n\n'+counts+(findings?'\n\n'+findings:'')+(d.omitted?'\n- '+d.omitted+' additional finding(s) omitted.':'')+'\n\n'+dependencyNote+(d.status==='partial'?' Unsupported YAML syntax was skipped; counts are incomplete.':'');
}

function reviewReport(r){
 if(!r)return '';
 const heading='\n\n## Code Review — deterministic preview\n\n';
 if(r.status==='unavailable')return heading+'Diff unavailable or over the fetch limit. Review not performed.';
 const findings=r.findings.map(f=>'- **'+f.rule+'** — '+String.fromCharCode(96)+safePath(f.path)+':'+f.line+String.fromCharCode(96)+' — '+f.message).join('\n');
 return heading+'Status: '+r.status+' · '+r.inspected+' source file(s) inspected · '+r.added+' added line(s) examined.\n\nTest-file changes observed: '+(r.testsChanged?'yes':'no in returned files')+'.'+(findings?'\n\n'+findings:'\n\nNo matching signals in inspected lines.')+(r.omitted?'\n- '+r.omitted+' additional signals omitted.':'')+'\n\nDeterministic text heuristics, not AI, semantic analysis or a security scan. Missing findings do not establish safety; test-file changes do not establish coverage.';
}

// Assign each file to its nearest manifest-bearing ancestor, including non-mobile packages.
// This prevents nested packages from contributing signals to their parent.
const MAX_PROJECTS=4;
const ignoredRoot=/(?:^|\/)(?:node_modules|vendor|build|dist|\.dart_tool|\.git|Pods|generated)(?:\/|$)/;
const regular=e=>e&&e.type==='blob'&&(!e.mode||['100644','100755'].includes(e.mode))&&typeof e.path==='string'&&!e.path.split('/').some(p=>!p||p==='.'||p==='..');
export function projectScope(path,boundaries){
 const parts=path.split('/');
 while(parts.length>1){
  parts.pop();
  const root=parts.join('/');
  if(boundaries.has(root))return root;
 }
 return boundaries.has('')?'':null;
}
export function analyzeRepository(entries,{maxProjects=MAX_PROJECTS}={}){
 if(!Number.isInteger(maxProjects)||maxProjects<1||maxProjects>MAX_PROJECTS)throw Error('Invalid project limit');
 const valid=entries.filter(e=>regular(e)&&!ignoredRoot.test(e.path));
 const scopes=new Map();
 for(const e of valid){
  if(!/(?:^|\/)(?:pubspec\.yaml|package\.json)$/.test(e.path))continue;
  const root=e.path.includes('/')?e.path.slice(0,e.path.lastIndexOf('/')):'';
  if(!scopes.has(root))scopes.set(root,[]);
 }
 for(const e of valid){
  const root=projectScope(e.path,scopes);
  if(root!==null)scopes.get(root).push({...e,path:root?e.path.slice(root.length+1):e.path});
 }
 const projects=[];let ambiguous=0,omitted=0;
 for(const root of [...scopes.keys()].sort()){
  const result=analyze(scopes.get(root));
  if(result.reason==='ambiguous'){ambiguous++;continue;}
  if(!result.framework)continue;
  if(projects.length>=maxProjects){omitted++;continue;}
  projects.push({root:root||'.',result});
 }
 return {projects,boundaries:[...scopes.keys()],ambiguous,omitted,maxProjects};
}
export function reportRepository(repository){
 const {projects,ambiguous,omitted}=repository;
 if(!projects.length)return 'No supported mobile project detected in manifest-bearing scopes.'+(ambiguous?' '+ambiguous+' ambiguous scope(s) excluded.':'');
 const note='Project-local file-presence scores only. Shared workspace lockfiles, root CI and configuration are not inherited by nested projects. No aggregate score.';
 const scopeNote=(ambiguous?' '+ambiguous+' ambiguous scope(s) excluded.':'')+(omitted?' '+omitted+' additional mobile candidate(s) omitted by the '+(repository.maxProjects??MAX_PROJECTS)+'-project limit.':'');
 if(projects.length===1&&projects[0].root==='.'&&!ambiguous&&!omitted)return report(projects[0].result);
 let output='## Mobile project inventory\n\n'+projects.length+' candidate(s) reported.'+scopeNote+'\n\n'+note;
 for(const {root,result} of projects){
  const block='\n\n---\n\n## Project: '+String.fromCharCode(96)+safePath(root)+String.fromCharCode(96)+'\n\n'+report(result);
  if(output.length+block.length>58000){output+='\n\nAdditional project detail omitted because the report size limit was reached.';break;}
  output+=block;
 }
 return output;
}
