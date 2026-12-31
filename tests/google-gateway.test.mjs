import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {googleGateway} from "../sync/google-gateway.mjs";
import {googleActivation} from "../evaluation/supabase/google-activation.mjs";
import {archiveAdapter} from "../sync/archive.mjs";
import {archiveReferenceStore} from "../sync/archive-wire.mjs";
import {makeOperation} from "../sync/protocol.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8"),core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",login="https://login.example.invalid",page="https://app.example.invalid",desktop="https://time-estimate-checker.local",now=2000000000;
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"}),other=generateKeyPairSync("ec",{namedCurve:"P-256"}),jwk={...pair.publicKey.export({format:"jwk"}),alg:"ES256",use:"sig",kid:"k"};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const proof=(sub,extra={},key=pair)=>{const body=enc({alg:"ES256",kid:"k"})+"."+enc({iss:login,aud:"time-estimate",sub,iat:now-1,exp:now+899,...extra});return body+"."+sign("sha256",Buffer.from(body),{key:key.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");};
function fixture(){
 const store=archiveReferenceStore(core),calls=[],keys=[];
 const query=async(sql,p)=>{calls.push(p);return {rows:[{result:sql.includes(".push(")?await store.push(p[0],JSON.parse(p[1])):store.pull(p[0],p[1],p[2])}]};};
 const config={login,origins:[page,desktop],query,core,now:()=>now,providerFetch:async u=>{keys.push(u);return Response.json({keys:[jwk]});}};
 return {config,handle:googleGateway(config),calls,keys,store};
}
const send=(handle,path,credential,data,origin=page)=>handle(new Request("https://sync.invalid/v3/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+credential,...(origin?{Origin:origin}:{})},body:JSON.stringify(data)}));
test("only a current proof from the login server reaches the database",async()=>{
 const f=fixture(),pull={cursor:0,limit:100};
 for(const bad of [proof(A,{iss:"https://synthetic.supabase.co/auth/v1",aud:"authenticated"}),proof(A,{aud:"another-app"}),proof(A,{exp:now-6}),proof(A,{exp:now+3600}),proof("not-a-uuid"),proof(A,{},other),"x.y.z"])assert.equal((await send(f.handle,"pull",bad,pull)).status,401);
 for(const site of ["https://other.example.invalid",null])assert.equal((await send(f.handle,"pull",proof(A),pull,site)).status,403);
 assert.equal(f.calls.length,0);
 for(const site of [page,desktop]){const r=await send(f.handle,"pull",proof(A),pull,site);assert.equal(r.status,200);assert.equal(r.headers.get("access-control-allow-origin"),site);}
 assert.deepEqual(f.calls,[[A,0,8],[A,0,8]]);assert.deepEqual([...new Set(f.keys)],[login+"/.well-known/jwks.json"]);
});
test("each account sees its own records only",async()=>{
 const f=fixture(),record=JSON.parse(JSON.stringify(core.transition(core.start("r","fictional",60000,1000,"Asia/Tokyo",-540),"complete",61000)));
 const op={...await makeOperation({deviceId:"d",opId:"o",baseRevision:0,record:{archiveVersion:1,id:"r",status:"completed",record,trial:null}},archiveAdapter(core).validate),protocol:3};
 assert.equal((await send(f.handle,"push",proof(A),{...op,owner:B})).status,400);assert.equal((await send(f.handle,"push",proof(A),op)).status,200);
 assert.equal((await (await send(f.handle,"pull",proof(A),{cursor:0,limit:8})).json()).changes.length,1);assert.equal((await (await send(f.handle,"pull",proof(B),{cursor:0,limit:8})).json()).changes.length,0);
});
test("addresses must be exact",()=>{
 const {config}=fixture();
 for(const bad of [{login:"http://login.example.invalid"},{login:login+"/"},{login:desktop},{origins:[]},{origins:[page,page]},{origins:[page+"/tool/"]},{origins:["*"]},{origins:[login]},{origins:[page,desktop,"https://third.example.invalid"]},{query:null}])assert.throws(()=>googleGateway({...config,...bad}));
});
const env={TEC_SYNC_ACTIVATION:"google-login-v1",SUPABASE_URL:"https://synthetic.supabase.co",TEC_SYNC_EXPECTED_PROJECT_URL:"https://synthetic.supabase.co",TEC_SYNC_LOGIN_ORIGIN:login,TEC_SYNC_ALLOWED_ORIGINS:JSON.stringify([page,desktop]),TEC_RUNTIME_DB_PASSWORD:"synthetic-only-password-123456789",TEC_RUNTIME_DB_CA:"-----BEGIN CERTIFICATE-----\nsynthetic-only\n-----END CERTIFICATE-----"};
test("the server stays off until every setting is present and exact",async()=>{
 const seen=[];assert.equal(googleActivation(k=>{seen.push(k);},()=>assert.fail()).enabled,false);assert.deepEqual(seen,["TEC_SYNC_ACTIVATION"]);
 for(const patch of [...Object.keys(env).map(k=>({[k]:undefined})),{TEC_SYNC_ACTIVATION:"owner-pilot-fixture-v2"},{SUPABASE_URL:"https://different.supabase.co"},{TEC_SYNC_LOGIN_ORIGIN:"https://synthetic.supabase.co"},{TEC_SYNC_LOGIN_ORIGIN:login+"/x"},{TEC_SYNC_ALLOWED_ORIGINS:'["http://app.example.invalid"]'},{TEC_SYNC_ALLOWED_ORIGINS:"[]"},{TEC_RUNTIME_DB_PASSWORD:"short"}]){
  const p=googleActivation(k=>({...env,...patch})[k],()=>assert.fail("composed"));assert.equal(p.enabled,false,JSON.stringify(patch));assert.equal((await p.handler()).status,503);
 }
 const p=googleActivation(k=>env[k],o=>{assert.deepEqual(o,{projectUrl:env.SUPABASE_URL,login,origins:[page,desktop],password:env.TEC_RUNTIME_DB_PASSWORD,ca:env.TEC_RUNTIME_DB_CA});return {handler:async()=>{throw Error("private detail");},close:async()=>{}};});
 assert.equal(p.enabled,true);const r=await p.handler(new Request("https://synthetic.supabase.co/"));assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"sync_unavailable"});
});
