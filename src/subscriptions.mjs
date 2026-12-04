// Private beta grants only. No Marketplace purchases, customer input or payment verification.
const validId=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export function createSubscriptionManager(raw=''){
 const grants=new Map();
 if(raw!==''){
  if(typeof raw!=='string'||raw.length>4096)throw Error('Invalid private grant configuration');
  let list;try{list=JSON.parse(raw);}catch{throw Error('Invalid private grant configuration');}
  if(!Array.isArray(list)||list.length>10)throw Error('Invalid private grant configuration');
  for(const grant of list){
   if(!grant||!validId(grant.installation)||grants.has(grant.installation)||typeof grant.expiresAt!=='string'||!iso.test(grant.expiresAt))throw Error('Invalid private grant');
   const expires=Date.parse(grant.expiresAt);
   if(!Number.isFinite(expires)||new Date(expires).toISOString()!==grant.expiresAt)throw Error('Invalid private grant expiry');
   grants.set(grant.installation,expires);
  }
 }
 return (installation,now)=>{
  if(!validId(installation)||!Number.isFinite(now))throw Error('Invalid subscription lookup');
  const expiry=grants.get(installation);
  // Expired grants, or grants more than 30 days ahead, never elevate a plan.
  return expiry>now&&expiry<=now+30*86400000?'professional':'community';
 };
}
export const planName=plan=>plan==='professional'?'Professional (private beta grant)':'Community';
