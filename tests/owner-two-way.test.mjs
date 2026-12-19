import test from "node:test";
import assert from "node:assert/strict";
import {fixtureRecord,isOwnerFixture} from "../sync/owner-pilot-fixture.mjs";
import {ownerFixtureStore} from "../sync/owner-pilot-store.mjs";
import {ReferenceStore,makeOperation,applyPage,receive} from "../sync/protocol.mjs";
const unit=v=>{const record=fixtureRecord(v);return {archiveVersion:1,id:record.id,status:"completed",record,trial:null};};
const validate=r=>assert.ok(isOwnerFixture(r));
const op=(device,v,baseRevision=0)=>makeOperation({deviceId:device,opId:"op-"+v,baseRevision,record:unit(v)},validate);
const snapshot=(device,op)=>({protocol:2,deviceId:device,cursor:0,pending:[op],acknowledged:[],conflicts:[]});
test("two independent devices exchange A/B, repeat pulls and reject revisions",async()=>{
 const store=ownerFixtureStore(new ReferenceStore(validate)),scope="owner",a=await op("phone","A"),b=await op("windows","B");
 let phone=snapshot("phone",a),win=snapshot("windows",b);
 assert.notEqual(a.recordId,b.recordId);
 const sentA=await store.push(scope,a);phone=receive(phone,a.opId,sentA);
 win=applyPage(win,await store.pull(scope,0,8));
 assert.equal(win.acknowledged[0].recordId,a.recordId);
 const sentB=await store.push(scope,b);win=receive(win,b.opId,sentB);
 phone=applyPage(phone,await store.pull(scope,0,8));win=applyPage(win,await store.pull(scope,1,8));
 for(const s of [phone,win]){assert.equal(s.cursor,2);assert.deepEqual(new Set(s.acknowledged.map(x=>x.recordId)),new Set([a.recordId,b.recordId]));assert.deepEqual(applyPage(s,await store.pull(scope,2,8)),s);}
 assert.deepEqual(await store.push(scope,a),sentA);assert.deepEqual(await store.push(scope,b),sentB);
 assert.equal((await store.push(scope,await op("windows","conflictA"))).status,"conflict");
 await assert.rejects(store.push(scope,await op("windows","conflictA",1)),/scope rejected/);
 assert.deepEqual((await store.pull(scope,0,8)).changes,[sentA.entry,sentB.entry]);
 assert.equal((await store.pull("other",0,8)).changes.length,0);
 await assert.rejects(store.pull(scope,3,8),/scope rejected/);
 assert.deepEqual(await store.pull(scope,0,1),{changes:[sentA.entry],cursor:1,hasMore:true});
});
test("scope with unrelated entry or duplicate revision fails closed",async()=>{
 const raw=new ReferenceStore(()=>{}),pilot=ownerFixtureStore(raw),a=await op("phone","A");
 const unrelated={...unit("A"),id:"other-record",record:{...unit("A").record,id:"other-record"}};
 await raw.push("owner",await makeOperation({deviceId:"other",opId:"unrelated",baseRevision:0,record:unrelated},()=>{}));
 await assert.rejects(pilot.pull("owner",0,8),/scope rejected/);await assert.rejects(pilot.push("owner",a),/scope rejected/);
 await raw.push("second",a);await raw.push("second",await op("windows","conflictA",1));
 await assert.rejects(pilot.pull("second",0,8),/scope rejected/);
});
test("concurrent creation is bounded by two record IDs",async()=>{
 const pilot=ownerFixtureStore(new ReferenceStore(validate)),a=await op("phone","A"),b=await op("windows","B");
 assert.deepEqual((await Promise.all([pilot.push("owner",a),pilot.push("owner",b)])).map(x=>x.status),["applied","applied"]);
 assert.equal((await pilot.pull("owner",0,8)).cursor,2);
});
