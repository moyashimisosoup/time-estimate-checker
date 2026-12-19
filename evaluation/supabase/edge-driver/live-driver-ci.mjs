// Real pg driver and TLS, exclusively against the disposable local CI database.
import pg from "pg";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {directPoolOptions,restrictedArchiveQuery,CHECK} from "../restricted-query.mjs";
import {postgresStore} from "../../../sync/gateway.mjs";
import {archiveAdapter} from "../../../sync/archive.mjs";
import {makeOperation} from "../../../sync/protocol.mjs";
import {fixtureRecord} from "../../../sync/owner-pilot-fixture.mjs";
import {ownerFixtureStore} from "../../../sync/owner-pilot-store.mjs";
if(process.env.TEC_DISPOSABLE_DB!=="1")throw Error("disposable fixture only");
const ca=readFileSync(process.env.TEC_TEST_CA,"utf8");
const password="synthetic-runtime-only-password-2026";
const config={...directPoolOptions({projectUrl:"https://synthetic.supabase.co",password,ca}),host:"localhost",database:"tec_test"};
const pool=new pg.Pool(config);
try{
 const c=await pool.connect();
 try{const r=await c.query(CHECK);assert.equal(r.rows[0].allowed,true);
  await assert.rejects(c.query("select * from tec_archive.records"),/permission denied/);
 }finally{c.release()}
 const html=readFileSync(new URL("../../../index.html",import.meta.url),"utf8");
 const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
 const adapter=archiveAdapter(core),store=postgresStore(restrictedArchiveQuery(pool),{archive:true});
 const a=crypto.randomUUID(),b=crypto.randomUUID(),id="synthetic-record";
 const unit=title=>({archiveVersion:1,id,status:"completed",record:JSON.parse(JSON.stringify(core.transition(core.start(id,title,60000,1000,"Asia/Tokyo",-540),"complete",61000))),trial:null});
 const op=await makeOperation({deviceId:"test",opId:"first",baseRevision:0,record:unit("synthetic ' 日本語")},adapter.validate);
 const result=await store.push(a,op);assert.equal(result.status,"applied");assert.deepEqual(await store.push(a,op),result);
 assert.equal((await store.pull(a,0,8)).cursor,1);
 assert.equal((await store.pull(b,0,8)).changes.length,0);
 const wrong=await makeOperation({deviceId:"test",opId:"conflict",baseRevision:0,record:unit("changed")},adapter.validate);
 assert.equal((await store.push(a,wrong)).status,"conflict");
 // The exact owner-only candidate, same real restricted driver and disposable DB.
 const pilot=ownerFixtureStore(store),owner=crypto.randomUUID(),other=crypto.randomUUID();
 const wrap=(variant)=>{const record=fixtureRecord(variant);return {archiveVersion:1,id:record.id,status:"completed",record,trial:null};};
 const pA=await makeOperation({deviceId:"device-A",opId:"fixture-A",baseRevision:0,record:wrap("A")},adapter.validate);
 const pB=await makeOperation({deviceId:"device-B",opId:"fixture-B",baseRevision:0,record:wrap("conflictA")},adapter.validate);
 const independentB=await makeOperation({deviceId:"device-B",opId:"independent-B",baseRevision:0,record:wrap("B")},adapter.validate);
 assert.equal((await pilot.pull(owner,0,8)).changes.length,0);
 const written=await pilot.push(owner,pA);assert.equal(written.status,"applied");
 assert.deepEqual(await pilot.push(owner,pA),written);
 assert.deepEqual((await pilot.pull(owner,0,8)).changes,[written.entry]);
 assert.deepEqual((await pilot.pull(owner,0,8)).changes,[written.entry]);
 assert.deepEqual(await pilot.pull(owner,1,8),{changes:[],cursor:1,hasMore:false});
 assert.equal((await pilot.push(owner,pB)).status,"conflict");
 const overwrite=await makeOperation({deviceId:"device-B",opId:"overwrite",baseRevision:1,record:wrap("conflictA")},adapter.validate);
 await assert.rejects(pilot.push(owner,overwrite),/scope rejected/);
 const nonFixture=await makeOperation({deviceId:"device-B",opId:"unrelated",baseRevision:0,record:unit("not a fixture")},adapter.validate);
 await assert.rejects(pilot.push(owner,nonFixture),/scope rejected/);
 assert.deepEqual((await pilot.pull(owner,0,8)).changes,[written.entry]);
 const writtenB=await pilot.push(owner,independentB);assert.equal(writtenB.status,"applied");assert.deepEqual(await pilot.push(owner,independentB),writtenB);
 assert.deepEqual(await pilot.pull(owner,1,8),{changes:[writtenB.entry],cursor:2,hasMore:false});
 assert.deepEqual(await pilot.pull(owner,0,8),{changes:[written.entry,writtenB.entry],cursor:2,hasMore:false});
 assert.deepEqual(await pilot.pull(owner,2,8),{changes:[],cursor:2,hasMore:false});
 assert.deepEqual(await pilot.pull(owner,0,1),{changes:[written.entry],cursor:1,hasMore:true});
 assert.deepEqual(await pilot.pull(other,0,8),{changes:[],cursor:0,hasMore:false});
 // A non-pilot scope cannot be pulled or modified through this guarded store.
 await assert.rejects(pilot.pull(a,0,8),/scope rejected/);
 await assert.rejects(pilot.pull(a,1,8),/scope rejected/);
 await assert.rejects(pilot.push(a,pA),/scope rejected/);
 assert.equal((await store.pull(a,0,8)).changes.length,1);
 console.log("Owner fixture: actual DB replay, two-device conflict, no overwrite, unrelated scope denial passed");

}finally{await pool.end()}
for(const cfg of [{...config,ssl:false},{...config,host:"127.0.0.1"},{...config,user:"postgres",password:"ci-only-password"}]){
 const p=new pg.Pool(cfg);
 try{await assert.rejects(restrictedArchiveQuery(p)("select tec_archive.pull($1::uuid,$2::bigint,$3::integer) as result",[crypto.randomUUID(),0,1]),/restricted staging database unavailable/)}
 finally{await p.end()}
}
console.log("Restricted pg driver: real TLS/hostname, dedicated login, denied direct table, replay, conflict, subject isolation, insecure/admin rejection passed");
