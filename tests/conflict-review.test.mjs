import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {archiveAdapter} from "../sync/archive.mjs";
import {archiveFetch,archiveReferenceStore} from "../sync/archive-wire.mjs";
import {accountController} from "../sync/account.mjs";
import {makeOperation} from "../sync/protocol.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const copy=x=>JSON.parse(JSON.stringify(x)),adapter=archiveAdapter(core);
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
const verify=async t=>t==="A"?{subject:A}:t==="B"?{subject:B}:null;
const record=id=>copy(core.transition(core.start(id,"original",60000,1000,"Asia/Tokyo",-540),"complete",61000));
const trial=id=>copy(core.makeTrial(id,60000,1000,{p50:60000,p80:90000,n:5,scope:"all"}));
const revised=(r,title)=>copy(core.revise(r,{title,endAt:r.endAt,analysisExcluded:false},62000));
const archive=(records,ts=[])=>({schema_version:1,active:null,records,predictionTrials:ts});
function fixture(){
 const map=new Map(),store=archiveReferenceStore(core),handler=archiveFetch({core,verifyIdentity:verify,archiveStore:store});
 const outbox={read:async k=>structuredClone(map.get(k)??null),compareAndSet:async(k,v,s)=>{if((map.get(k)?.version??0)!==v)return false;map.set(k,structuredClone({version:v+1,snapshot:s}));return true;}};
 const config={issuer:"https://evaluation.invalid",audience:"test",verifyIdentity:verify,outbox,baseUrl:"https://evaluation.invalid/",fetcher:(url,init)=>handler(new Request(url,init)),validate:adapter.validate,archiveAdapter:adapter,wireVersion:3};
 return {store,controller:()=>accountController(config)};
}
async function seed(a,r,ts=[]){const s=archive(r,ts),p=await a.previewMigration(s);await a.confirmMigration(s,p.confirmation);await a.sync();}
test("server conflict preserves both versions and requires explicit retry",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r");await seed(a,[r],[trial("r")]);
 const source=archive([revised(r,"local edit")],[trial("r")]),before=copy(source);
 const p=await a.previewRevisions(source);
 const other=adapter.preview(archive([revised(r,"server edit")],[trial("r")])).units[0];
 await f.store.push(A,await makeOperation({deviceId:"other",opId:"other-op",baseRevision:1,record:other},adapter.validate));
 await a.confirmRevisions(source,p.confirmation,["r"]);await a.sync();
 assert.equal((await a.status()).conflicts,1);
 const q=await a.previewConflicts(source);assert.equal(q.candidates[0].canLocal,true);
 await a.confirmConflict(source,q.confirmation,"r","local");
 assert.equal((await a.status()).pending,1);assert.equal(f.store.pull(A).changes.length,2);
 const recovery=await a.conflictRecovery();assert.equal(recovery.entries.length,1);assert.equal(recovery.entries[0].payload.remote.record.record.title,"server edit");assert.equal(recovery.entries[0].payload.rejected.local.record.record.title,"local edit");
 assert.deepEqual(source,before);await a.sync();assert.equal(f.store.pull(A).changes.at(-1).record.record.title,"local edit");
 assert.deepEqual(await (await f.controller().signIn("A")).conflictRecovery(),recovery);
 assert.equal((await (await f.controller().signIn("B")).conflictRecovery()).entries.length,0);
});
test("keep server leaves live source untouched and suppresses exact reviewed pair",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r");
 await seed(a,[revised(r,"server edit")]);const s=archive([revised(r,"local edit")]),before=copy(s);
 let p=await a.previewConflicts(s);assert.equal(p.candidates.length,1);
 await a.confirmConflict(s,p.confirmation,"r","server");
 assert.deepEqual(s,before);assert.equal((await a.status()).pending,0);assert.equal((await a.previewConflicts(s)).candidates.length,0);
 assert.equal((await a.previewConflicts(archive([revised(r,"new edit")]))).candidates.length,1);
});
test("fixed prediction cannot be overwritten and stale review rejects",async()=>{
 const f=fixture(),c=f.controller(),a=await c.signIn("A"),r=record("r");await seed(a,[r],[trial("r")]);
 const s=archive([revised(r,"local edit")]);let p=await a.previewConflicts(s);assert.equal(p.candidates[0].canLocal,false);
 await assert.rejects(a.confirmConflict(s,p.confirmation,"r","local"),/unavailable/);
 p=await a.previewConflicts(s);await assert.rejects(a.confirmConflict(archive([revised(r,"changed")]),p.confirmation,"r","server"),/changed/);
 p=await a.previewConflicts(s);await c.signIn("B");await assert.rejects(a.confirmConflict(s,p.confirmation,"r","server"),/session changed/);
});

test("server adoption requires durable server decision and exact current pair",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r");await seed(a,[revised(r,"server edit")],[trial("r")]);
 const source=archive([revised(r,"local edit")],[trial("r")]),before=copy(source);
 assert.equal((await a.previewServerAdoption(source)).candidates.length,0);
 const p=await a.previewConflicts(source);await a.confirmConflict(source,p.confirmation,"r","server");
 let q=await a.previewServerAdoption(source);assert.equal(q.candidates.length,1);
 await assert.rejects(a.confirmServerAdoption(archive([revised(r,"changed")],[trial("r")]),q.confirmation,"r"),/changed/);
 q=await a.previewServerAdoption(source);const item=await a.confirmServerAdoption(source,q.confirmation,"r");
 assert.equal(item.before.record.title,"local edit");assert.equal(item.after.record.title,"server edit");assert.deepEqual(source,before);
 assert.equal((await a.conflictRecovery()).entries.length,1);
 assert.equal((await a.previewServerAdoption(archive([item.after.record],[trial("r")]))).candidates.length,0);
});
