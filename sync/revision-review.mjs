// Explicit local correction review; no direct write to the timer or server.
import {canonical,hash,stage} from "./protocol.mjs";
const ok=(x,m)=>{if(!x)throw Error(m);};
const copy=x=>JSON.parse(JSON.stringify(x)),same=(a,b)=>canonical(a)===canonical(b);
const mutable=new Set(["title","endAt","wall","active","paused","analysisExcluded","events","corrections"]);
const fixed=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!mutable.has(k)));
const before=r=>({title:r.title,endAt:r.endAt,wall:r.wall,active:r.active,paused:r.paused,analysisExcluded:!!r.analysisExcluded,events:r.events});
const events=r=>r.events.filter(e=>e.type!=="complete");
// True when local is remote plus further corrections, so nothing in remote would be lost.
export function descendant(remote,local){
 if(!same(fixed(remote),fixed(local))||!same(events(remote),events(local)))return false;
 if(same(remote,local))return true;
 const a=remote.corrections??[],b=local.corrections??[];
 return b.length>a.length&&a.every((v,i)=>same(v,b[i]))&&same(b[a.length].before,before(remote));
}
function brief(u){const r=u.record;return {title:r.title,startAt:r.startAt,wall:r.wall,excluded:!!r.analysisExcluded,corrections:r.corrections?.length??0,prediction:u.trial?{p50Ms:u.trial.p50Ms,p80Ms:u.trial.p80Ms}:null};}
export async function prepareRevisionReview({source,saved,key,adapter}){
 ok(typeof key==="string"&&key.startsWith("archive_")&&saved?.snapshot?.protocol===2&&Number.isSafeInteger(saved.version)&&saved.version>0,"archive account required");
 const local=copy(source),snapshot=copy(saved.snapshot);
 ok(new TextEncoder().encode(canonical(local)).length<=10000000,"source too large");
 const sourceHash=await hash(local),preview=adapter.preview(local),remote=new Map();
 for(const e of snapshot.acknowledged){ok(e?.recordId===e?.record?.id&&!remote.has(e.recordId)&&Number.isSafeInteger(e.revision)&&e.revision>0,"invalid acknowledged record");adapter.validate(e.record);ok(await hash(e.record)===e.hash,"remote hash mismatch");remote.set(e.recordId,e);}
 const pending=new Set(snapshot.pending.map(x=>x.recordId)),conflicts=new Set(snapshot.conflicts.map(x=>x.recordId));
 const candidates=[],blocked=[];let remaining=0;
 for(const u of preview.units){
  adapter.validate(u);
  const r=remote.get(u.id);if(!r||same(r.record,u))continue;
  let reason=null;
  if(pending.has(u.id)||conflicts.has(u.id))reason="pending_or_conflict";
  else if(r.record.trial&&!same(r.record.trial,u.trial))reason="fixed_prediction";
  else if(!descendant(r.record.record,u.record))reason="divergent_history";
  else if(new TextEncoder().encode(canonical(u)).length>850000)reason="operation_too_large";
  if(reason){blocked.push({recordId:u.id,reason});continue;}
  if(candidates.length>=50){remaining++;continue;}
  candidates.push({recordId:u.id,baseRevision:r.revision,remoteHash:r.hash,localHash:await hash(u),unit:u,local:brief(u),remote:brief(r.record)});
 }
 const plan={key,version:saved.version,sourceHash,candidates,blocked,remaining,deferred:preview.deferred};
 return {plan,summary:{confirmation:await hash(plan),candidates:candidates.map(({recordId,local,remote})=>({recordId,local,remote})),blocked:copy(blocked),remaining,deferred:copy(preview.deferred)}};
}
export async function commitRevisionReview({source,saved,key,adapter,prepared,confirmation,selected,outbox}){
 ok(typeof confirmation==="string"&&prepared?.summary?.confirmation===confirmation,"revision preview required");
 const fresh=await prepareRevisionReview({source,saved,key,adapter});
 ok(fresh.summary.confirmation===confirmation,"source or queue changed; preview again");
 ok(Array.isArray(selected)&&selected.length>0&&selected.length<=50&&new Set(selected).size===selected.length,"select reviewed corrections");
 const byId=new Map(fresh.plan.candidates.map(c=>[c.recordId,c]));
 let next=copy(saved.snapshot);
 ok(next.pending.length+selected.length<=10000,"queue capacity");
 for(const id of selected){
  const c=byId.get(id);ok(c,"unreviewed correction");
  const opId="revision_"+await hash([key,next.deviceId,saved.version,c.recordId,c.remoteHash,c.localHash]);
  next=await stage(next,c.unit,opId,adapter.validate);
  ok(next.pending.at(-1).baseRevision===c.baseRevision,"base revision changed");
 }
 ok(await outbox.compareAndSet(key,saved.version,next),"snapshot changed; preview again");
 return {status:"staged",queued:selected.length};
}
