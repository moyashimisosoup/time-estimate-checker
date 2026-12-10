import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {gateway,postgresStore} from "../sync/gateway.mjs";
import {ReferenceStore,makeOperation} from "../sync/protocol.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const c=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const validate=r=>c.importPlan({schema_version:1,active:null,records:[r]},[]);
const record=()=>JSON.parse(JSON.stringify(c.transition(c.start("r","synthetic",60000,1000,"Asia/Tokyo",-540),"complete",61000)));
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
const verify=async token=>token==="test-A"?{subject:A}:token==="test-B"?{subject:B}:null;
const operation=async()=>makeOperation({deviceId:"A",opId:"one",baseRevision:0,record:record()},validate);
test("gateway derives scope from verifier, refuses caller-supplied owner",async()=>{
 const g=gateway({verifyIdentity:verify,validateRecord:validate,store:new ReferenceStore(validate)}),op=await operation();
 assert.equal((await g.push("test-A",op)).status,"applied");
 assert.equal((await g.pull("test-B",{cursor:0,limit:10})).changes.length,0);
 await assert.rejects(g.push("invalid",op),/unauthenticated/);
 await assert.rejects(g.push("test-B",{...op,owner:A}),/shape/);
 await assert.rejects(g.pull("test-B",{cursor:0,limit:10,owner:A}),/page/);
});
test("gateway validates full record and recomputes hash before storage",async()=>{
 let calls=0;const store={push:()=>{calls++;},pull:()=>{}};
 const g=gateway({verifyIdentity:verify,validateRecord:validate,store}),op=await operation();
 await assert.rejects(g.push("test-A",{...op,hash:"0".repeat(64)}),/integrity/);
 await assert.rejects(g.push("test-A",{...op,record:{...op.record,wall:123}}));
 assert.equal(calls,0);
});
test("postgres adapter binds scope and payload as parameters",async()=>{
 const calls=[];const db=postgresStore(async(sql,params)=>{calls.push({sql,params});return {rows:[{result:{status:"applied"}}]};});
 const op=await operation();await db.push(A,op);await db.pull(B,0,50);
 assert.match(calls[0].sql,/\$1::uuid,\$2::jsonb/);
 assert.equal(calls[0].params[0],A);assert.deepEqual(JSON.parse(calls[0].params[1]),op);
 assert.deepEqual(calls[1].params,[B,0,50]);
});
