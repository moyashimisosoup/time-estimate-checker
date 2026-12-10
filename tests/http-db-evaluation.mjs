
/* Disposable CI DB only. The psql bridge is a test fixture, not a production driver.
   Values are quoted by psql's :'variable' expansion in stdin, never interpolated into SQL. */
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {randomUUID,generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import {identityVerifier} from "../sync/identity.mjs";
import {syncServer} from "../sync/http.mjs";
import {postgresStore} from "../sync/gateway.mjs";
import {transport} from "../sync/client.mjs";
import {makeOperation} from "../sync/protocol.mjs";
if(process.env.TEC_DISPOSABLE_DB!=="1"||process.env.PGDATABASE!=="tec_test")throw Error("disposable DB gate");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const c=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const validate=r=>c.importPlan({schema_version:1,active:null,records:[r]},[]);
const rec=title=>JSON.parse(JSON.stringify(c.transition(c.start("http-record",title,60000,1000,"Asia/Tokyo",-540),"complete",61000)));
const A=randomUUID(),B=randomUUID(),issuer="https://evaluation.invalid",audience="tec-db-test",now=Math.floor(Date.now()/1000);
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"}),jwks={keys:[{...pair.publicKey.export({format:"jwk"}),kid:"test",alg:"ES256"}]};
const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const token=sub=>{const d=b64({alg:"ES256",kid:"test"})+"."+b64({iss:issuer,aud:audience,sub,iat:now,exp:now+600});return d+"."+sign("sha256",Buffer.from(d),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");};
function query(sql,params){
 const push=sql==="select tec_sync.push($1::uuid,$2::jsonb) as result",pull=sql==="select tec_sync.pull($1::uuid,$2::bigint,$3::integer) as result";
 if(!push&&!pull)throw Error("unexpected query");
 const args=["-X","-qAt","-v","ON_ERROR_STOP=1","-v","owner="+params[0],...(push?["-v","operation="+params[1]]:["-v","cursor="+params[1],"-v","limit="+params[2]])];
 return new Promise((resolve,reject)=>{
  const child=execFile("psql",args,{timeout:20000,maxBuffer:10000000},(err,stdout)=>{if(err){reject(Error("fixture database query failed"));return;}try{resolve({rows:[{result:JSON.parse(stdout)}]});}catch(e){reject(e);}});
  child.stdin.end("SET ROLE tec_sync_gateway;\n"+(push?"select tec_sync.push(:'owner'::uuid,:'operation'::jsonb);":"select tec_sync.pull(:'owner'::uuid,:'cursor'::bigint,:'limit'::integer);")+"\n");
 });
}
const server=syncServer({verifyIdentity:identityVerifier({issuer,audience,jwks}),validateRecord:validate,store:postgresStore(query)});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
try{
 const url="http://127.0.0.1:"+server.address().port+"/",api=sub=>transport({baseUrl:url,token:async()=>token(sub),allowLoopback:true});
 const a=api(A),b=api(B),op=async(deviceId,opId,baseRevision,title)=>makeOperation({deviceId,opId,baseRevision,record:rec(title)},validate);
 const initial=await op("A","start",0,"synthetic ' quoted 日本語");
 const first=await a.push(initial);assert.equal(first.status,"applied");assert.deepEqual(await a.push(initial),first);
 assert.equal((await b.pull(0,10)).changes.length,0);
 const edits=await Promise.all([a.push(await op("A","edit-a",1,"A")),a.push(await op("B","edit-b",1,"B"))]);
 assert.deepEqual(edits.map(x=>x.status).sort(),["applied","conflict"]);
 const page=await a.pull(0,1);assert.equal(page.cursor,1);assert.equal(page.hasMore,true);
 assert.equal((await a.pull(1,1)).cursor,2);assert.equal((await b.pull(0,1)).cursor,0);
 await assert.rejects(b.push({...initial,owner:A}),/400/);
 console.log("Authenticated HTTP → gateway → actual PostgreSQL: scope, retry, concurrent conflict, cursor passed");
}finally{await new Promise(resolve=>server.close(resolve));}
