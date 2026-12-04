// Proposed service tiers. Community admission can be enabled on the private worker. Paid billing is not connected.
// Never accept a plan name or usage counter directly from a customer request.
export const PLANS=Object.freeze({
 community:Object.freeze({monthlyAnalyses:50,monthlyRepositories:2,maxProjects:2,monthlyAiReviews:0}),
 professional:Object.freeze({monthlyAnalyses:1000,monthlyRepositories:15,maxProjects:4,monthlyAiReviews:50})
});
export function utcMonth(timestamp){
 if(!Number.isFinite(timestamp))throw Error('Invalid usage timestamp');
 const date=new Date(timestamp);
 if(!Number.isFinite(date.getTime()))throw Error('Invalid usage timestamp');
 return date.toISOString().slice(0,7);
}
export function effectivePlan(entitlement,now=Date.now()){
 // Paid entitlements must ultimately come from a reconciled server-side Marketplace record.
 if(entitlement?.plan==='professional'&&entitlement?.verified===true&&Number.isFinite(entitlement.validUntil)&&entitlement.validUntil>now)return 'professional';
 return 'community';
}
export function decideAdmission({plan='community',analyses,repositoryCount,repositorySeen}){
 if(!Object.hasOwn(PLANS,plan))throw Error('Unknown plan');
 if(![analyses,repositoryCount].every(v=>Number.isSafeInteger(v)&&v>=0)||typeof repositorySeen!=='boolean')throw Error('Invalid usage counters');
 const limit=PLANS[plan];
 if(analyses>=limit.monthlyAnalyses)return {allowed:false,reason:'monthly-analysis-limit'};
 if(!repositorySeen&&repositoryCount>=limit.monthlyRepositories)return {allowed:false,reason:'monthly-repository-limit'};
 return {allowed:true,remainingAnalyses:limit.monthlyAnalyses-analyses-1,maxProjects:limit.maxProjects};
}
