import test from 'node:test';
import assert from 'node:assert/strict';
import {PLANS,utcMonth,effectivePlan,decideAdmission} from '../src/plans.mjs';
test('community limit is inclusive and unknown paid entitlement falls back to community',()=>{
 assert.equal(effectivePlan({plan:'professional',verified:false,validUntil:9999},1),'community');
 assert.equal(effectivePlan({plan:'professional',verified:true,validUntil:1},1),'community');
 assert.equal(effectivePlan(null,1),'community');
 assert.equal(effectivePlan({plan:'professional',verified:true,validUntil:9999},1),'professional');
 assert.equal(decideAdmission({analyses:49,repositoryCount:2,repositorySeen:true}).remainingAnalyses,0);
 assert.equal(decideAdmission({analyses:50,repositoryCount:1,repositorySeen:true}).reason,'monthly-analysis-limit');
});
test('repository limit counts new distinct repositories in UTC month',()=>{
 assert.equal(decideAdmission({analyses:1,repositoryCount:2,repositorySeen:false}).reason,'monthly-repository-limit');
 assert.equal(decideAdmission({analyses:1,repositoryCount:2,repositorySeen:true}).allowed,true);
 assert.equal(utcMonth(Date.UTC(2026,11,31,23,59,59)),'2026-12');
 assert.equal(utcMonth(Date.UTC(2027,0,1)),'2027-01');
});
test('professional has bounded limits and no unlimited entitlement',()=>{
 assert.equal(decideAdmission({plan:'professional',analyses:999,repositoryCount:15,repositorySeen:true}).remainingAnalyses,0);
 assert.equal(decideAdmission({plan:'professional',analyses:1000,repositoryCount:15,repositorySeen:true}).allowed,false);
 assert.equal(PLANS.professional.monthlyAiReviews,50);
 assert.equal(PLANS.community.monthlyAiReviews,0);
});
test('invalid counters and unknown plans fail closed',()=>{
 assert.throws(()=>decideAdmission({plan:'unknown',analyses:0,repositoryCount:0,repositorySeen:false}));
 assert.throws(()=>decideAdmission({analyses:-1,repositoryCount:0,repositorySeen:false}));
 assert.throws(()=>decideAdmission({analyses:0,repositoryCount:0,repositorySeen:'true'}));
});
