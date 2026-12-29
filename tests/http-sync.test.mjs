import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {identityVerifier} from "../sync/identity.mjs";
import {syncServer} from "../sync/http.mjs";
import {syncFetch} from "../sync/fetch.mjs";
import {transport,syncOnce} from "../sync/client.mjs";
import {ReferenceStore,makeOperation,migrationPreview,stage} from "../sync/protocol.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const c=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const validate=r=>c.importPlan({schema_version:1,active:null,records:[r]},[]);
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",issuer="https://evaluation.invalid",audience="tec-test",now=2000000000;
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"});
const jwks={keys:[{...pair.publicKey.export({format:"jwk"}),kid:"test-key",alg:"ES256",use:"sig"}]};
const verifier=identityVerifier({issuer,audience,jwks,now:()=>now});
const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function token(subject=A,claims={},header={}){
 const data=encode({alg:"ES256",kid:"test-key",...header})+"."+encode({iss:issuer,aud:audience,sub:subject,iat:now-5,exp:now+600,...claims});
 return data+"."+sign("sha256",Buffer.from(data),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");
}
const rec=(id="r",title="synthetic")=>JSON.parse(JSON.stringify(c.transition(c.start(id,title,60000,1000,"Asia/Tokyo",-540),"complete",61000)));
test("asymmetric JWT rejects wrong claims, algorithm and tampering",async()=>{
 assert.deepEqual(await verifier(token()),{subject:A});
 for(const t of [token(A,{iss:"https://other.invalid"}),token(A,{aud:"wrong"}),token(A,{exp:now-60}),token(A,{iat:now+60}),token(A,{nbf:now+60}),token("not-uuid"),token(A,{}, {alg:"none"}),token(A,{}, {kid:"missing"}),token(A,{}, {jku:"https://evil.invalid"}),token(A,{exp:now+10000}),token().replace(/\.[^.]+$/,".AAAA")])assert.equal(await verifier(t),null);
 const rsa=generateKeyPairSync("rsa",{modulusLength:2048}),v=identityVerifier({issuer,audience,now:()=>now,jwks:{keys:[{...rsa.publicKey.export({format:"jwk"}),kid:"rsa",alg:"RS256"}]}});
 const data=encode({alg:"RS256",kid:"rsa"})+"."+encode({iss:issuer,aud:audience,sub:A,iat:now-5,exp:now+500});
 assert.deepEqual(await v(data+"."+sign("sha256",Buffer.from(data),rsa.privateKey).toString("base64url")),{subject:A});
});
async function server(t,store=new ReferenceStore(validate)){
 const s=syncServer({verifyIdentity:verifier,validateRecord:validate,store,allowedOrigins:["https://example.invalid"]});
 await new Promise(resolve=>s.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>s.close(resolve)));
 return "http://127.0.0.1:"+s.address().port+"/";
}
const api=(url,subject=A)=>transport({baseUrl:url,token:async()=>token(subject),allowLoopback:true});
function memory(snapshot){let current={version:1,snapshot:structuredClone(snapshot)};return {read:async()=>structuredClone(current),compareAndSet:async(_,version,next)=>{if(version!==current.version)return false;current={version:version+1,snapshot:structuredClone(next)};return true;}};}
test("real HTTP boundary enforces scope, input integrity and origin",async t=>{
 const url=await server(t),a=api(url),b=api(url,B),op=await makeOperation({deviceId:"a",opId:"one",baseRevision:0,record:rec()},validate);
 assert.equal((await a.push(op)).status,"applied");assert.equal((await b.pull(0,10)).changes.length,0);
 await assert.rejects(a.push({...op,owner:B}),/400/);await assert.rejects(a.push({...op,hash:"0".repeat(64)}),/400/);
 const post=(headers,data)=>fetch(url+"v2/push",{method:"POST",headers,body:data});
 assert.equal((await post({"Content-Type":"application/json"},"{}")).status,401);
 assert.equal((await post({Authorization:"Bearer invalid","Content-Type":"application/json"},"{}")).status,401);
 assert.equal((await post({Authorization:"Bearer "+token(),"Content-Type":"application/json",Origin:"https://evil.invalid"},"{}")).status,403);
 assert.equal((await post({Authorization:"Bearer "+token(),"Content-Type":"text/plain"},"{}")).status,415);
 assert.equal((await post({Authorization:"Bearer "+token(),"Content-Type":"application/json"},"{")).status,400);
 assert.equal((await post({Authorization:"Bearer "+token(),"Content-Type":"application/json"}," ".repeat(960000))).status,413);
 const cors=await fetch(url+"v2/pull",{method:"OPTIONS",headers:{Origin:"https://example.invalid","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type"}});
 assert.equal(cors.status,204);assert.equal(cors.headers.get("access-control-allow-origin"),"https://example.invalid");
});
test("lost response retries idempotently and concurrent edits remain explicit conflicts",async t=>{
 const url=await server(t),remote=api(url),initial={schema_version:1,active:null,records:[rec()]};
 const a=memory(await migrationPreview(initial,"a",()=>"first",validate));
 const b=memory(await migrationPreview({schema_version:1,records:[]},"b",()=>"unused",validate));
 const pass=(outbox,api=remote)=>syncOnce({outbox,key:"test",api,validate});
 await assert.rejects(pass(a,{...remote,push:async op=>{await remote.push(op);throw Error("lost response");}}),/lost response/);
 assert.equal((await a.read()).snapshot.pending.length,1);
 assert.equal((await pass(a)).pending,0);await pass(b);
 const aa=await a.read(),bb=await b.read();
 await a.compareAndSet("test",aa.version,await stage(aa.snapshot,rec("r","edit A"),"edit-a",validate));
 await b.compareAndSet("test",bb.version,await stage(bb.snapshot,rec("r","edit B"),"edit-b",validate));
 await pass(a);const out=await pass(b);assert.equal(out.conflicts,1);
 assert.equal((await b.read()).snapshot.conflicts[0].local.record.title,"edit B");
 assert.equal((await remote.pull(0,10)).changes.length,2);
});
test("untrusted response cannot clear a pending operation",async()=>{
 const a=memory(await migrationPreview({schema_version:1,records:[rec()]},"a",()=>"one",validate));
 const op=(await a.read()).snapshot.pending[0];
 await assert.rejects(syncOnce({outbox:a,key:"test",validate,api:{push:async()=>({status:"applied",entry:{recordId:op.recordId,record:rec("r","tampered"),revision:1,cursor:1,hash:op.hash}}),pull:async()=>({changes:[],cursor:0,hasMore:false})}}),/hash mismatch/);
 assert.equal((await a.read()).snapshot.pending.length,1);
});
test("server failure gives generic retry response; transport rejects insecure nonlocal URL",async t=>{
 const url=await server(t,{push:()=>{throw Error("private secret");},pull:()=>{throw Error("private secret");}});
 const res=await fetch(url+"v2/pull",{method:"POST",headers:{Authorization:"Bearer "+token(),"Content-Type":"application/json"},body:JSON.stringify({cursor:0,limit:1})});
 assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:"retry_later"});
 assert.throws(()=>transport({baseUrl:"http://example.invalid/",token:async()=>token()}),/unsafe/);
});

