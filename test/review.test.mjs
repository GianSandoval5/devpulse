import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectReview} from '../src/review.mjs';
import {analyze,report} from '../src/analyze.mjs';
const patch=(filename,body,status='modified')=>({filename,status,patch:body});
test('review detects added lines and preserves line numbers without source snippets',()=>{
 const r=inspectReview([patch('lib/main.dart','@@ -10,2 +10,3 @@\n-old\n context\n+debugPrint("private-data");\n+// TODO review')]);
 assert.equal(r.status,'analyzed');assert.equal(r.added,2);assert.deepEqual(r.findings.map(f=>[f.rule,f.line]),[['debug',11],['todo',12]]);assert.doesNotMatch(JSON.stringify(r),/private-data/);
});
test('review ignores removed and context lines, generated and test files',()=>{
 const r=inspectReview([patch('src/main.ts','@@ -1,2 +1,2 @@\n-console.log("old");\n eval("context");\n+const x=1;'),patch('src/generated/main.ts','@@ -0,0 +1 @@\n+eval("x")'),patch('src/main.test.ts','@@ -0,0 +1 @@\n+console.log("test")')]);
 assert.equal(r.findings.length,0);assert.equal(r.testsChanged,true);assert.equal(r.inspected,1);
});
test('review detects evaluation and cleartext without exposing literal URL',()=>{
 const r=inspectReview([patch('src/app.ts','@@ -0,0 +1,2 @@\n+eval(input);\n+const u="http://private.example";')]);assert.deepEqual(r.findings.map(f=>f.rule),['dynamic-eval','cleartext']);assert.doesNotMatch(JSON.stringify(r),/private\.example/);
});
test('review is explicitly partial on missing or oversized patches',()=>{
 assert.equal(inspectReview([{filename:'lib/main.dart',status:'modified'}]).status,'partial');
 assert.equal(inspectReview([patch('src/main.ts','x'.repeat(50001))]).status,'partial');
 assert.equal(inspectReview(undefined).status,'unavailable');
});
test('review bounds findings and does not count deleted tests',()=>{
 const r=inspectReview([patch('lib/main.dart','@@ -0,0 +1,40 @@\n'+Array(40).fill('+// TODO').join('\n')),patch('test/main_test.dart','','removed')]);assert.equal(r.findings.length,24);assert.equal(r.omitted,16);assert.equal(r.testsChanged,false);
});
test('review report is neutral evidence and does not alter hygiene score',()=>{
 const r=analyze([{type:'blob',path:'pubspec.yaml'},{type:'blob',path:'lib/main.dart'}]);r.review=inspectReview([patch('lib/main.dart','@@ -0,0 +1 @@\n+print("sensitive");')]);assert.equal(r.score,0);assert.match(report(r),/Code Review/);assert.match(report(r),/not AI/);assert.doesNotMatch(report(r),/sensitive"/);
});
