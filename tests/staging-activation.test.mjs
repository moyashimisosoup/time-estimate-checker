import test from "node:test";
import assert from "node:assert/strict";
import {stagingActivation} from "../evaluation/supabase/staging-activation.mjs";
const valid={TEC_SYNC_ACTIVATION:"owner-pilot-fixture-v2",SUPABASE_URL:"https://synthetic.supabase.co",TEC_SYNC_EXPECTED_PROJECT_URL:"https://synthetic.supabase.co",TEC_SYNC_ALLOWED_ORIGINS:JSON.stringify(["https://time-estimate-checker.local","https://owner-preview.example.invalid"]),TEC_SYNC_ALLOWED_SUBJECT:"11111111-1111-4111-8111-111111111111",TEC_RUNTIME_DB_PASSWORD:"synthetic-only-password-123456789",TEC_RUNTIME_DB_CA:"-----BEGIN CERTIFICATE-----\nsynthetic-only\n-----END CERTIFICATE-----"};
const req=new Request("https://synthetic.supabase.co/functions/v1/tec-staging-sync/v3/push");
test("off by default; no other env reads or composition",async()=>{
 const seen=[];const p=stagingActivation(k=>{seen.push(k);return undefined;},()=>assert.fail("composed"));
 assert.equal(p.enabled,false);assert.deepEqual(seen,["TEC_SYNC_ACTIVATION"]);assert.equal((await p.handler(req)).status,503);
});
test("missing or wrong bindings never compose",async()=>{
 for(const patch of [{TEC_SYNC_ACTIVATION:"true"},{TEC_SYNC_ACTIVATION:"owner-pilot-fixture-v1"},{TEC_SYNC_ACTIVATION:"owner-pilot-v1"},{TEC_SYNC_ALLOWED_ORIGINS:'["https://time-estimate-checker-owner-pilot.local"]'},{SUPABASE_URL:"https://different.supabase.co"},{TEC_SYNC_ALLOWED_ORIGINS:'["https://account.github.io"]'},{TEC_SYNC_ALLOWED_ORIGINS:'["https://time-estimate-checker.local","https://time-estimate-checker.local"]'},{TEC_SYNC_ALLOWED_ORIGINS:'["http://synthetic.example"]'},{TEC_SYNC_ALLOWED_SUBJECT:"*"},{TEC_RUNTIME_DB_PASSWORD:"short"},{TEC_RUNTIME_DB_CA:"wrong"},{TEC_RUNTIME_DB_CA:undefined}]){
  let called=false;const p=stagingActivation(k=>({...valid,...patch})[k],()=>{called=true;});assert.equal(p.enabled,false);assert.equal(called,false);assert.equal((await p.handler(req)).status,503);
 }
});
test("enabled only with exact explicit config; runtime failure is sanitized",async()=>{
 let closed=false;
 const p=stagingActivation(k=>valid[k],options=>{
  assert.deepEqual(options.origins,JSON.parse(valid.TEC_SYNC_ALLOWED_ORIGINS));assert.deepEqual(options.allowedSubjects,[valid.TEC_SYNC_ALLOWED_SUBJECT]);assert.equal(options.password,valid.TEC_RUNTIME_DB_PASSWORD);assert.equal(options.ownerFixtureOnly,true);
  return {handler:async()=>{throw Error("sensitive runtime detail");},close:async()=>{closed=true;}};
 });
 assert.equal(p.enabled,true);const r=await p.handler(req);assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"staging_unavailable"});await p.close();assert.equal(closed,true);
});
test("invalid composition or environment throws fail closed",async()=>{
 for(const p of [stagingActivation(k=>valid[k],()=>{throw Error("private config");}),stagingActivation(()=>{throw Error("env");},()=>{}),stagingActivation(k=>valid[k],()=>({}))]){
  assert.equal(p.enabled,false);assert.deepEqual(await (await p.handler(req)).json(),{error:"staging_disabled"});
 }
});

test("ordinary two-device origin may be enabled alone, fixture-only remains mandatory",()=>{const origins=["https://time-estimate-checker.local"];const p=stagingActivation(k=>k==="TEC_SYNC_ALLOWED_ORIGINS"?JSON.stringify(origins):valid[k],o=>{assert.deepEqual(o.origins,origins);assert.equal(o.ownerFixtureOnly,true);return {handler:async()=>new Response("ok"),close:async()=>{}}});assert.equal(p.enabled,true);});
