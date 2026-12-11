import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {archiveAdapter} from "../sync/archive.mjs";
import {archiveFetch,archiveReferenceStore} from "../sync/archive-wire.mjs";
import {accountController} from "../sync/account.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const copy=x=>JSON.parse(JSON.stringify(x)),adapter=archiveAdapter(core);
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
const verify=async t=>t==="A"?{subject:A}:t==="B"?{subject:B}:null;
const active=(id,title="synthetic")=>copy(core.start(id,title,60000,1000,"Asia/Tokyo",-540));
const record=(id,title)=>copy(core.transition(active(id,title),"complete",61000));
const trial=id=>copy(core.makeTrial(id,60000,1000,{p50:60000,p80:90000,n:5,scope:"all"}));
const source=()=>({schema_version:1,active:active("running"),records:[record("same"),record("different","local")],predictionTrials:[trial("running")]});
const unit=(id,title)=>({archiveVersion:1,id,status:"completed",record:record(id,title),trial:trial(id)});
function fixture(){
 const m=new Map(),store=archiveReferenceStore(core),handle=archiveFetch({core,verifyIdentity:verify,archiveStore:store});
 let fail=false,lost=false;
 const outbox={read:async k=>structuredClone(m.get(k)??null),compareAndSet:async(k,v,s)=>{if(fail){fail=false;return false;}if((m.get(k)?.version??0)!==v)return false;m.set(k,structuredClone({version:v+1,snapshot:s}));if(lost){lost=false;throw Error("lost local response");}return true;}};
 const config={issuer:"https://evaluation.invalid",audience:"test",verifyIdentity:verify,outbox,baseUrl:"https://evaluation.invalid/",fetcher:(url,init)=>handle(new Request(url,init)),validate:adapter.validate,archiveAdapter:adapter,wireVersion:3};
 return {m,store,controller:()=>accountController(config),fail:()=>{fail=true;},lose:()=>{lost=true;}};
}
async function remote(f){
 const a=await f.controller().signIn("A");
 for(const id of ["new","same","different","running"])await a.enqueue(unit(id),id);
 await a.sync();return a;
}
test("explicit reflection copies additions and matching prediction; preserves active and divergent local record",async()=>{
 const f=fixture(),a=await remote(f),s=source(),before=copy(s);
 await assert.rejects(a.confirmReflection(s,"x"),/preview/);
 const p=await a.previewReflection(s);
 assert.equal(p.added,1);assert.equal(p.predictionsAdded,2);assert.deepEqual(p.blocked.map(x=>x.reason).sort(),["active","record"]);
 assert.equal(await a.reflectedArchive(),null);
 await a.confirmReflection(s,p.confirmation);
 const result=await a.reflectedArchive();assert.deepEqual(result.archive.active,s.active);
 assert.equal(result.archive.records.find(r=>r.id==="different").title,"local");
 assert.equal(result.archive.records.length,3);assert.equal(result.archive.predictionTrials.length,3);
 assert.deepEqual(s,before);
 const again=await f.controller().signIn("A");assert.deepEqual(await again.reflectedArchive(),result);
 const q=await again.previewReflection();assert.equal(q.added,0);assert.equal(q.predictionsAdded,0);await again.confirmReflection(undefined,q.confirmation);
 assert.equal((await again.reflectedArchive()).archive.records.length,3);
 await assert.rejects(again.previewReflection(s),/initialize once/);
});
test("stale preview, failed CAS, changed source, and account switch fail closed",async()=>{
 const f=fixture(),c=f.controller(),a=await c.signIn("A"),s=source();
 let p=await a.previewReflection(s);const changed=source();changed.records.pop();
 await assert.rejects(a.confirmReflection(changed,p.confirmation),/changed/);
 p=await a.previewReflection(s);f.fail();await assert.rejects(a.confirmReflection(s,p.confirmation),/changed/);
 assert.equal(await a.reflectedArchive(),null);
 p=await a.previewReflection(s);await a.enqueue(unit("queued"),"queued");
 await assert.rejects(a.confirmReflection(s,p.confirmation),/changed/);
 p=await a.previewReflection(s);const b=await c.signIn("B");await assert.rejects(a.confirmReflection(s,p.confirmation),/session changed/);assert.equal(await b.reflectedArchive(),null);
});
test("lost response recovers mirror and receipt; pending edits prevent reflection",async()=>{
 const f=fixture(),a=await remote(f),s=source();
 await a.enqueue(unit("new","local edit"),"edit");
 const p=await a.previewReflection(s);
 assert.equal(p.added,0);assert.ok(p.blocked.some(x=>x.reason==="pending_edit"));
 f.lose();await assert.rejects(a.confirmReflection(s,p.confirmation),/lost local/);
 const b=await f.controller().signIn("A"),r=await b.reflectedArchive();assert.equal(r.archive.records.length,2);
 assert.ok(r.receipt.blocked.some(x=>x.reason==="pending_edit"));
 const other=await f.controller().signIn("B");assert.equal(await other.reflectedArchive(),null);
});
test("corrupt received hash fails closed before mirror creation",async()=>{
 const f=fixture(),a=await remote(f),s=source();
 const entry=[...f.m.values()][0].snapshot.acknowledged[0];entry.hash="0".repeat(64);
 await assert.rejects(a.previewReflection(s),/hash mismatch/);assert.equal(await a.reflectedArchive(),null);
});

test("export contains only compatible received records and reuses existing live import validation",async()=>{
 const f=fixture(),a=await remote(f),s=source(),p=await a.previewReflection(s);
 await a.confirmReflection(s,p.confirmation);
 const r=await a.reflectedArchive();
 assert.deepEqual(r.patch.records.map(x=>x.id).sort(),["new","same"]);assert.equal(r.patch.active,null);
 assert.deepEqual(r.patch.predictionTrials.map(x=>x.recordId).sort(),["new","same"]);
 const live=source();live.records[0]=copy(core.revise(record("same"),{title:"new local correction",endAt:61000,analysisExcluded:false},62000));
 const plan=core.archivePlan(r.patch,live,live.predictionTrials);
 assert.deepEqual(copy(plan.add).map(x=>x.id),["new"]);
 assert.deepEqual(copy(plan.trialAdd).map(x=>x.recordId),["new"]);
 assert.equal(plan.conflict,1);assert.equal(live.active.id,"running");
 const again=await a.previewReflection();await a.confirmReflection(undefined,again.confirmation);
 assert.deepEqual((await a.reflectedArchive()).patch,r.patch);
});
