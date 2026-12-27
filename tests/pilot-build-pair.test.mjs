import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {comparePilotBuilds,WINDOWS_ORIGIN} from '../evaluation/supabase/compare-pilot-builds.mjs';
import {prepareWindowsPilot,PILOT_PROFILE} from '../evaluation/supabase/prepare-windows-pilot.mjs';import {readFileSync,cpSync,existsSync} from 'node:fs';import {fileURLToPath} from 'node:url';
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
test('the Windows trial is assembled only from the same candidate and only with a separate profile',()=>{
 const root=mkdtempSync(join(tmpdir(),'tec-win-'));let i=0;
 const pack=(cfg,{dll=PILOT_PROFILE,...o}={})=>{const d=join(root,'p'+i++);mkdirSync(d);writeFileSync(join(d,'TimeEstimateChecker.exe'),'x');writeFileSync(join(d,'TimeEstimateChecker.dll'),Buffer.from(dll,'utf16le'));cpSync(build(root,'a'+i++,cfg,o),join(d,'assets'),{recursive:true});return d;};
 try{
  const off=pack(null),win=build(root,'win',config(WINDOWS_ORIGIN)),out=join(root,'out'),r=prepareWindowsPilot(off,win,out);
  assert.equal(r.ready,true);assert.doesNotMatch(JSON.stringify(r),/publishable|supabase/);
  assert.equal(r.fingerprint,comparePilotBuilds(build(root,'saf',config(SAFARI)),win,SAFARI).fingerprint);
  assert.equal(JSON.parse(readFileSync(join(out,'assets/pilot-runtime.json'),'utf8')).frontendOrigin,WINDOWS_ORIGIN);
  assert.equal(readFileSync(join(off,'assets/pilot-runtime.json'),'utf8').trim(),'null','input unchanged');
  const inRepo=fileURLToPath(new URL('../tec-must-not-exist',import.meta.url));
  for(const [p,w,o,reason] of [
   [off,win,out,/already exists/],[off,win,inRepo,/outside the repository/],[off,win,join(off,'x'),/outside the repository/],
   [pack(null,{dll:'TimeEstimateChecker'}),win,join(root,'n1'),/separate trial profile/],[pack(config(WINDOWS_ORIGIN)),win,join(root,'n2'),/disabled build/],
   [off,build(root,'s2',config(SAFARI)),join(root,'n3'),/enabled Windows build/],[off,build(root,'s3',null),join(root,'n4'),/enabled Windows build/],
   [off,build(root,'s4',config(WINDOWS_ORIGIN),{index:'<html>other</html>'}),join(root,'n5'),/different candidate/]
  ]){assert.throws(()=>prepareWindowsPilot(p,w,o),reason);if(o!==out)assert.equal(existsSync(o),false);}
 }finally{rmSync(root,{recursive:true,force:true});}
});
