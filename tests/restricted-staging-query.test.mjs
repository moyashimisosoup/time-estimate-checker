import test from "node:test";
import assert from "node:assert/strict";
import {directPoolOptions,restrictedArchiveQuery,CHECK} from "../evaluation/supabase/restricted-query.mjs";
const ID="aaaaaaaa-0000-4000-8000-000000000001";
const PUSH="select tec_archive.push($1::uuid,$2::jsonb) as result";
const PULL="select tec_archive.pull($1::uuid,$2::bigint,$3::integer) as result";
function fake({allowed=true,fail=false,badResult=false}={}){
 const calls=[],releases=[];
 return {calls,releases,pool:{connect:async()=>({query:async(sql,params)=>{
 calls.push([sql,params]);
 if(sql===CHECK)return {rows:[{allowed}]};
 if(fail)throw Error("SECRET_SENTINEL");
 return {rows:[{result:badResult?null:{ok:true}}]};
 },release:failed=>releases.push(failed)})}};
}
test("pins direct host, restricted role, TLS verification and bounded pool",()=>{
 const cfg=directPoolOptions({projectUrl:"https://synthetic.supabase.co",password:"x".repeat(40),ca:"-----BEGIN CERTIFICATE-----"});
 assert.equal(cfg.host,"db.synthetic.supabase.co");
 assert.equal(cfg.user,"tec_archive_runtime");assert.equal(cfg.ssl.rejectUnauthorized,true);
 assert.equal(cfg.max,2);assert.equal(cfg.statement_timeout,5000);
 for(const url of ["http://synthetic.supabase.co","https://evil.supabase.co.example.org","https://synthetic.supabase.co/path","https://user@synthetic.supabase.co","https://synthetic.supabase.co:1234"]){
 assert.throws(()=>directPoolOptions({projectUrl:url,password:"x".repeat(40),ca:"-----BEGIN CERTIFICATE-----"}));
 }
 assert.throws(()=>directPoolOptions({projectUrl:"https://synthetic.supabase.co",password:"weak",ca:"-----BEGIN CERTIFICATE-----"}));
 assert.throws(()=>directPoolOptions({projectUrl:"https://synthetic.supabase.co",password:"x".repeat(40),ca:""}));
});
test("only pinned parameterized push and pull after a per-connection guard",async()=>{
 const f=fake(),q=restrictedArchiveQuery(f.pool),op=JSON.stringify({title:"synthetic ' ; DROP TABLE records; --"});
 assert.deepEqual(await q(PUSH,[ID,op]),{rows:[{result:{ok:true}}]});
 assert.deepEqual(await q(PULL,[ID,0,8]),{rows:[{result:{ok:true}}]});
 assert.deepEqual(f.calls,[[CHECK,undefined],[PUSH,[ID,op]],[CHECK,undefined],[PULL,[ID,0,8]]]);
 assert.deepEqual(f.releases,[false,false]);
});
test("rejects unexpected SQL and invalid params before connecting",async()=>{
 const f=fake(),q=restrictedArchiveQuery(f.pool);
 for(const [s,p] of [["select 1",[]],[PULL,[ID,0,9]],[PULL,[ID,-1,1]],[PULL,["invalid",0,1]],[PUSH,[ID,"a".repeat(900001)]],[PUSH,[ID,{}]],[PUSH,[ID,"{}",1]]]){
 await assert.rejects(q(s,p),/restricted staging database unavailable/);
 }
 assert.equal(f.calls.length,0);
});
test("rejects wrong role or TLS evidence, redacts driver failures, discards bad clients",async()=>{
 for(const opt of [{allowed:false},{fail:true},{badResult:true}]){
 const f=fake(opt),q=restrictedArchiveQuery(f.pool);
 await assert.rejects(q(PULL,[ID,0,1]),{message:"restricted staging database unavailable"});
 assert.deepEqual(f.releases,[true]);
 if(opt.allowed===false)assert.equal(f.calls.length,1);
 }
});
