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
test("explicit reviewed descendant corrections stage only selected records",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r"),s=record("s");
 await seed(a,[r,s],[trial("r")]);
 const source=archive([revised(r,"local edit"),revised(s,"another edit")],[trial("r")]),before=copy(source);
 const p=await a.previewRevisions(source);assert.equal(p.candidates.length,2);assert.equal((await a.status()).pending,0);
 await assert.rejects(a.confirmRevisions(source,p.confirmation,[]),/select/);
 const q=await a.previewRevisions(source);await a.confirmRevisions(source,q.confirmation,["r"]);
 assert.equal((await a.status()).pending,1);assert.equal(f.store.pull(A).changes.length,2);assert.deepEqual(source,before);
 await a.sync();const changes=f.store.pull(A).changes;assert.equal(changes.length,3);assert.equal(changes.at(-1).record.record.title,"local edit");assert.deepEqual(changes.at(-1).record.trial,trial("r"));
});
test("divergent corrections and fixed prediction changes remain blocked",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r"),s=record("s");
 await seed(a,[revised(r,"remote correction"),s],[trial("s")]);
 const source=archive([revised(r,"local branch"),revised(s,"local edit")],[]);
 const p=await a.previewRevisions(source);assert.equal(p.candidates.length,0);assert.deepEqual(p.blocked.map(x=>x.reason).sort(),["divergent_history","fixed_prediction"]);
});
test("changed source, account switch, and unreviewed IDs reject without staging",async()=>{
 const f=fixture(),c=f.controller(),a=await c.signIn("A"),r=record("r");await seed(a,[r]);
 const source=archive([revised(r,"local edit")]);
 let p=await a.previewRevisions(source);
 await assert.rejects(a.confirmRevisions(archive([revised(r,"changed")]),p.confirmation,["r"]),/changed/);
 p=await a.previewRevisions(source);await assert.rejects(a.confirmRevisions(source,p.confirmation,["other"]),/unreviewed/);
 p=await a.previewRevisions(source);const b=await c.signIn("B");await assert.rejects(a.confirmRevisions(source,p.confirmation,["r"]),/session changed/);assert.equal((await b.status()).pending,0);
});
test("queue changed after preview rejects without staging selected correction",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r");await seed(a,[r]);
 const b=await f.controller().signIn("A");await b.sync();
 const s=archive([revised(r,"local edit")]),p=await a.previewRevisions(s);
 // The other device has a distinct outbox in production. Here use a separate controller
 // with its own scope state by enqueuing on the shared snapshot before confirmation.
 await b.enqueue(adapter.preview(archive([revised(r,"other edit")])).units[0],"other");
 await assert.rejects(a.confirmRevisions(s,p.confirmation,["r"]),/changed/);
 assert.equal((await a.status()).pending,1);
});

test("server revision changed after preview: CAS retains conflict and never overwrites new server record",async()=>{
 const f=fixture(),a=await f.controller().signIn("A"),r=record("r");await seed(a,[r]);
 const source=archive([revised(r,"local edit")]),p=await a.previewRevisions(source);
 const other=adapter.preview(archive([revised(r,"other device edit")])).units[0];
 const operation=await makeOperation({deviceId:"other-device",opId:"other-op",baseRevision:1,record:other},adapter.validate);
 const applied=await f.store.push(A,operation);assert.equal(applied.status,"applied");
 await a.confirmRevisions(source,p.confirmation,["r"]);
 await a.sync();assert.equal((await a.status()).conflicts,1);
 const changes=f.store.pull(A).changes;assert.equal(changes.length,2);assert.equal(changes.at(-1).record.record.title,"other device edit");
});
