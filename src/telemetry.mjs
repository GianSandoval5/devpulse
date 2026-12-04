// Only fixed event names and bounded numeric values may enter application telemetry.
const levels=Object.freeze({webhook_completed:'INFO',webhook_duplicate_completed:'INFO',webhook_busy:'WARNING',webhook_failed:'ERROR',queue_accepted:'INFO',queue_failed:'ERROR',worker_completed:'INFO',worker_duplicate:'INFO',worker_busy:'WARNING',worker_failed:'ERROR',worker_invalid:'WARNING',quota_denied:'INFO',quota_reserved:'INFO',quota_reused:'INFO',ai_completed:'INFO',ai_skipped:'INFO',ai_failed:'WARNING',history_saved:'INFO',history_duplicate:'INFO',history_failed:'WARNING'});
const stages=new Set(['claim','analysis','persist','request']);
export function createTelemetry({mode,write=console.log}){
 if(!['sync','queue','worker'].includes(mode))throw Error('Invalid telemetry mode');
 return entry=>{
  if(!entry||!Object.hasOwn(levels,entry.event))return;
  const out={severity:levels[entry.event],component:mode,event:entry.event,schemaVersion:1};
  if(Number.isFinite(entry.durationMs)&&entry.durationMs>=0)out.durationMs=Math.min(Math.round(entry.durationMs),3600000);
  if(stages.has(entry.stage))out.stage=entry.stage;
  write(JSON.stringify(out));
 };
}
