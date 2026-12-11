import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {archiveAdapter} from "../sync/archive.mjs";
import {archiveFetch,archiveReferenceStore} from "../sync/archive-wire.mjs";
import {ReferenceStore,makeOperation} from "../sync/protocol.mjs";
import {syncFetch} from "../sync/fetch.mjs";
import {transport} from "../sync/client.mjs";
import {accountController,accountKey} from "../sync/account.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const a=archiveAdapter(core),copy=x=>JSON.parse(JSON.stringify(x));
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
const verify=async t=>t==="A"?{subject:A}:t==="B"?{subject:B}:null;
const rec=copy(core.transition(core.start("r","synthetic",60000,1000,"Asia/Tokyo",-540),"complete",61000));
const trial=copy(core.makeTrial("r",60000,1000,{p50:60000,p80:90000,n:5,scope:"all"}));
const unit={archiveVersion:1,id:"r",status:"completed",record:rec,trial};
const validate=r=>core.importPlan({schema_version:1,active:null,records:[r]},[]);
function fixture(){
 const v2=new ReferenceStore(validate),v3=archiveReferenceStore(core);
 const h2=syncFetch({verifyIdentity:verify,validateRecord:validate,store:v2});
 const h3=archiveFetch({core,verifyIdentity:verify,archiveStore:v3});
 const fetcher=(url,init)=>{const r=new Request(url,init);return new URL(r.url).pathname.startsWith("/v3/")?h3(r):h2(r);};
 const api=(version,token="A")=>transport({baseUrl:"https://evaluation.invalid/",token:async()=>token,fetcher,wireVersion:version});
 return {v2,v3,h2,h3,fetcher,api};
}
const op=(record,opId="one",baseRevision=0,validator=a.validate)=>makeOperation({deviceId:"D",opId,baseRevision,record},validator);
test("version routes and record stores are isolated; no implicit downgrade",async()=>{
 const f=fixture(),o=await op(unit),old=await op(rec,"one",0,validate);
 assert.equal((await f.api(2).push(old)).status,"applied");
 assert.equal((await f.api(3).pull(0,5)).changes.length,0);
 assert.equal((await f.api(3).push(o)).status,"applied");
 assert.equal((await f.api(3).pull(0,5)).changes[0].record.trial.p80Ms,90000);
 assert.deepEqual((await f.api(2).pull(0,5)).changes[0].record,rec);
 await assert.rejects(f.api(2).push(o),/400/);await assert.rejects(f.api(3).push(old),/400/);
 const raw=await f.h3(new Request("https://evaluation.invalid/v3/push",{method:"POST",headers:{Authorization:"Bearer A","Content-Type":"application/json"},body:JSON.stringify(o)}));
 assert.equal(raw.status,400);
 assert.equal((await f.api(3,"B").pull(0,5)).changes.length,0);
});
test("v3 preserves fixed prediction across retries and revisions",async()=>{
 const f=fixture(),api=f.api(3),o=await op({...unit,trial:null});
 assert.equal((await api.push(o)).status,"applied");
 const fixed=await op(unit,"attach",1),first=await api.push(fixed);
 assert.equal(first.status,"applied");assert.deepEqual(await api.push(fixed),first);
 const remove=await op({...unit,trial:null},"remove",2),change=await op({...unit,trial:{...trial,p80Ms:100000}},"change",2);
 assert.equal((await api.push(remove)).status,"conflict");assert.equal((await api.push(change)).status,"conflict");
 const edit=copy(unit);edit.record=copy(core.revise(rec,{title:"edited",endAt:rec.endAt,analysisExcluded:false},62000));
 assert.equal((await api.push(await op(edit,"edit",2))).status,"applied");
 assert.equal((await api.pull(0,10)).changes.length,3);
});
test("archive account queue is distinct from v2 and from another endpoint",async()=>{
 const f=fixture(),m=new Map(),outbox={read:async k=>structuredClone(m.get(k)??null),compareAndSet:async(k,v,s)=>{if((m.get(k)?.version??0)!==v)return false;m.set(k,structuredClone({version:v+1,snapshot:s}));return true;}};
 const config={issuer:"https://evaluation.invalid",audience:"test",verifyIdentity:verify,outbox,fetcher:f.fetcher,baseUrl:"https://evaluation.invalid/"};
 const old=await accountController({...config,validate}).signIn("A");await old.enqueue(rec,"one");
 const v3=await accountController({...config,validate:a.validate,wireVersion:3}).signIn("A");assert.equal((await v3.status()).pending,0);await v3.enqueue(unit,"one");await v3.sync();
 assert.equal((await old.status()).pending,1);assert.equal(f.v2.pull(A).changes.length,0);assert.equal(f.v3.pull(A).changes.length,1);
 const other=await accountController({...config,baseUrl:"https://other.invalid/",validate:a.validate,wireVersion:3}).signIn("A");assert.equal((await other.status()).acknowledged,0);assert.equal(m.size,3);
});
