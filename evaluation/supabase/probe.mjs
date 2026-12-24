// Real SDK, isolated synthetic HTTP fixture; never contacts an auth service.
import {createClient} from "@supabase/supabase-js";
import {supabaseAuthAdapter} from "../../sync/supabase-auth.mjs";
import {generateKeyPairSync,sign} from "node:crypto";
import assert from "node:assert/strict";
const url="https://synthetic.supabase.co",issuer=url+"/auth/v1",subject="11111111-1111-4111-8111-111111111111",email="fixture@example.invalid";
const now=()=>Math.floor(Date.now()/1000),pair=generateKeyPairSync("ec",{namedCurve:"P-256"});
const jwk={...pair.publicKey.export({format:"jwk"}),alg:"ES256",kid:"fixture"};
const user={id:subject,aud:"authenticated",role:"authenticated",email,app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
let serial=0;
function issue(){
 const body=enc({alg:"ES256",kid:"fixture"})+"."+enc({iss:issuer,aud:"authenticated",sub:subject,iat:now(),exp:now()+300,role:"authenticated",session_id:subject,jti:"fixture-"+(++serial)});
 const access_token=body+"."+sign("sha256",Buffer.from(body),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");
 return {access_token,token_type:"bearer",expires_in:300,expires_at:now()+300,refresh_token:"synthetic-refresh-"+serial,user};
}
const hash="ab12".repeat(14),requests=[],reply=x=>new Response(JSON.stringify(x),{status:200,headers:{"Content-Type":"application/json"}});
let token=null;
async function providerFetch(input,init){
 const req=new Request(input,init),u=new URL(req.url);
 assert.equal(u.origin,url);assert.equal(req.redirect,"error");assert.equal(req.credentials,"omit");
 requests.push([req.method,u.pathname]);
 if(u.pathname=== "/auth/v1/.well-known/jwks.json"){assert.equal(req.headers.get("authorization"),null);return reply({keys:[jwk]});}
 if(u.pathname==="/auth/v1/otp"){const b=await req.json();assert.equal(b.email,email);assert.equal(b.create_user,false);return reply({});}
 if(u.pathname==="/auth/v1/verify"){const b=await req.json();if(b.token_hash)assert.deepEqual([b.token_hash,b.type,b.email,b.token],[hash,"email",undefined,undefined]);else{assert.equal(b.email,email);assert.equal(b.token,"123456");assert.equal(b.type,"email");}const s=issue();token=s.access_token;return reply(s);}
 if(u.pathname==="/auth/v1/token"){assert.equal(u.searchParams.get("grant_type"),"refresh_token");const b=await req.json();assert.match(b.refresh_token,/^synthetic-refresh-/);const s=issue();token=s.access_token;return reply(s);}
 if(u.pathname==="/auth/v1/user"){assert.equal(req.headers.get("authorization"),"Bearer "+token);return reply(user);}
 if(u.pathname==="/auth/v1/logout"){assert.equal(u.searchParams.get("scope"),"local");return new Response(null,{status:204});}
 throw Error("unexpected synthetic endpoint "+u.pathname);
}
const map=new Map(),outbox={read:async k=>structuredClone(map.get(k)??null),compareAndSet:async(k,v,s)=>{if((map.get(k)?.version??0)!==v)return false;map.set(k,structuredClone({version:v+1,snapshot:s}));return true;}};
let epoch=0;
const adapter=supabaseAuthAdapter({createClient,projectUrl:url,publishableKey:"sb_publishable_synthetic_only",baseUrl:"https://sync.evaluation.invalid/",outbox,archiveAdapter:{validate:()=>{}},sessionFence:{rotate:()=>++epoch,isCurrent:e=>e===epoch},now,providerFetch,apiFetch:async()=>{throw Error("unexpected sync");}});
await adapter.requestCode(email);const a=await adapter.verifyCode("123456");assert.equal(adapter.current(),a);
const b=await adapter.refresh();assert.equal(adapter.current(),b);await assert.rejects(a.status(),/session changed/);
assert.equal(map.size,1);assert.deepEqual(await adapter.signOut(),{local:true,providerRevoked:true});assert.equal(adapter.current(),null);
assert.equal(requests.filter(x=>x[1]==="/auth/v1/.well-known/jwks.json").length,1);
assert.equal(requests.filter(x=>x[1]==="/auth/v1/user").length,2);
await adapter.requestCode(email);const c=await adapter.verifyCode(url+"/auth/v1/verify?token="+hash+"&type=magiclink&redirect_to=http://localhost:3000");assert.equal(adapter.current(),c);
assert.deepEqual(requests.filter(x=>x[1]==="/auth/v1/verify").map(x=>x[0]),["POST","POST"]);await adapter.signOut();
assert(!JSON.stringify([...map.values()]).includes("synthetic-refresh"));
console.log("PASS: real SDK OTP and pasted mail link, verified user, same-account refresh, local logout; synthetic HTTP only");