test("transport pins identity for a single instance",async t=>{
 const url=await server(t);let calls=0;
 const tr=transport({baseUrl:url,allowLoopback:true,token:async()=>token(calls++===0?A:B)});
 const op=await makeOperation({deviceId:"a",opId:"one",baseRevision:0,record:rec()},validate);
 await tr.push(op);assert.equal((await tr.pull(0,10)).changes.length,1);assert.equal(calls,1);
});

test("Fetch runtime parity: real JWT, replay, conflicts, scope, CORS, bounded body",async()=>{
 const handle=syncFetch({verifyIdentity:verifier,validateRecord:validate,store:new ReferenceStore(validate),allowedOrigins:["https://example.invalid"]});
 const request=(path,input,headers={},method="POST")=>handle(new Request("https://evaluation.invalid"+path,{method,headers:{"Content-Type":"application/json",Authorization:"Bearer "+token(),...headers},...(method==="POST"?{body:typeof input==="string"?input:JSON.stringify(input)}:{})}));
 const op=await makeOperation({deviceId:"a",opId:"one",baseRevision:0,record:rec()},validate);
 const first=await request("/v2/push",op);assert.equal(first.status,200);assert.equal(first.headers.get("cache-control"),"no-store");assert.equal((await first.json()).status,"applied");
 const retry=await request("/v2/push",op);assert.equal((await retry.json()).status,"applied");
 const edit=await makeOperation({deviceId:"b",opId:"two",baseRevision:0,record:rec("r","another")},validate);assert.equal((await(await request("/v2/push",edit)).json()).status,"conflict");
 assert.equal((await(await request("/v2/pull",{cursor:0,limit:10},{Authorization:"Bearer "+token(B)})).json()).changes.length,0);
 for(const [path,input,headers,status] of [
 ["/v2/push",{...op,owner:B},{},400],
 ["/v2/push",{...op,hash:"0".repeat(64)},{},400],
 ["/v2/pull",{cursor:0,limit:10},{Authorization:"Bearer invalid"},401],
 ["/v2/pull",{cursor:0,limit:10},{Origin:"https://evil.invalid"},403],
 ["/v2/pull",{cursor:0,limit:10},{"Content-Type":"text/plain"},415],
 ["/v2/pull","{",{},400],["/v2/pull"," ".repeat(960000),{},413],
 ["/v2/pull",{},{"X-Large":"x".repeat(17000)},431],
 ["/v2/pull?x=1",{}, {},404]
 ])assert.equal((await request(path,input,headers)).status,status);
 const preflight=await request("/v2/pull",null,{Origin:"https://example.invalid","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type"},"OPTIONS");assert.equal(preflight.status,204);assert.equal(preflight.headers.get("access-control-allow-origin"),"https://example.invalid");
 assert.equal((await request("/v2/pull",null,{Origin:"https://example.invalid","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"x-private"},"OPTIONS")).status,403);
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(480000));c.enqueue(new Uint8Array(480000));c.close();}});
 const tooLarge=await handle(new Request("https://evaluation.invalid/v2/pull",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token()},body:stream,duplex:"half"}));assert.equal(tooLarge.status,413);
 const invalidUtf=await handle(new Request("https://evaluation.invalid/v2/pull",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token()},body:new Uint8Array([255])}));assert.equal(invalidUtf.status,400);
});
test("Fetch runtime fails closed on missing adapters and hides storage errors",async()=>{
 assert.throws(()=>syncFetch({}),/configuration/);
 const handle=syncFetch({verifyIdentity:verifier,validateRecord:validate,store:{push(){throw Error("private");},pull(){throw Error("private");}}});
 const res=await handle(new Request("https://evaluation.invalid/v2/pull",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token()},body:JSON.stringify({cursor:0,limit:1})}));
 assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:"retry_later"});
});

test("WebCrypto adapter rejects private fields and weak RSA without weakening JWT checks",async()=>{
 const key=jwks.keys[0];
 for(const field of ["d","p","q","dp","dq","qi","oth","priv"]){
   assert.throws(()=>identityVerifier({issuer,audience,jwks:{keys:[{...key,[field]:undefined}]}}),/invalid public key/);
 }
 const weak=generateKeyPairSync("rsa",{modulusLength:1024});
 assert.throws(()=>identityVerifier({issuer,audience,jwks:{keys:[{...weak.publicKey.export({format:"jwk"}),kid:"weak",alg:"RS256"}]}}),/weak public key/);
 const invalid=identityVerifier({issuer,audience,jwks:{keys:[{...key,x:Buffer.alloc(32).toString("base64url"),y:Buffer.alloc(32).toString("base64url")}]},now:()=>now});
 assert.equal(await invalid(token()),null);
});
