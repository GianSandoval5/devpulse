import {analyze,report} from '/assets/analyzer.mjs';
const samples={flutter:['pubspec.yaml','lib/main.dart','README.md','test/widget_test.dart','.github/workflows/ci.yml','analysis_options.yaml','lib/features/auth/domain/entities/user.dart','lib/features/auth/data/repositories/user_repository.dart','lib/features/auth/presentation/views/login_view.dart','lib/features/auth/presentation/bloc/login_bloc.dart','lib/core/di/injection.dart'],react:['package.json','metro.config.js','README.md','yarn.lock','src/App.tsx','src/App.test.tsx','src/features/profile/models/user.ts','src/features/profile/views/ProfileView.tsx','src/features/profile/viewmodels/ProfileViewModel.ts','src/store/profileStore.ts'],unsupported:['README.md','package.json','src/server.mjs']};
const labels=['README','Lockfile','Archivos de pruebas','GitHub Actions','Configuración de análisis'];
const $=id=>document.getElementById(id);
let current=null;
function el(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;}
function render(result){
 current=result;$('signals').replaceChildren();$('copy-status').textContent='';
 $('framework').textContent=result.framework||'No evaluado';
 $('score').textContent=result.score??'—';$('arc').setAttribute('stroke-dasharray',(result.score??0)+' 100');
 $('verdict').textContent=result.score===null?'Sin puntuación':result.score/20+' de 5 señales';
 $('detail').textContent=result.score===null?(result.reason==='ambiguous'?'Señales de ambos frameworks; estructura ambigua.':'No se detectaron marcadores móviles compatibles en la raíz.'):'Indicador de presencia de archivos. No es una auditoría de calidad.';
 for(const [i,d] of (result.diagnostics||[]).entries()){
  const row=el('div','','signal'),head=el('div','','signal-head'),color=d.ok?'good':'missing';
  head.append(el('span',d.ok?'✓':'○',color),el('span',labels[i]),el('span',d.ok?'+20 pts':'0 pts',color));row.append(head);
  if(d.ok){for(const path of d.evidence){const p=el('p','');p.append(el('code',path));row.append(p);}if(d.matchCount>d.evidence.length)row.append(el('p','+'+(d.matchCount-d.evidence.length)+' archivos coincidentes'));}
  else row.append(el('p',d.recommendation));
  $('signals').append(row);
 }
 const architecture=$('architecture');architecture.replaceChildren();
 if(result.architecture){
  const section=el('section','','architecture-panel');
  section.append(el('p','02 / STRUCTURAL SIGNALS','eyebrow'),el('h3','Architecture Inspector'),el('p','Señales por nombre de archivo y carpeta; no certifican la arquitectura.','muted'));
  const labels={clean:'Clean Architecture',features:'Feature First',mvvm:'MVVM',layers:'Separación por capas',state:'Gestión de estado',di:'Inyección de dependencias'};
  for(const s of result.architecture.signals){
   const row=el('div','','signal'),head=el('div','','signal-head');
   head.append(el('span',s.detected?'✓':'○',s.detected?'good':'muted'),el('span',labels[s.id]),el('span',s.detected?'Indicio':'No observado',s.detected?'good':'muted'));row.append(head);
   row.append(el('p',s.detail));
   for(const path of s.evidence){const p=el('p','');p.append(el('code',path));row.append(p);}
   row.append(el('p',s.recommendation));section.append(row);
  }
  architecture.append(section);
 }
 $('copy').disabled=false;
}
function run(){
 $('error').textContent='';
 const raw=$('paths').value.split(/\r?\n/).filter(x=>x.trim());
 if(raw.length>5000||raw.some(x=>x.length>1024||x.includes('\0'))){$('error').textContent='Usa hasta 5,000 rutas de 1,024 caracteres como máximo.';return;}
 if(!raw.length){$('error').textContent='Introduce al menos una ruta.';return;}
 render(analyze(raw.map(path=>({type:'blob',mode:'100644',path:path.trim().replace(/^\.\//,'')}))));
}
for(const b of document.querySelectorAll('[data-sample]'))b.addEventListener('click',()=>{for(const a of document.querySelectorAll('[data-sample]'))a.setAttribute('aria-pressed',String(a===b));$('paths').value=samples[b.dataset.sample].join('\n');run();});
$('paths').addEventListener('input',()=>{for(const b of document.querySelectorAll('[data-sample]'))b.setAttribute('aria-pressed','false');$('copy').disabled=true;current=null;$('score').textContent='—';$('arc').setAttribute('stroke-dasharray','0 100');$('framework').textContent='Sin analizar';$('verdict').textContent='Cambios sin analizar';$('detail').textContent='Pulsa Analizar estructura para actualizar.';$('signals').replaceChildren();$('architecture').replaceChildren();$('copy-status').textContent='';});
$('analysis-form').addEventListener('submit',e=>{e.preventDefault();run();});
$('copy').addEventListener('click',async()=>{if(!current)return;try{await navigator.clipboard.writeText(report(current));$('copy-status').textContent='Informe copiado.';}catch{$('copy-status').textContent='No se pudo acceder al portapapeles.';}});
document.querySelector('[data-sample="flutter"]').click();
