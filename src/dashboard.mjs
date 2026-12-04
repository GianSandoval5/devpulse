import {readFileSync} from 'node:fs';
const assets=new Map([
 ['/', ['text/html; charset=utf-8','./dashboard/index.html']],
 ['/privacy',['text/html; charset=utf-8','./dashboard/privacy.html']],
 ['/plans',['text/html; charset=utf-8','./dashboard/plans.html']],
 ['/beta',['text/html; charset=utf-8','./dashboard/beta.html']],
 ['/assets/dashboard.css',['text/css; charset=utf-8','./dashboard/dashboard.css']],
 ['/assets/dashboard.mjs',['text/javascript; charset=utf-8','./dashboard/dashboard.mjs']],
 ['/assets/analyzer.mjs',['text/javascript; charset=utf-8','./analyze.mjs']],
 ['/assets/dependencies.mjs',['text/javascript; charset=utf-8','./dependencies.mjs']],
 ['/assets/pulse.svg',['image/svg+xml','./dashboard/pulse.svg']]
].map(([path,[type,file]])=>[path,{type,body:readFileSync(new URL(file,import.meta.url))}]));
export function serveDashboard(req,res){
 const asset=assets.get(req.url?.split('?')[0]);
 if(!asset||!['GET','HEAD'].includes(req.method))return false;
 res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()'});
 res.end(req.method==='HEAD'?undefined:asset.body);return true;
}
