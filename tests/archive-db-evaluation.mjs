
/* Disposable CI DB only. The psql bridge is a test fixture, not a production driver.
   Values are quoted by psql's :'variable' expansion in stdin, never interpolated into SQL. */
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {randomUUID,generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import {identityVerifier} from "../sync/identity.mjs";
import {archiveFetch} from "../sync/archive-wire.mjs";
import {archiveAdapter} from "../sync/archive.mjs";
import {syncFetch} from "../sync/fetch.mjs";
import {postgresStore} from "../sync/gateway.mjs";
import {transport} from "../sync/client.mjs";
import {makeOperation} from "../sync/protocol.mjs";
import {pilotGateway} from "../sync/pilot-gateway.mjs";
if(process.env.TEC_DISPOSABLE_DB!=="1"||process.env.PGDATABASE!=="tec_test")throw Error("disposable DB gate");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const c=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const adapter=archiveAdapter(c),validate=adapter.validate;
const trial=JSON.parse(JSON.stringify(c.makeTrial("http-record",60000,1000,{p50:60000,p80:90000,n:5,scope:"all"})));
const rec=title=>JSON.parse(JSON.stringify(c.transition(c.start("http-record",title,60000,1000,"Asia/Tokyo",-540),"complete",61000)));
const A=randomUUID(),B=randomUUID(),issuer="https://evaluation.invalid",audience="tec-db-test",now=Math.floor(Date.now()/1000);
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"}),jwks={keys:[{...pair.publicKey.export({format:"jwk"}),kid:"test",alg:"ES256"}]};
const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const token=sub=>{const d=b64({alg:"ES256",kid:"test"})+"."+b64({iss:issuer,aud:audience,sub,iat:now,exp:now+600});return d+"."+sign("sha256",Buffer.from(d),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");};
function query(sql,params){
 const push=sql==="select tec_archive.push($1::uuid,$2::jsonb) as result",pull=sql==="select tec_archive.pull($1::uuid,$2::bigint,$3::integer) as result";
 if(!push&&!pull)throw Error("unexpected query");
 const args=["-X","-qAt","-v","ON_ERROR_STOP=1","-v","owner="+params[0],...(push?["-v","operation="+params[1]]:["-v","cursor="+params[1],"-v","limit="+params[2]])];
 return new Promise((resolve,reject)=>{
  const child=execFile("psql",args,{timeout:20000,maxBuffer:10000000},(err,stdout)=>{if(err){reject(Error("fixture database query failed"));return;}try{resolve({rows:[{result:JSON.parse(stdout)}]});}catch(e){reject(e);}});
  child.stdin.end("SET ROLE tec_archive_gateway;\n"+(push?"select tec_archive.push(:'owner'::uuid,:'operation'::jsonb);":"select tec_archive.pull(:'owner'::uuid,:'cursor'::bigint,:'limit'::integer);")+"\n");
 });
}
const handle=archiveFetch({core:c,verifyIdentity:identityVerifier({issuer,audience,jwks}),archiveStore:postgresStore(query,{archive:true})});
const api=sub=>transport({baseUrl:"https://evaluation.invalid/",token:async()=>token(sub),wireVersion:3,fetcher:(url,init)=>handle(new Request(url,init))});
const a=api(A),b=api(B),unit=(title,prediction=trial)=>({archiveVersion:1,id:"http-record",status:"completed",record:rec(title),trial:prediction});
const op=(deviceId,opId,baseRevision,record)=>makeOperation({deviceId,opId,baseRevision,record},validate);
const first=await op("A","start",0,unit("synthetic ' 日本語",null));
assert.equal((await a.push(first)).status,"applied");
const attach=await op("A","attach",1,unit("synthetic ' 日本語")),fixed=await a.push(attach);
assert.equal(fixed.status,"applied");assert.deepEqual(await a.push(attach),fixed);
assert.equal((await a.push(await op("A","remove",2,unit("synthetic ' 日本語",null)))).status,"conflict");
assert.equal((await a.push(await op("A","change",2,unit("synthetic ' 日本語",{...trial,p80Ms:100000})))).status,"conflict");
const edits=await Promise.all([a.push(await op("A","edit-a",2,unit("A"))),a.push(await op("B","edit-b",2,unit("B")))]);
assert.deepEqual(edits.map(x=>x.status).sort(),["applied","conflict"]);
const page=await a.pull(0,10);assert.equal(page.cursor,3);assert.equal(page.changes[2].record.trial.p80Ms,90000);
assert.equal((await b.pull(0,10)).changes.length,0);
const psql=promisify(execFile);
const {stdout}=await psql("psql",["-X","-qAt","-v","ON_ERROR_STOP=1","-c","select has_schema_privilege('tec_sync_gateway','tec_archive','USAGE'),has_schema_privilege('tec_archive_gateway','tec_sync','USAGE');"]);
assert.equal(stdout.trim(),"f|f");
console.log("Archive v3 Fetch → JWT → separate PostgreSQL: fixed prediction, CAS, replay, cursor, scope, role separation passed");

// Exercise the exact pilot composition against the isolated role-restricted database.
const pilotProject="https://synthetic.supabase.co",pilotIssuer=pilotProject+"/auth/v1",pilotOrigin="https://pilot.evaluation.invalid";
const pilotToken=sub=>{const d=b64({alg:"ES256",kid:"test"})+"."+b64({iss:pilotIssuer,aud:"authenticated",sub,iat:now,exp:now+600});return d+"."+sign("sha256",Buffer.from(d),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");};
const pilot=pilotGateway({projectUrl:pilotProject,origin:pilotOrigin,allowedSubjects:[A],query,core:c,providerFetch:async()=>new Response(JSON.stringify(jwks))});
const request=(sub,site=pilotOrigin)=>pilot(new Request("https://api.evaluation.invalid/v3/pull",{method:"POST",headers:{Origin:site,Authorization:"Bearer "+pilotToken(sub),"Content-Type":"application/json"},body:JSON.stringify({cursor:0,limit:100})}));
const pilotPage=await request(A);assert.equal(pilotPage.status,200);assert.equal((await pilotPage.json()).cursor,3);
assert.equal((await request(B)).status,401);assert.equal((await request(A,"https://wrong.invalid")).status,403);
console.log("Pilot allowlist/origin composition with real restricted PostgreSQL passed");
