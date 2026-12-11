import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {webIdentityVerifier,rotatingIdentityVerifier} from "../sync/web-identity.mjs";
const issuer="https://evaluation.invalid/auth/v1",audience="authenticated",subject="11111111-1111-4111-8111-111111111111";
const t=2000000000,claims={iss:issuer,aud:audience,sub:subject,iat:t-1,exp:t+600};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function fixture(alg,kid){
 const pair=alg==="ES256"?generateKeyPairSync("ec",{namedCurve:"P-256"}):generateKeyPairSync("rsa",{modulusLength:2048});
 const jwk={...pair.publicKey.export({format:"jwk"}),alg,kid,use:"sig"};
 return {jwk,token:(c=claims,h={})=>{const body=enc({alg,kid,...h})+"."+enc(c);return body+"."+sign("sha256",Buffer.from(body),alg==="ES256"?{key:pair.privateKey,dsaEncoding:"ieee-p1363"}:pair.privateKey).toString("base64url");}};
}
const ec=fixture("ES256","ec"),rsa=fixture("RS256","rsa");
test("runtime-neutral verifier supports asymmetric signatures and rejects wrong claims or header key substitution",async()=>{
 const v=await webIdentityVerifier({issuer,audience,jwks:{keys:[ec.jwk,rsa.jwk]},now:()=>t});
 for(const f of [ec,rsa]){
  assert.deepEqual(await v(f.token()),{subject});
  for(const c of [{...claims,iss:"https://other.invalid"},{...claims,aud:"other"},{...claims,exp:t-60},{...claims,sub:"not-uuid"},{...claims,iat:t+100}])assert.equal(await v(f.token(c)),null);
  assert.equal(await v(f.token(claims,{jku:"https://other.invalid/key"})),null);
  const [a,b,s]=f.token().split(".");assert.equal(await v(a+"."+b+"."+(s[0]==="A"?"B":"A")+s.slice(1)),null);
 }
 await assert.rejects(webIdentityVerifier({issuer,audience,jwks:{keys:[ec.jwk,ec.jwk]},now:()=>t}),/invalid public key/);
 await assert.rejects(webIdentityVerifier({issuer,audience,jwks:{keys:[{...ec.jwk,d:"private"}]},now:()=>t}),/invalid public key/);
});
test("fixed endpoint single-flight, bounded unknown-key refresh, expiry fails closed",async()=>{
 let now=t,calls=0,keys=[ec.jwk],fail=false;
 const v=rotatingIdentityVerifier({issuer,audience,jwksUrl:issuer+"/.well-known/jwks.json",now:()=>now,ttl:30,minRefresh:5,fetcher:async(url,init)=>{
  calls++;assert.equal(url,issuer+"/.well-known/jwks.json");assert.equal(init.redirect,"error");assert.equal(init.credentials,"omit");assert.equal(init.headers.Authorization,undefined);
  if(fail)throw Error("offline");return new Response(JSON.stringify({keys}));
 }});
 assert.deepEqual(await Promise.all([v(ec.token()),v(ec.token())]),[{subject},{subject}]);assert.equal(calls,1);
 assert.equal(await v(rsa.token()),null);assert.equal(calls,1);
 keys=[rsa.jwk];now+=6;assert.deepEqual(await v(rsa.token()),{subject});assert.equal(calls,2);assert.equal(await v(ec.token()),null);
 fail=true;now+=31;assert.equal(await v(rsa.token()),null);assert.equal(calls,3);assert.equal(await v(rsa.token()),null);assert.equal(calls,3);
 assert.equal(await v(rsa.token({...claims,iss:"https://evil.invalid"})),null);assert.equal(calls,3);
 assert.throws(()=>rotatingIdentityVerifier({issuer,audience,jwksUrl:"https://evil.invalid/keys"}),/configuration/);
});
