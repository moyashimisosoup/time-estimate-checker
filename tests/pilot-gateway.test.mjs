import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {pilotGateway} from "../sync/pilot-gateway.mjs";
import {archiveAdapter} from "../sync/archive.mjs";
import {archiveReferenceStore} from "../sync/archive-wire.mjs";
import {makeOperation} from "../sync/protocol.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8"),core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",projectUrl="https://synthetic.supabase.co",issuer=projectUrl+"/auth/v1",origin="https://pilot.evaluation.invalid",now=2000000000;
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"}),jwk={...pair.publicKey.export({format:"jwk"}),alg:"ES256",kid:"test"};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const token=(sub,extra={})=>{const body=enc({alg:"ES256",kid:"test"})+"."+enc({iss:issuer,aud:"authenticated",sub,iat:now-1,exp:now+100,...extra});return body+"."+sign("sha256",Buffer.from(body),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");};
function fixture(){
 const store=archiveReferenceStore(core),calls=[];
 const query=async(sql,p)=>{calls.push([sql,p]);const result=sql.includes(".push(")?await store.push(p[0],JSON.parse(p[1])):store.pull(p[0],p[1],p[2]);return {rows:[{result}]};};
 const config={projectUrl,origin,allowedSubjects:[A],query,core,now:()=>now,providerFetch:async()=>new Response(JSON.stringify({keys:[jwk]}))};
 return {config,handle:pilotGateway(config),calls,store};
}
const send=(handle,path,credential,data,site=origin)=>handle(new Request("https://api.evaluation.invalid/v3/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+credential,...(site?{Origin:site}:{})},body:JSON.stringify(data)}));
test("explicit pilot allowlist and origin guard reject before database access",async()=>{
 const f=fixture();
 for(const [credential,site,status] of [[token(B),origin,401],[token(A,{exp:now-1}),origin,401],[token(A),"https://wrong.invalid",403],[token(A),null,403]]){
  assert.equal((await send(f.handle,"pull",credential,{cursor:0,limit:20},site)).status,status);
 }
 assert.equal(f.calls.length,0);
 const pre=await f.handle(new Request("https://api.evaluation.invalid/v3/pull",{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,content-type"}}));
 assert.equal(pre.status,204);assert.equal(f.calls.length,0);
 const res=await send(f.handle,"pull",token(A),{cursor:0,limit:100});assert.equal(res.status,200);assert.deepEqual(f.calls[0][1],[A,0,8]);
 assert.throws(()=>pilotGateway({...f.config,allowedSubjects:[]}),/pilot subjects/);
 assert.throws(()=>pilotGateway({...f.config,origin:origin+"/path"}),/origin/);
});
test("valid record is sent only to verified UUID, never a client supplied owner",async()=>{
 const f=fixture(),record=JSON.parse(JSON.stringify(core.transition(core.start("r","fixture",60000,1000,"Asia/Tokyo",-540),"complete",61000))),unit={archiveVersion:1,id:"r",status:"completed",record,trial:null};
 const op=await makeOperation({deviceId:"device",opId:"operation",baseRevision:0,record:unit},archiveAdapter(core).validate),wire={...op,protocol:3};
 assert.equal((await send(f.handle,"push",token(A),{...wire,owner:B})).status,400);assert.equal(f.calls.length,0);
 assert.equal((await send(f.handle,"push",token(A),wire)).status,200);assert.equal(f.calls[0][1][0],A);
 assert.equal(f.store.pull(B).changes.length,0);
});
