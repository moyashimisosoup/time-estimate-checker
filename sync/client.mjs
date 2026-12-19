// Explicit single synchronization pass; not connected to the production timer.
// Keep credentials in memory, and require HTTPS except in loopback evaluation.
import {hash,receive,applyPage} from "./protocol.mjs";
const ok=(v,msg)=>{if(!v)throw new Error(msg);};
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
export function transport({baseUrl,token,fetcher=globalThis.fetch,allowLoopback=false,wireVersion=2}){
  ok([2,3].includes(wireVersion),"invalid wire version");
  const url=new URL(baseUrl);
  ok(!url.username&&!url.password&&!url.search&&!url.hash&&(url.pathname==="/"||wireVersion===3&&url.protocol==="https:"&&/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)&&!url.port&&url.pathname==="/functions/v1/tec-staging-sync/")&&(url.protocol==="https:"||allowLoopback&&url.protocol==="http:"&&["127.0.0.1","localhost"].includes(url.hostname)),"unsafe sync URL");
  ok(typeof token==="function","token supplier required");
  // A transport instance pins one credential. Recreate it after identity changes.
  let credentialPromise;
  async function send(route,data){
    credentialPromise??=Promise.resolve().then(token);
    const credential=await credentialPromise;ok(typeof credential==="string"&&credential.length>0&&credential.length<=8192,"missing credential");
    const r=await fetcher(new URL(`v${wireVersion}/`+route,url),{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+credential},body:JSON.stringify(data),credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
    ok(r.ok,"sync request failed: "+r.status);const reader=r.body?.getReader();ok(reader,"missing response");const decoder=new TextDecoder("utf-8",{fatal:true});let n=0,raw="";try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>10000000){await reader.cancel();throw Error("oversized response");}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();return JSON.parse(raw);}finally{reader.releaseLock();}
  }
  return {push:op=>{ok(op?.protocol===2,"invalid internal operation");return send("push",wireVersion===2?op:{...op,protocol:3});},pull:(cursor,limit)=>send("pull",{cursor,limit})};
}
async function entry(e,validate){
  ok(exact(e,["recordId","revision","hash","record","cursor"])&&integer(e.revision)&&e.revision>0&&integer(e.cursor)&&e.cursor>0&&e.record?.id===e.recordId&&e.record?.status==="completed","invalid remote entry");
  validate(e.record);ok(await hash(e.record)===e.hash,"remote hash mismatch");
}
export async function syncOnce({outbox,key,api,validate,maxPush=20,pageSize=20}){
  ok(Number.isInteger(maxPush)&&maxPush>=0&&maxPush<=100&&Number.isInteger(pageSize)&&pageSize>=1&&pageSize<=100,"invalid batch");
  let saved=await outbox.read(key);ok(saved?.snapshot?.protocol===2,"missing snapshot");
  let pushed=0;
  async function commit(next){ok(await outbox.compareAndSet(key,saved.version,next),"snapshot changed; retry from saved state");saved={version:saved.version+1,snapshot:next};}
  for(const op of saved.snapshot.pending.slice(0,maxPush)){
    const response=await api.push(op);
    ok(exact(response,["status","entry"])&&["applied","identical","conflict"].includes(response.status),"invalid response");
    if(response.entry!==null)await entry(response.entry,validate);
    else ok(response.status==="conflict","missing remote entry");
    await commit(receive(saved.snapshot,op.opId,response));pushed++;
  }
  const page=await api.pull(saved.snapshot.cursor,pageSize);
  ok(exact(page,["changes","cursor","hasMore"])&&Array.isArray(page.changes)&&page.changes.length<=pageSize&&integer(page.cursor)&&typeof page.hasMore==="boolean"&&(!page.hasMore||page.changes.length>0),"invalid page");
  for(const e of page.changes)await entry(e,validate);
  if(page.changes.length)await commit(applyPage(saved.snapshot,page));else ok(page.cursor===saved.snapshot.cursor,"cursor gap");
  return {pushed,pulled:page.changes.length,hasMore:page.hasMore,pending:saved.snapshot.pending.length,conflicts:saved.snapshot.conflicts.length};
}
