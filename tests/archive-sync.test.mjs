import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {archiveAdapter} from "../sync/archive.mjs";
import {ReferenceStore,hash} from "../sync/protocol.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const a=archiveAdapter(core),copy=x=>JSON.parse(JSON.stringify(x));
const active=(id="r")=>copy(core.start(id,"synthetic",60000,1000,"Asia/Tokyo",-540));
const rec=(id="r")=>copy(core.transition(active(id),"complete",61000));
const trial=(id="r",at=1000)=>copy(core.makeTrial(id,60000,at,{p50:60000,p80:90000,n:5,scope:"all"}));
const state=(records=[],predictionTrials=[],running=null)=>({schema_version:1,active:running,records,predictionTrials});
test("archive preview preserves original and excludes active, orphan and mismatched prediction",()=>{
 const s=state([rec("r"),rec("m")],[trial("r"),trial("m",2000),trial("orphan"),trial("active")],active("active")),before=copy(s);
 const p=a.preview(s);assert.deepEqual(p.units.map(u=>u.id),["r"]);assert.deepEqual(p.deferred.map(x=>x.reason).sort(),["active","orphan","prediction_mismatch"]);assert.deepEqual(s,before);
});
test("atomic candidate hash includes prediction and CAS replay is isolated",async()=>{
 const s=state([rec()],[trial()]),p=await a.operations(s,"A",()=>"one"),op=p.operations[0];
 assert.equal(op.record.trial.recordId,"r");assert.notEqual(await hash(op.record),await hash({...op.record,trial:null}));
 const store=new ReferenceStore(a.validate),first=await store.push("u",op);
 assert.equal(first.status,"applied");assert.deepEqual(await store.push("u",op),first);assert.equal(store.pull("other").changes.length,0);
 const restored=a.merge(state(),store.pull("u").changes.map(e=>e.record));assert.equal(restored.next.records.length,1);assert.equal(restored.next.predictionTrials.length,1);
});
test("merge never overwrites record or fixed prediction or active timer",()=>{
 const local=state([rec()],[trial()],active("active")),remote=a.preview(state([rec(),rec("active")],[trial()])).units;
 const changed=copy(remote[0]);changed.record.title="edited";
 const p=a.merge(local,[changed,remote[1]]);assert.equal(p.add.length,0);assert.equal(p.trialAdd.length,0);assert.deepEqual(p.conflicts.map(x=>x.reason),["record","active"]);assert.deepEqual(p.next,local);
 const noTrial=copy(remote[0]);noTrial.trial=null;assert.deepEqual(a.merge(local,[noTrial]).next,local);
 const different=copy(remote[0]);different.trial.p80Ms=100000;assert.equal(a.merge(local,[different]).conflicts[0].reason,"prediction");
});
test("matching fixed prediction can be added to existing record; malformed input fails closed",()=>{
 const u=a.preview(state([rec()],[trial()])).units[0],s=state([rec()]),p=a.merge(s,[u]);
 assert.equal(p.add.length,0);assert.equal(p.trialAdd.length,1);assert.equal(s.predictionTrials.length,0);
 assert.throws(()=>a.merge(s,[u,u]),/duplicate remote/);
 assert.throws(()=>a.validate({...u,trial:trial("other")}),/link/);
 assert.throws(()=>a.preview(state([rec()],[trial(),trial()])),/duplicate prediction/);
});
