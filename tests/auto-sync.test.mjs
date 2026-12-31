// Two devices and a synthetic server. No network, no real account, fictional records only.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {archiveAdapter} from "../sync/archive.mjs";
import {archiveFetch,archiveReferenceStore} from "../sync/archive-wire.mjs";
import {autoSync} from "../sync/auto-sync.mjs";
import {LoginRequired} from "../sync/google-login.mjs";
import {checkSyncConfig} from "../sync/google-entry.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const copy=x=>JSON.parse(JSON.stringify(x)),adapter=archiveAdapter(core);
const IDS={A:"11111111-1111-4111-8111-111111111111",B:"22222222-2222-4222-8222-222222222222"};
const record=(id,ms=60000)=>copy(core.transition(core.start(id,"work "+id,60000,1000,"Asia/Tokyo",-540),"complete",1000+ms));
const edit=(r,title,at=2000000)=>copy(core.revise(r,{title,endAt:r.endAt,analysisExcluded:false},at));
const trial=id=>copy(core.makeTrial(id,60000,1000,{p50:60000,p80:90000,n:5,scope:"all"}));
function world(){
 const w={t:1800000000000,store:archiveReferenceStore(core),pushes:0};
 const verify=async token=>{const s=IDS[token.split(".")[0]];return s?{subject:s,expiresAt:Math.floor(w.t/1000)+900}:null;};
 const handler=archiveFetch({core,verifyIdentity:verify,archiveStore:w.store});
 w.server=(who="A")=>w.store.pull(IDS[who],0,500);
 // window: another window of the same device, sharing its records, login and outbox.
 w.device=(records=[],{trials=[],active=null,window=null}={})=>{
  const own={state:{schema_version:1,active,records:copy(records),predictionTrials:copy(trials)},who:null},shared=window?.shared??own;
  const d={shared,net:true,draft:false,applied:0,timers:[],hook:null};
  for(const k of ["state","who"])Object.defineProperty(d,k,{get:()=>shared[k],set:v=>{shared[k]=v;}});
  const memory=shared.memory??=new Map(),boxes=shared.boxes??=new Map();
  const login={loggedIn:()=>d.who!==null,current:t=>t===d.who+".x",token:async()=>{if(d.who===null)throw new LoginRequired();if(!d.net)throw TypeError("offline");return d.who+".x";},logout:async()=>{d.who=null;}};
  const app={readSource:()=>copy(d.state),canWrite:()=>!d.draft,
   previewImport:()=>({expected:JSON.stringify(d.state)}),
   async applyImport(patch,expected,check){check();assert.equal(JSON.stringify(d.state),expected);const p=core.archivePlan(copy(patch),copy(d.state),copy(d.state.predictionTrials));assert.equal(p.conflict+p.trialConflict,0);d.state.records.push(...copy(p.add));d.state.predictionTrials.push(...copy(p.trialAdd));d.applied++;d.sync.recordsChanged();},
   async applyServerVersion(item,expected,check){check();assert.deepEqual(d.state,expected);const i=d.state.records.findIndex(r=>r.id===item.recordId);assert.deepEqual(d.state.records[i],item.before.record);d.state.records[i]=copy(item.after.record);d.applied++;}};
  d.sync=autoSync({login,issuer:"https://login.invalid",audience:"time-estimate",baseUrl:"https://sync.invalid/",verifyIdentity:verify,adapter,app,now:()=>w.t,lock:(_,f)=>f(),later:(f,ms)=>d.timers.push(ms),cancel:()=>{},
   storage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},
   outbox:{read:async k=>structuredClone(boxes.get(k)??null),compareAndSet:async(k,v,s)=>{if((boxes.get(k)?.version??0)!==v)return false;boxes.set(k,structuredClone({version:v+1,snapshot:s}));return true;}},
   fetcher:async(u,i)=>{if(!d.net)throw TypeError("offline");if(u.pathname.endsWith("push"))w.pushes++;await d.hook?.(u);return handler(new Request(u,i));}});
  d.phase=()=>d.sync.state().phase;d.titles=()=>d.state.records.map(r=>r.title).sort();
  d.join=async(who="A")=>{d.who=who;await d.sync.sync();assert.equal(d.phase(),"confirm");await d.sync.begin();};
  d.edit=(id,title,at)=>{const i=d.state.records.findIndex(r=>r.id===id);d.state.records[i]=edit(d.state.records[i],title,at);};
  return d;
 };
 return w;
}
test("nothing is sent before the person agrees, and the counts are real",async()=>{
 const w=world(),phone=w.device([record("a"),record("b")]),pc=w.device([record("b"),record("c")]);
 await phone.sync.sync();assert.equal(phone.phase(),"off");
 phone.who="A";await phone.sync.sync();phone.sync.recordsChanged();await phone.sync.sync();
 assert.deepEqual(phone.sync.state(),{phase:"confirm",local:2,remote:0,total:2,busy:false});assert.equal(w.pushes,0);
 await phone.sync.begin();assert.equal(phone.phase(),"ok");assert.equal(phone.sync.state().count,2);
 pc.who="A";await pc.sync.sync();assert.deepEqual(pc.sync.state(),{phase:"confirm",local:2,remote:2,total:3,busy:false});assert.equal(pc.applied,0);assert.equal(w.server().changes.length,2);
 await pc.sync.begin();await phone.sync.sync();
 assert.deepEqual(phone.titles(),["work a","work b","work c"]);assert.deepEqual(pc.titles(),phone.titles());
});
test("finished work, predictions and corrections travel without a question",async()=>{
 const w=world(),running=copy(core.start("now","running",60000,5000,"Asia/Tokyo",-540)),phone=w.device([record("a")]),pc=w.device([],{active:running});
 await phone.join();await pc.join();
 phone.state.records.push(record("b"));phone.state.predictionTrials.push(trial("b"));phone.sync.recordsChanged();await phone.sync.sync();await pc.sync.sync();
 assert.equal(pc.state.predictionTrials.length,1);
 pc.edit("b","fixed on the pc");await pc.sync.sync();await phone.sync.sync();assert.ok(phone.titles().includes("fixed on the pc"));
 phone.edit("b","fixed again",3000000);await phone.sync.sync();await pc.sync.sync();assert.ok(pc.titles().includes("fixed again"));
 assert.equal(pc.state.records.find(r=>r.id==="b").corrections.length,2);assert.deepEqual(pc.state.active,running);assert.equal(w.server().changes.some(e=>e.recordId==="now"),false);
 const n=w.pushes,m=pc.applied;await pc.sync.sync();await phone.sync.sync();assert.equal(w.pushes,n);assert.equal(pc.applied,m);
});
for(const choice of ["local","server"])test("both corrected: asks once, keeps nothing hidden, "+choice+" wins everywhere",async()=>{
 const w=world(),phone=w.device([record("a"),record("b")]),pc=w.device();await phone.join();await pc.join();
 phone.edit("a","from phone");pc.edit("a","from pc");await phone.sync.sync();await pc.sync.sync();
 const s=pc.sync.state();assert.equal(s.phase,"conflict");assert.equal(s.left,1);assert.equal(s.item.local.title,"from pc");assert.equal(s.item.remote.title,"from phone");
 assert.ok(pc.titles().includes("from pc"));await pc.sync.sync();assert.equal(pc.phase(),"conflict");
 // Other records keep moving while the question is open.
 phone.state.records.push(record("c"));await phone.sync.sync();await pc.sync.sync();assert.ok(pc.titles().includes("work c"));
 await pc.sync.choose("a",choice);assert.equal(pc.phase(),"ok");await phone.sync.sync();assert.equal(phone.phase(),"ok");
 const want=choice==="local"?"from pc":"from phone";assert.ok(pc.titles().includes(want));assert.ok(phone.titles().includes(want));
});
test("a record refused by the server and corrected further can still be chosen",async()=>{
 const w=world(),phone=w.device([record("a")]),pc=w.device();await phone.join();await pc.join();
 // The phone uploads between the pull and the push of the pc, so the server refuses the pc's version.
 phone.edit("a","from phone");pc.edit("a","from pc");let once=true;
 pc.hook=async u=>{if(once&&u.pathname.endsWith("push")){once=false;await phone.sync.sync();}};
 await pc.sync.sync();assert.equal(pc.phase(),"conflict");
 pc.edit("a","from pc, again",3000000);await pc.sync.sync();const s=pc.sync.state();assert.equal(s.item.changed,true);assert.equal(s.item.canLocal,true);
 await pc.sync.choose("a","local");await phone.sync.sync();assert.deepEqual(phone.titles(),["from pc, again"]);assert.equal(pc.phase(),"ok");
});
test("the Windows timer window syncs quietly and the analysis window shows it",async()=>{
 const w=world(),analysis=w.device([record("a")]),timer=w.device([],{window:analysis}),phone=w.device();
 timer.sync.returned();await timer.sync.sync();assert.equal(timer.phase(),"off");
 await analysis.join();timer.sync.loginChanged();await timer.sync.sync();assert.equal(timer.phase(),"ok");await phone.join();
 w.t+=60000;timer.state.records.push(record("b"));timer.sync.recordsChanged();await timer.sync.sync();assert.equal(w.server().changes.length,2);
 const n=w.pushes;analysis.sync.noticed();assert.deepEqual(analysis.sync.state(),{phase:"ok",count:2,at:w.t,busy:false});timer.sync.noticed();await timer.sync.sync();assert.equal(w.pushes,n);
 // An open question appears in the window that can ask, and closes in both.
 phone.edit("a","from phone");timer.edit("a","from pc");await phone.sync.sync();await timer.sync.sync();assert.equal(timer.phase(),"conflict");
 analysis.sync.noticed();await analysis.sync.sync();assert.equal(analysis.phase(),"conflict");
 await analysis.sync.choose("a","local");timer.sync.noticed();await timer.sync.sync();assert.equal(timer.phase(),"ok");assert.equal(analysis.phase(),"ok");
 await analysis.sync.logout();timer.sync.loginChanged();await timer.sync.sync();assert.equal(timer.phase(),"off");
});
test("offline counts what is waiting, retries later, and recovers",async()=>{
 const w=world(),phone=w.device([record("a"),record("b")]);await phone.join();phone.net=false;
 phone.state.records.push(record("c"));phone.edit("a","changed");await phone.sync.sync();
 assert.deepEqual(phone.sync.state(),{phase:"wait",waiting:2,busy:false});assert.equal(phone.timers.at(-1),60000);
 await phone.sync.sync();assert.equal(phone.timers.at(-1),120000);
 phone.net=true;await phone.sync.sync();assert.equal(phone.phase(),"ok");assert.equal(phone.sync.state().count,3);
});
test("a lost reply does not send a record twice",async()=>{
 const w=world(),phone=w.device([record("a")]);await phone.join();phone.state.records.push(record("b"));
 const real=w.store.push.bind(w.store);let lose=true;w.store.push=async(...a)=>{const r=await real(...a);if(lose){lose=false;throw Error("lost");}return r;};
 await phone.sync.sync();assert.equal(phone.phase(),"wait");await phone.sync.sync();assert.equal(phone.phase(),"ok");assert.equal(w.server().changes.length,2);
});
test("an open edit form is never redrawn; received records wait",async()=>{
 const w=world(),phone=w.device([record("a")]),pc=w.device([record("b")]);await phone.join();await pc.join();
 pc.draft=true;const before=copy(pc.state);phone.state.records.push(record("c"));phone.edit("a","changed");await phone.sync.sync();await pc.sync.sync();
 assert.deepEqual(pc.state,before);assert.equal(pc.phase(),"ok");assert.equal(pc.timers.at(-1),15000);
 pc.draft=false;await pc.sync.sync();assert.deepEqual(pc.titles(),["changed","work b","work c"]);
});
test("logout stops at once; another account asks again and stays separate",async()=>{
 const w=world(),phone=w.device([record("a")]);await phone.join();
 phone.state.records.push(record("b"));phone.hook=async()=>{phone.hook=null;await phone.sync.logout();};await phone.sync.sync();
 assert.equal(phone.phase(),"off");assert.equal(phone.state.records.length,2);assert.equal(w.server().changes.length,1);
 phone.who="B";await phone.sync.sync();assert.deepEqual(phone.sync.state(),{phase:"confirm",local:2,remote:0,total:2,busy:false});assert.equal(w.server("B").changes.length,0);
 await phone.sync.begin();assert.equal(w.server("B").changes.length,2);assert.equal(w.server("A").changes.length,1);
});
test("a login that ended keeps the records and continues after the next login",async()=>{
 const w=world(),phone=w.device([record("a")]);await phone.join();phone.who=null;phone.state.records.push(record("b"));
 phone.sync.recordsChanged();await phone.sync.sync();assert.equal(phone.phase(),"login");
 phone.who="A";phone.sync.loginChanged();await phone.sync.sync();assert.equal(phone.phase(),"ok");assert.equal(w.server().changes.length,2);
});
test("a cleared device gets everything back",async()=>{
 const w=world(),phone=w.device([record("a"),record("b")]);await phone.join();phone.edit("a","changed");await phone.sync.sync();
 phone.state.records=[];await phone.sync.sync();assert.deepEqual(phone.titles(),["changed","work b"]);
 const fresh=w.device();await fresh.join();assert.deepEqual(fresh.titles(),["changed","work b"]);
});
test("settings accept exact HTTPS addresses only",()=>{
 const good={login:"https://login.invalid",sync:"https://sync.invalid/",returnTo:"https://app.invalid/tool/"};assert.equal(checkSyncConfig(good),good);
 for(const bad of [{...good,login:"http://login.invalid"},{...good,login:"https://login.invalid/"},{...good,sync:"https://sync.invalid"},{...good,returnTo:"https://app.invalid/tool/?a=1"},{...good,extra:"x"},{login:good.login}])assert.throws(()=>checkSyncConfig(bad));
});
