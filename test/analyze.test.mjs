import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync,createVerify} from 'node:crypto';
import {analyze,report} from '../src/analyze.mjs';
import {validSignature,appJwt} from '../src/github.mjs';
const files=(...paths)=>paths.map(path=>({type:'blob',path}));
test('Flutter complete hygiene signals',()=>{const r=analyze(files('pubspec.yaml','lib/main.dart','README.md','pubspec.lock','test/widget_test.dart','.github/workflows/ci.yml','analysis_options.yaml'));assert.equal(r.score,100);assert.match(report(r),/Presence-only/);});
test('React Native candidate partial',()=>{const r=analyze(files('package.json','metro.config.js','src/x.test.ts','yarn.lock'));assert.equal(r.score,40);assert.match(r.framework,/React Native/);});
test('unsupported project has no score',()=>assert.equal(analyze(files('package.json')).score,null));
test('directories do not count as files',()=>assert.equal(analyze([{type:'tree',path:'pubspec.yaml'},...files('lib/main.dart')]).score,null));
test('signature checks original bytes',()=>{const body=Buffer.from('{"hello":1}');const sig='sha256='+createHmac('sha256','secret').update(body).digest('hex');assert.equal(validSignature(body,sig,'secret'),true);assert.equal(validSignature(Buffer.from('{}'),sig,'secret'),false);assert.equal(validSignature(body,'bad','secret'),false);});
test('JWT has valid RS256 signature and claims',()=>{const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const [h,p,s]=appJwt('123',privateKey,1000).split('.');assert.equal(createVerify('RSA-SHA256').update(h+'.'+p).end().verify(publicKey,Buffer.from(s,'base64url')),true);assert.deepEqual(JSON.parse(Buffer.from(p,'base64url')),{iat:940,exp:1540,iss:'123'});});

test('v0.2 reports bounded evidence and actionable missing signals',()=>{
  const r=analyze(files('pubspec.yaml','lib/main.dart','README.md','test/a_test.dart','test/b_test.dart','test/c_test.dart','test/d_test.dart'));
  const d=r.diagnostics.find(x=>x.label==='Test files');
  assert.equal(d.matchCount,4);assert.equal(d.evidence.length,3);
  assert.match(report(r),/additional matching file/);assert.match(report(r),/flutter pub get/);
  assert.match(report(r),/Matching files may be unrelated/);
});
test('v0.2 ignores symlink and submodule entries',()=>{
  const r=analyze([...files('pubspec.yaml','lib/main.dart'),{type:'blob',mode:'120000',path:'README.md'},{type:'commit',mode:'160000',path:'pubspec.lock'}]);
  assert.equal(r.score,0);
});
test('v0.2 avoids scoring ambiguous mixed framework markers',()=>{
  const r=analyze(files('pubspec.yaml','lib/main.dart','package.json','metro.config.js'));
  assert.equal(r.score,null);assert.match(report(r),/ambiguous/);
});
test('v0.2 sanitizes untrusted path text for Markdown',()=>{
  const r=analyze(files('pubspec.yaml','lib/main.dart','test/<img>_test.dart'));
  assert.doesNotMatch(report(r),/<img>/);assert.match(report(r),/\?img\?_test\.dart/);
});
test('v0.2 recognizes Metro mjs marker',()=>{
  assert.match(analyze(files('package.json','metro.config.mjs')).framework,/React Native/);
});
