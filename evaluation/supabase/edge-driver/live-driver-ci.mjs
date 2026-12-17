// Real pg driver and TLS, exclusively against the disposable local CI database.
import pg from "pg";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {directPoolOptions,restrictedArchiveQuery,CHECK} from "../restricted-query.mjs";
import {postgresStore} from "../../../sync/gateway.mjs";
import {archiveAdapter} from "../../../sync/archive.mjs";
import {makeOperation} from "../../../sync/protocol.mjs";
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
}finally{await pool.end()}
for(const cfg of [{...config,ssl:false},{...config,host:"127.0.0.1"},{...config,user:"postgres",password:"ci-only-password"}]){
 const p=new pg.Pool(cfg);
 try{await assert.rejects(restrictedArchiveQuery(p)("select tec_archive.pull($1::uuid,$2::bigint,$3::integer) as result",[crypto.randomUUID(),0,1]),/restricted staging database unavailable/)}
 finally{await p.end()}
}
console.log("Restricted pg driver: real TLS/hostname, dedicated login, denied direct table, replay, conflict, subject isolation, insecure/admin rejection passed");
