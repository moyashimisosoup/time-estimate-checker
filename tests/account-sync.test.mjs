import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {accountController,accountKey} from "../sync/account.mjs";
import {identityVerifier} from "../sync/identity.mjs";
import {syncFetch} from "../sync/fetch.mjs";
import {ReferenceStore} from "../sync/protocol.mjs";
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",issuer="https://evaluation.invalid",audience="tec-test",now=2000000000;
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"});
const verifier=identityVerifier({issuer,audience,now:()=>now,jwks:{keys:[{...pair.publicKey.export({format:"jwk"}),alg:"ES256",kid:"test"}]}});
const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function token(sub){const s=encode({alg:"ES256",kid:"test"})+"."+encode({iss:issuer,aud:audience,sub,iat:now-1,exp:now+100});return s+"."+sign("sha256",Buffer.from(s),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");}
const copy=x=>structuredClone(x);
const validate=r=>{if(r.status!=="completed"||typeof r.title!=="string")throw Error("fixture");};
const rec=title=>({id:"r",status:"completed",title});
function fixture(){
 const m=new Map(),store=new ReferenceStore(validate),handle=syncFetch({verifyIdentity:verifier,validateRecord:validate,store});
 const outbox={async read(k){return copy(m.get(k)??null);},async compareAndSet(k,v,s){if((m.get(k)?.version??0)!==v)return false;m.set(k,copy({version:v+1,snapshot:s}));return true;}};
 let fetcher=(url,init)=>handle(new Request(url,init));
 const controller=accountController({issuer,audience,verifyIdentity:verifier,outbox,baseUrl:"https://evaluation.invalid/",fetcher:(...a)=>fetcher(...a),validate});
 return {controller,store,m,outbox,setFetcher:f=>{fetcher=f;},handle};
}
test("account namespace includes issuer audience and normalized subject",async()=>{
 const a=await accountKey({issuer,audience,subject:A});
 assert.equal(a,await accountKey({issuer,audience,subject:A.toUpperCase()}));
 assert.notEqual(a,await accountKey({issuer,audience:"other",subject:A}));
 assert.notEqual(a,await accountKey({issuer:"https://other.invalid",audience,subject:A}));
 assert.notEqual(a,await accountKey({issuer,audience,subject:B}));
});
test("switch isolates pending edits, stable device ID, credentials and server records",async()=>{
 const f=fixture(),a=await f.controller.signIn(token(A));await a.enqueue(rec("A"),"one");
 const key=await accountKey({issuer,audience,subject:A}),device=f.m.get(key).snapshot.deviceId;
 const b=await f.controller.signIn(token(B));assert.equal((await b.status()).pending,0);
 await assert.rejects(a.sync(),/session changed/);
 await b.enqueue(rec("B"),"one");await b.sync();
 assert.equal(f.store.pull(B).changes[0].record.title,"B");assert.equal(f.store.pull(A).changes.length,0);
 const again=await f.controller.signIn(token(A));assert.equal((await again.status()).pending,1);
 assert.equal(f.m.get(key).snapshot.deviceId,device);await again.sync();
 assert.equal(f.store.pull(A).changes[0].record.title,"A");
 f.controller.signOut();assert.equal(f.controller.current(),null);await assert.rejects(again.status(),/session changed/);
});
test("invalid credential fails closed without creating a new account",async()=>{
 const f=fixture();const a=await f.controller.signIn(token(A));await assert.rejects(f.controller.signIn("invalid"),/unauthenticated/);
 assert.equal(f.m.size,1);assert.equal(f.controller.current(),null);await assert.rejects(a.status(),/session changed/);
});
test("in-flight old response cannot update new account; retry old receipt",async()=>{
 const f=fixture(),a=await f.controller.signIn(token(A));await a.enqueue(rec("A"),"one");
 let release,arrived;const gate=new Promise(r=>release=r),ready=new Promise(r=>arrived=r);
 f.setFetcher(async(url,init)=>{const response=await f.handle(new Request(url,init));arrived();await gate;return response;});
 const pending=a.sync();const rejected=assert.rejects(pending,/session changed/);
 await ready;const b=await f.controller.signIn(token(B));release();await rejected;
 assert.equal((await b.status()).pending,0);assert.equal(f.store.pull(B).changes.length,0);
 f.setFetcher((url,init)=>f.handle(new Request(url,init)));
 const again=await f.controller.signIn(token(A));assert.equal((await again.status()).pending,1);await again.sync();
 assert.equal(f.store.pull(A).changes.length,1);assert.equal((await again.status()).pending,0);
});
