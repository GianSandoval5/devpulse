import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeRepository,reportRepository,projectScope} from '../src/analyze.mjs';
const files=(...paths)=>paths.map(path=>({type:'blob',mode:'100644',path}));
test('mixed monorepo keeps project scores and evidence separate',()=>{
 const r=analyzeRepository(files('README.md','.github/workflows/ci.yml','apps/a/pubspec.yaml','apps/a/lib/main.dart','apps/a/README.md','apps/b/package.json','apps/b/metro.config.js','apps/b/yarn.lock'));
 assert.deepEqual(r.projects.map(p=>[p.root,p.result.framework,p.result.score]),[['apps/a','Flutter candidate',20],['apps/b','React Native candidate',20]]);
 assert.match(reportRepository(r),/No aggregate score/);
 assert.match(reportRepository(r),/apps\/a/);
});
test('nested unsupported package does not inflate parent tests',()=>{
 const r=analyzeRepository(files('package.json','metro.config.js','packages/shared/package.json','packages/shared/src/a.test.ts','packages/shared/README.md'));
 assert.equal(r.projects.length,1);assert.equal(r.projects[0].result.score,0);
 assert.equal(projectScope('packages/shared/src/a.test.ts',new Set(r.boundaries)),'packages/shared');
});
test('nested mobile package is separated from mobile root',()=>{
 const r=analyzeRepository(files('pubspec.yaml','lib/main.dart','examples/demo/pubspec.yaml','examples/demo/lib/main.dart','examples/demo/test/widget_test.dart'));
 assert.deepEqual(r.projects.map(p=>[p.root,p.result.score]),[['.',0],['examples/demo',20]]);
});
test('ambiguous scopes, ignored vendor folders and symlinks are not scored',()=>{
 const r=analyzeRepository([...files('pubspec.yaml','lib/main.dart','package.json','metro.config.js','node_modules/app/package.json','node_modules/app/metro.config.js','apps/a/lib/main.dart'),{type:'blob',mode:'120000',path:'apps/a/pubspec.yaml'}]);
 assert.equal(r.projects.length,0);assert.equal(r.ambiguous,1);assert.match(reportRepository(r),/ambiguous/);
});
test('limits project inventory and reports omitted candidates',()=>{
 const r=analyzeRepository(files(...Array.from({length:6},(_,i)=>['apps/a'+i+'/pubspec.yaml','apps/a'+i+'/lib/main.dart']).flat()));
 assert.equal(r.projects.length,4);assert.equal(r.omitted,2);assert.match(reportRepository(r),/2 additional/);
});
test('single root preserves original score report',()=>{
 const r=analyzeRepository(files('pubspec.yaml','lib/main.dart','README.md'));assert.equal(r.projects[0].root,'.');assert.match(reportRepository(r),/20\/100/);assert.doesNotMatch(reportRepository(r),/project inventory/);
});
test('scope lookup uses exact path segments and rejects traversal input',()=>{
 const r=analyzeRepository(files('apps/a/pubspec.yaml','apps/a/lib/main.dart','apps/ab/pubspec.yaml','apps/ab/lib/main.dart','apps/a/../README.md'));
 const set=new Set(r.boundaries);assert.equal(projectScope('apps/ab/src/a.ts',set),'apps/ab');assert.equal(projectScope('apps/abc/a.ts',set),null);assert.equal(r.projects[0].result.score,0);
});
