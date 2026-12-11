// Local-only synthetic runtime probe. Not a production endpoint.
import { generateKeyPairSync, sign } from "node:crypto";
import { core } from "./core.generated.mjs";
import { identityVerifier } from "../../sync/identity.mjs";
import { syncFetch } from "../../sync/fetch.mjs";
import { ReferenceStore, makeOperation } from "../../sync/protocol.mjs";
const A="11111111-1111-4111-8111-111111111111", B="22222222-2222-4222-8222-222222222222";
const issuer="https://evaluation.invalid", audience="tec-test", now=2000000000;
const validate=r=>core.importPlan({schema_version:1,active:null,records:[r]},[]);
const rec=(title="synthetic")=>JSON.parse(JSON.stringify(core.transition(core.start("r",title,60000,1000,"Asia/Tokyo",-540),"complete",61000)));
const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function check(ok,label){if(!ok)throw Error(label);}
async function probe(){
 const pairs=[["ES256",generateKeyPairSync("ec",{namedCurve:"P-256"})],["RS256",generateKeyPairSync("rsa",{modulusLength:2048})]];
 const jwks={keys:pairs.map(([alg,p])=>({...p.publicKey.export({format:"jwk"}),kid:alg,alg,use:"sig"}))};
 const verifier=identityVerifier({issuer,audience,jwks,now:()=>now});
 function token(subject=A,alg="ES256",claims={}){
  const p=pairs.find(([a])=>a===alg)[1];
  const data=encode({alg,kid:alg})+"."+encode({iss:issuer,aud:audience,sub:subject,iat:now-5,exp:now+600,...claims});
  const key=alg==="ES256"?{key:p.privateKey,dsaEncoding:"ieee-p1363"}:p.privateKey;
  return data+"."+sign("sha256",Buffer.from(data),key).toString("base64url");
 }
 check((await verifier(token(A,"RS256")))?.subject===A,"RS256");
 check((await verifier(token()))?.subject===A,"ES256");
 check(await verifier(token(A,"ES256",{aud:"wrong"}))===null,"wrong audience");
 const handle=syncFetch({verifyIdentity:verifier,validateRecord:validate,store:new ReferenceStore(validate),allowedOrigins:["https://example.invalid"]});
 const req=(path,input,headers={},method="POST")=>handle(new Request("https://evaluation.invalid"+path,{method,headers:{"Content-Type":"application/json",Authorization:"Bearer "+token(),...headers},...(method==="POST"?{body:typeof input==="string"?input:JSON.stringify(input)}:{})}));
 const op=await makeOperation({deviceId:"a",opId:"one",baseRevision:0,record:rec()},validate);
 const first=await req("/v2/push",op);
 check(first.status===200&&first.headers.get("Cache-Control")==="no-store"&&(await first.json()).status==="applied","push");
 check((await(await req("/v2/push",op)).json()).status==="applied","replay");
 const edit=await makeOperation({deviceId:"b",opId:"two",baseRevision:0,record:rec("another")},validate);
 check((await(await req("/v2/push",edit)).json()).status==="conflict","CAS");
 check((await(await req("/v2/pull",{cursor:0,limit:10},{Authorization:"Bearer "+token(B)})).json()).changes.length===0,"scope");
 check((await(await req("/v2/pull",{cursor:0,limit:10})).json()).changes.length===1,"cursor");
 for(const [input,headers,status] of [[{...op,owner:B},{},400],[{...op,hash:"0".repeat(64)},{},400],[op,{Authorization:"Bearer invalid"},401],[op,{Origin:"https://evil.invalid"},403],[op,{"Content-Type":"text/plain"},415],["{",{},400],[" ".repeat(960000),{},413]])check((await req("/v2/push",input,headers)).status===status,"reject "+status);
 const cors=await req("/v2/pull",null,{Origin:"https://example.invalid","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type"},"OPTIONS");
 check(cors.status===204&&cors.headers.get("Access-Control-Allow-Origin")==="https://example.invalid","CORS");
 return {ok:true,checks:["RS256","ES256","claims","shared-v1-core","push","replay","CAS","scope","cursor","integrity","request limits","CORS"]};
}
export default {async fetch(request){
 const u=new URL(request.url);
 if(request.method!=="GET"||u.pathname!=="/__evaluation"||!["127.0.0.1","localhost"].includes(u.hostname))return new Response("not found",{status:404});
 try{return Response.json(await probe(),{headers:{"Cache-Control":"no-store"}});}
 catch(e){return Response.json({ok:false,check:String(e.message).slice(0,200)},{status:500});}
}};
