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
const active=id=>copy(core.start(id,"synthetic",60000,1000,"Asia/Tokyo",-540));
const record=id=>copy(core.transition(active(id),"complete",61000));
const trial=id=>copy(core.makeTrial(id,60000,1000,{p50:60000,p80:90000,n:5,scope:"all"}));
const source=()=>({schema_version:1,active:active("active"),records:[record("r"),record("s")],predictionTrials:[trial("r"),trial("active"),trial("orphan")]});
function fixture(){
 const m=new Map(),store=archiveReferenceStore(core),handle=archiveFetch({core,verifyIdentity:verify,archiveStore:store});
 let fail=false,lost=false;
 const outbox={read:async k=>structuredClone(m.get(k)??null),compareAndSet:async(k,v,s)=>{if(fail){fail=false;return false;}if((m.get(k)?.version??0)!==v)return false;m.set(k,structuredClone({version:v+1,snapshot:s}));if(lost){lost=false;throw Error("lost local response");}return true;}};
 const config={issuer:"https://evaluation.invalid",audience:"test",verifyIdentity:verify,outbox,baseUrl:"https://evaluation.invalid/",fetcher:(url,init)=>handle(new Request(url,init)),validate:adapter.validate,archiveAdapter:adapter,wireVersion:3};
 return {m,store,controller:()=>accountController(config),fail:()=>{fail=true;},lose:()=>{lost=true;}};
}
test("explicit preview and confirmation stage journal and units together; no network before sync",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),s=source(),before=copy(s);
 await assert.rejects(a.confirmMigration(s,"x"),/preview/);
 const p=await a.previewMigration(s);assert.equal(p.queued,2);assert.equal(p.deferred.length,2);assert.equal((await a.status()).pending,0);
 assert.deepEqual(await a.confirmMigration(s,p.confirmation),{status:"staged",queued:2});
 const saved=[...f.m.values()][0].snapshot;assert.equal(saved.migration.operationIds.length,2);assert.equal(saved.pending.length,2);
 assert.deepEqual(s,before);assert.equal(f.store.pull(A).changes.length,0);
 await a.sync();assert.equal(f.store.pull(A).changes.length,2);
 assert.equal(f.store.pull(A).changes[0].record.trial.p80Ms,90000);assert.deepEqual(s,before);
 const reopened=await f.controller().signIn("A"),again=await reopened.previewMigration(s);
 assert.equal(again.alreadyStaged,true);assert.equal((await reopened.confirmMigration(s,again.confirmation)).status,"already_staged");
 assert.equal((await reopened.status()).pending,0);
});
test("source change, queue change, account switch and failed CAS reject without partial commit",async()=>{
 const f=fixture(),c=f.controller(),a=await c.signIn("A"),s=source();
 let p=await a.previewMigration(s);const changed=source();changed.records.pop();
 await assert.rejects(a.confirmMigration(changed,p.confirmation),/changed/);
 p=await a.previewMigration(s);f.fail();await assert.rejects(a.confirmMigration(s,p.confirmation),/changed/);
 assert.equal((await a.status()).pending,0);
 p=await a.previewMigration(s);await a.enqueue(adapter.preview(s).units[0],"manual");
 await assert.rejects(a.confirmMigration(s,p.confirmation),/changed/);
 assert.equal((await a.status()).pending,1);
 p=await a.previewMigration(s);const b=await c.signIn("B");
 await assert.rejects(a.confirmMigration(s,p.confirmation),/session changed/);assert.equal((await b.status()).pending,0);
});
test("lost local response recovers journal; existing remote difference never becomes overwrite",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),s=source(),p=await a.previewMigration(s);
 f.lose();await assert.rejects(a.confirmMigration(s,p.confirmation),/lost local/);
 const again=await f.controller().signIn("A"),q=await again.previewMigration(s);assert.equal(q.alreadyStaged,true);
 await again.sync();
 const different=source();different.records[0]=copy(core.revise(record("r"),{title:"changed",endAt:61000,analysisExcluded:false},62000));
 const z=await again.previewMigration(different);assert.equal(z.queued,0);assert.equal(z.unchanged,1);assert.equal(z.blocked[0].reason,"remote_differs");
 await again.confirmMigration(different,z.confirmation);await again.sync();
 assert.equal(f.store.pull(A).changes.length,2);
});
