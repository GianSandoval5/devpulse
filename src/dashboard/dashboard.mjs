import {analyzeRepository,reportRepository} from '/assets/analyzer.mjs';
import {inspectDependencies} from '/assets/dependencies.mjs';
const samples={flutter:['pubspec.yaml','lib/main.dart','README.md','test/widget_test.dart','.github/workflows/ci.yml','analysis_options.yaml','lib/features/auth/domain/entities/user.dart','lib/features/auth/data/repositories/user_repository.dart','lib/features/auth/presentation/views/login_view.dart','lib/features/auth/presentation/bloc/login_bloc.dart','lib/core/di/injection.dart'],react:['package.json','metro.config.js','README.md','yarn.lock','src/App.tsx','src/App.test.tsx','src/features/profile/models/user.ts','src/features/profile/views/ProfileView.tsx','src/features/profile/viewmodels/ProfileViewModel.ts','src/store/profileStore.ts'],unsupported:['README.md','package.json','src/server.mjs']};
samples.monorepo=['README.md','.github/workflows/ci.yml','apps/flutter/pubspec.yaml','apps/flutter/lib/main.dart','apps/flutter/README.md','apps/flutter/pubspec.lock','apps/flutter/test/widget_test.dart','apps/flutter/analysis_options.yaml','apps/react/package.json','apps/react/metro.config.js','apps/react/src/App.tsx','apps/react/src/App.test.tsx','apps/react/README.md','packages/shared/package.json','packages/shared/src/index.ts'];
const sampleManifests={flutter:'name: demo\ndependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.2.0\n  example_package: any\ndev_dependencies:\n  flutter_test:\n    sdk: flutter\n',react:JSON.stringify({name:'demo',dependencies:{react:'19.0.0','react-native':'0.80.0','example-package':'*'},devDependencies:{typescript:'^5.0.0'}},null,2)};
const labels=['README','Lockfile','Archivos de pruebas','GitHub Actions','Configuración de análisis'];
const $=id=>document.getElementById(id);
let current=null,inventory=null;
function el(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;}
function render(result){
 current=result;$('signals').replaceChildren();$('copy-status').textContent='';
 $('framework').textContent=result.framework||'No evaluado';
 $('score').textContent=result.score??'—';$('arc').setAttribute('stroke-dasharray',(result.score??0)+' 100');
 $('verdict').textContent=result.score===null?'Sin puntuación':result.score/20+' de 5 señales';
 $('detail').textContent=result.score===null?(result.reason==='ambiguous'?'Señales de ambos frameworks; estructura ambigua.':'No se detectaron marcadores móviles compatibles.'):'Indicador de presencia de archivos. No es una auditoría de calidad.';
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
 const dep=$('dependency-results');dep.replaceChildren();
 if(result.dependencies){
  const d=result.dependencies;
  const section=el('section','','architecture-panel');
  section.append(el('p','03 / MANIFEST ANALYSIS','eyebrow'),el('h3','Dependency Doctor'),el('p','Solo declaraciones; sin consulta de registros ni vulnerabilidades.','muted'));
  const statuses={'not-provided':'Pega el contenido del manifiesto para analizarlo.',invalid:'Manifiesto inválido o no compatible.','too-large':'Manifiesto demasiado grande.',unsupported:'Framework no compatible.',partial:'Análisis parcial: sintaxis YAML no compatible.',analyzed:'Manifiesto analizado.'};
  section.append(el('p',statuses[d.status]||d.status));
  if(d.counts){
   section.append(el('p',d.manifest+' · '+d.total+' declaraciones','muted'));
   const labels={exact:'Exactas',range:'Rangos',unbounded:'Sin restricción',external:'Externas o Git',local:'Locales',sdk:'SDK',unrecognized:'No clasificadas'};
   for(const [kind,count] of Object.entries(d.counts)){
    const row=el('div','','signal');row.append(el('div',labels[kind]+': '+count,'signal-head'));section.append(row);
   }
   for(const f of d.findings){
    const row=el('div','','signal');row.append(el('div',f.name||'Overrides / resolutions','signal-head'),el('p',f.recommendation));section.append(row);
   }
   if(d.omitted)section.append(el('p',d.omitted+' hallazgos adicionales omitidos.'));
  }
  dep.append(section);
 }
 $('copy').disabled=false;
}
function run(){
 $('error').textContent='';
 const raw=$('paths').value.split(/\r?\n/).filter(x=>x.trim());
 if(raw.length>5000||raw.some(x=>x.length>1024||x.includes('\0'))){$('error').textContent='Usa hasta 5,000 rutas de 1,024 caracteres como máximo.';return;}
 if(!raw.length){$('error').textContent='Introduce al menos una ruta.';return;}
 inventory=analyzeRepository(raw.map(path=>({type:'blob',mode:'100644',path:path.trim().replace(/^\.\//,'')})));
 const selector=$('project-select');selector.replaceChildren();
 const count=inventory.projects.length;
 $('project-info').textContent=count+' proyecto(s) candidato(s).'+(inventory.omitted?' '+inventory.omitted+' omitido(s) por límite.':'')+(inventory.ambiguous?' '+inventory.ambiguous+' ámbito(s) ambiguo(s) excluido(s).':'')+(count>1?' Los manifiestos manuales se analizan solo en modo de un proyecto; las señales compartidas no se heredan.':'');
 selector.disabled=count<2;
 for(const [i,p] of inventory.projects.entries()){
  const option=el('option',p.root+' — '+p.result.framework+' · '+p.result.score+'/100');option.value=String(i);selector.append(option);
 }
 if(count===1)inventory.projects[0].result.dependencies=inspectDependencies(inventory.projects[0].result.framework,$('manifest').value);
 render(count?inventory.projects[0].result:{framework:null,score:null,reason:inventory.ambiguous?'ambiguous':undefined});
 $('copy').disabled=!count;

}
for(const b of document.querySelectorAll('[data-sample]'))b.addEventListener('click',()=>{for(const a of document.querySelectorAll('[data-sample]'))a.setAttribute('aria-pressed',String(a===b));$('paths').value=samples[b.dataset.sample].join('\n');$('manifest').value=sampleManifests[b.dataset.sample]||'';run();});
$('project-select').addEventListener('change',()=>{if(inventory){const project=inventory.projects[Number($('project-select').value)];if(project)render(project.result);}});
function invalidate(){inventory=null;$('project-select').replaceChildren();$('project-select').disabled=true;$('project-info').textContent='';for(const b of document.querySelectorAll('[data-sample]'))b.setAttribute('aria-pressed','false');$('copy').disabled=true;current=null;$('score').textContent='—';$('arc').setAttribute('stroke-dasharray','0 100');$('framework').textContent='Sin analizar';$('verdict').textContent='Cambios sin analizar';$('detail').textContent='Pulsa Analizar estructura para actualizar.';$('signals').replaceChildren();$('architecture').replaceChildren();$('dependency-results').replaceChildren();$('copy-status').textContent='';}
$('paths').addEventListener('input',invalidate);
$('manifest').addEventListener('input',invalidate);
$('analysis-form').addEventListener('submit',e=>{e.preventDefault();run();});
$('copy').addEventListener('click',async()=>{if(!current||!inventory)return;try{await navigator.clipboard.writeText(reportRepository(inventory));$('copy-status').textContent='Informe copiado.';}catch{$('copy-status').textContent='No se pudo acceder al portapapeles.';}});
document.querySelector('[data-sample="flutter"]').click();
