import test from "node:test";
import assert from "node:assert/strict";
import {transport} from "../sync/client.mjs";
import {stagingEdgeRoute} from "../evaluation/supabase/edge-route.mjs";
import {syncFetch} from "../sync/fetch.mjs";
const root="https://synthetic.supabase.co";
const base=root+"/functions/v1/tec-staging-sync/";
const origin="https://pilot.example.invalid";
const id="aaaaaaaa-0000-4000-8000-000000000001";
test("v3 Edge transport preserves exact function prefix and credentials",async()=>{
 const calls=[];
 const api=transport({baseUrl:base,wireVersion:3,token:async()=>"synthetic",fetcher:async(u,opts)=>{
  calls.push([u.href,opts]);return Response.json({changes:[],cursor:0,hasMore:false});
 }});
 await api.pull(0,8);
 assert.equal(calls[0][0],base+"v3/pull");
 assert.equal(calls[0][1].headers.Authorization,"Bearer synthetic");
 assert.equal(calls[0][1].redirect,"error");
 for(const u of [base+"other/",base+"?x=1",root+"/functions/v1/other/","https://evil.example/functions/v1/tec-staging-sync/","https://synthetic.supabase.co:8080/functions/v1/tec-staging-sync/"]){
  assert.throws(()=>transport({baseUrl:u,wireVersion:3,token:async()=>"x"}));
 }
 assert.throws(()=>transport({baseUrl:base,wireVersion:2,token:async()=>"x"}));
});
test("provider route preserves POST body, origin, token and CORS preflight",async()=>{
 let count=0;
 const gateway=syncFetch({wireVersion:3,allowedOrigins:[origin],verifyIdentity:async t=>t==="synthetic"?{subject:id}:null,validateRecord:()=>{},store:{push:async()=>{throw Error("unexpected")},pull:async(subject,cursor,limit)=>{count++;assert.equal(subject,id);assert.equal(cursor,0);assert.equal(limit,8);return {changes:[],cursor,hasMore:false};}}});
 const route=stagingEdgeRoute(gateway);
 const url=root+"/tec-staging-sync/v3/pull";
 const post=(o,t)=>route(new Request(url,{method:"POST",headers:{Origin:o,Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify({cursor:0,limit:8})}));
 let p=await post(origin,"synthetic");
 assert.equal(p.status,200);assert.equal(p.headers.get("access-control-allow-origin"),origin);assert.equal(count,1);
 assert.equal((await post(origin,"wrong")).status,401);
 assert.equal((await post("https://wrong.invalid","synthetic")).status,403);
 let opts=await route(new Request(url,{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type"}}));
 assert.equal(opts.status,204);assert.equal(count,1);
 for(const tail of ["?x=1","/extra"]){assert.equal((await route(new Request(url+tail))).status,404);}
 assert.equal((await route(new Request(root+"/v3/pull"))).status,404);
 assert.equal(count,1);
});
