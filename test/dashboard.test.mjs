import test from 'node:test';
import assert from 'node:assert/strict';
import {serveDashboard} from '../src/dashboard.mjs';
function request(url,method='GET'){const out={};out.handled=serveDashboard({url,method},{writeHead:(status,headers)=>Object.assign(out,{status,headers}),end:body=>out.body=body});return out;}
test('dashboard serves HTML with strict security headers',()=>{const r=request('/');assert.equal(r.status,200);assert.match(r.body.toString(),/DevPulse Mobile/);assert.match(r.headers['Content-Security-Policy'],/connect-src 'none'/);assert.equal(r.headers['X-Content-Type-Options'],'nosniff');});
test('dashboard serves explicit assets and the shared analyzer',()=>{for(const url of ['/assets/dashboard.css','/assets/dashboard.mjs','/assets/analyzer.mjs','/assets/pulse.svg'])assert.equal(request(url).status,200);assert.match(request('/assets/analyzer.mjs').body.toString(),/export function analyze/);});
test('dashboard rejects arbitrary paths and leaves webhook and health untouched',()=>{for(const path of ['/assets/../server.mjs','/assets/%2e%2e/server.mjs','/secrets/github/private-key.pem','/health','/webhook'])assert.equal(request(path).handled,false);assert.equal(request('/','POST').handled,false);});
test('dashboard supports HEAD and cache-busting query strings',()=>{const r=request('/assets/dashboard.css?v=1','HEAD');assert.equal(r.status,200);assert.equal(r.body,undefined);});

test('plans page is a preview without checkout or self-service grants',()=>{
 const r=request('/plans');assert.equal(r.status,200);
 const html=r.body.toString();assert.match(html,/No disponible para compra/);assert.match(html,/9\.99/);assert.match(html,/Sin compras habilitadas/);
 assert.equal(request('/plans','POST').handled,false);assert.equal(request('/assets/subscriptions.mjs').handled,false);
});
