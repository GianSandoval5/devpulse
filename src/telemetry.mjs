// Only fixed event names and bounded numeric values may enter application telemetry.
const levels=Object.freeze({webhook_completed:'INFO',webhook_duplicate_completed:'INFO',webhook_busy:'WARNING',webhook_failed:'ERROR',queue_accepted:'INFO',queue_failed:'ERROR',worker_completed:'INFO',worker_duplicate:'INFO',worker_busy:'WARNING',worker_failed:'ERROR',worker_invalid:'WARNING',quota_denied:'INFO',quota_reserved:'INFO',quota_reused:'INFO',ai_completed:'INFO',ai_skipped:'INFO',ai_failed:'WARNING',history_saved:'INFO',history_duplicate:'INFO',history_failed:'WARNING',customer_failed:'WARNING'});
const stages=new Set(['claim','analysis','persist','request','customer_request','oauth_exchange','oauth_identity','customer_identity','customer_installations','customer_repositories','customer_analytics']);
const customerReasons=new Set(['incorrect_client_credentials','redirect_uri_mismatch','bad_verification_code','unverified_user_email','access_denied','oauth_http_failure','oauth_rejected','invalid_user_token','token_expiry_required','upstream_failure']);
export function createTelemetry({mode,write=console.log}){
 if(!['sync','queue','worker'].includes(mode))throw Error('Invalid telemetry mode');
 return entry=>{
  if(!entry||!Object.hasOwn(levels,entry.event))return;
  const out={severity:levels[entry.event],component:mode,event:entry.event,schemaVersion:1};
  if(Number.isFinite(entry.durationMs)&&entry.durationMs>=0)out.durationMs=Math.min(Math.round(entry.durationMs),3600000);
  if(stages.has(entry.stage))out.stage=entry.stage;
  if(entry.event==='customer_failed'&&customerReasons.has(entry.reason))out.reason=entry.reason;
  write(JSON.stringify(out));
 };
}
