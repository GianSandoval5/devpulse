import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectDependencies,MAX_MANIFEST_BYTES} from '../src/dependencies.mjs';
import {analyze,report} from '../src/analyze.mjs';
const npm=m=>inspectDependencies('React Native candidate',JSON.stringify(m));
const dart=s=>inspectDependencies('Flutter candidate',s);
test('classifies npm declarations and overrides without raw values',()=>{
 const d=npm({dependencies:{react:'19.0.0',foo:'*',bar:'https://user:secret@example.test/package',baz:'^1.0.0'},devDependencies:{typescript:'workspace:*'},overrides:{react:'19.0.0'}});
 assert.equal(d.status,'analyzed');assert.equal(d.total,5);assert.deepEqual(d.counts,{exact:1,range:1,unbounded:1,external:1,local:1,sdk:0,unrecognized:0});assert.equal(d.overrides,true);assert.doesNotMatch(JSON.stringify(d),/secret|example\.test/);
});
test('classifies common Flutter dependency blocks',()=>{
 const d=dart('name: demo\ndependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.2.0\n  foo: any\n  bar:\n    git:\n      url: https://secret.example/repo\n  local:\n    path: ../local\ndev_dependencies:\n  flutter_test:\n    sdk: flutter\n');
 assert.equal(d.status,'analyzed');assert.equal(d.total,6);assert.equal(d.counts.sdk,2);assert.equal(d.counts.external,1);assert.equal(d.counts.local,1);assert.equal(d.counts.unbounded,1);assert.doesNotMatch(JSON.stringify(d),/secret\.example/);
});
test('unsupported YAML constructs are partial',()=>{assert.equal(dart('dependencies: {foo: any}').status,'partial');assert.equal(dart('dependencies:\n  foo: &alias 1.0.0').status,'partial');});
test('invalid and oversized manifests are explicit',()=>{assert.equal(inspectDependencies('React Native candidate','{').status,'invalid');assert.equal(npm({dependencies:{foo:{}}}).status,'invalid');assert.equal(dart('x'.repeat(MAX_MANIFEST_BYTES+1)).status,'too-large');assert.equal(dart('').status,'not-provided');});
test('caps findings and rejects unsafe package names',()=>{const d=npm({dependencies:Object.fromEntries(Array.from({length:40},(_,i)=>['pkg'+i,'*']))});assert.equal(d.findings.length,20);assert.equal(d.omitted,20);assert.equal(npm({dependencies:{'<script>':'*'}}).status,'invalid');});
test('does not publish raw specifiers in GitHub report',()=>{const r=analyze(['package.json','metro.config.js'].map(path=>({type:'blob',path})));r.dependencies=npm({dependencies:{foo:'https://secret.example/pkg'}});assert.match(report(r),/Dependency Doctor/);assert.doesNotMatch(report(r),/secret\.example/);assert.equal(r.score,0);});
test('duplicate Dart dependency names are rejected',()=>assert.equal(dart('dependencies:\n  foo: any\n  foo: 1.0.0').status,'invalid'));
