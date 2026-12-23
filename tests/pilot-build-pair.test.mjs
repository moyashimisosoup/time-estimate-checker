import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {comparePilotBuilds,WINDOWS_ORIGIN} from '../evaluation/supabase/compare-pilot-builds.mjs';
const SAFARI='https://synthetic.example.test',config=(origin,extra={})=>({frontendOrigin:origin,projectUrl:'https://synthetic.supabase.co',publishableKey:'sb_publishable_synthetic0000',baseUrl:'https://synthetic.supabase.co/functions/v1/tec-staging-sync/',...extra});
function build(root,name,cfg,{index='<html>same</html>',after}={}){
 const d=join(root,name);mkdirSync(join(d,'sync'),{recursive:true});
 const files={'index.html':index,'sync/client.mjs':'export {};','pilot-config.mjs':'export default '+JSON.stringify(cfg)+';\n','pilot-runtime.json':JSON.stringify(cfg)+'\n'};
 for(const [n,v] of Object.entries(files))writeFileSync(join(d,n),v);
 writeFileSync(join(d,'MANIFEST.json'),JSON.stringify({kind:'tec-isolated-pilot',sdk:'1',files:Object.fromEntries(Object.entries(files).map(([n,v])=>[n,createHash('sha256').update(v).digest('hex')]))}));
 after?.(d);return d;
}
test('Safari and Windows folders must be one candidate with only the origin different',()=>{
 const root=mkdtempSync(join(tmpdir(),'tec-pair-'));let i=0;const b=(c,o)=>build(root,'b'+i++,c,o);
 try{
  const s=b(config(SAFARI)),w=b(config(WINDOWS_ORIGIN)),ok=comparePilotBuilds(s,w,SAFARI);assert.equal(ok.enabled,true);
  assert.doesNotMatch(JSON.stringify(ok),/publishable|supabase/);
  const off=comparePilotBuilds(b(null),b(null));assert.equal(off.enabled,false);assert.equal(off.fingerprint,ok.fingerprint);
  for(const [x,y,origin,reason] of [
   [s,b(config(WINDOWS_ORIGIN),{index:'<html>other</html>'}),SAFARI,/different candidate: index/],
   [s,b(null),SAFARI,/only one side/],[s,s,SAFARI,/Windows origin/],[w,w,WINDOWS_ORIGIN,/Safari origin/],[s,w,'https://other.example.test',/Safari origin/],
   [s,b(config(WINDOWS_ORIGIN,{publishableKey:'sb_publishable_another00000'})),SAFARI,/publishableKey/],
   [s,b(config(WINDOWS_ORIGIN,{serviceKey:'x'})),SAFARI,/configuration fields/],
   [s,b(config(WINDOWS_ORIGIN),{after:d=>writeFileSync(join(d,'sync/client.mjs'),'changed')}),SAFARI,/changed after build/],
   [s,b(config(WINDOWS_ORIGIN),{after:d=>writeFileSync(join(d,'extra.js'),'x')}),SAFARI,/file list/]
  ])assert.throws(()=>comparePilotBuilds(x,y,origin),reason);
 }finally{rmSync(root,{recursive:true,force:true});}
});
