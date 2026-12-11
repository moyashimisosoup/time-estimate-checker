// Evaluation only: account-local v1 mirror, never the live localStorage timer.
// Mirror and receipt are committed in the same outbox CAS transaction.
import {canonical,hash} from "./protocol.mjs";
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const copy=x=>JSON.parse(JSON.stringify(x));
const bytes=x=>new TextEncoder().encode(canonical(x)).length;
const int=x=>Number.isSafeInteger(x)&&x>0;
export async function prepareReflection({saved,key,adapter,source}){
 require(typeof key==="string"&&key.startsWith("archive_")&&saved?.snapshot?.protocol===2&&int(saved.version),"archive account required");
 require(typeof adapter?.merge==="function"&&typeof adapter?.validate==="function","archive adapter required");
 const state=copy(saved.snapshot);
 require(state.reflection?source===undefined:source!==undefined,"initialize once; use stored mirror");
 const local=state.reflection?state.reflection.archive:copy(source);
 require(bytes(local)<=10000000,"archive too large");
 if(state.reflection)require(await hash(local)===state.reflection.receipt.outputHash,"mirror integrity");
 const pending=new Set(state.pending.map(o=>o.recordId)),conflicts=new Set(state.conflicts.map(o=>o.recordId));
 const seen=new Set(),units=[],blocked=[];
 for(const entry of state.acknowledged){
  require(entry?.recordId===entry?.record?.id&&int(entry.revision)&&int(entry.cursor)&&!seen.has(entry.recordId),"invalid received entry");
  seen.add(entry.recordId);adapter.validate(entry.record);
  require(await hash(entry.record)===entry.hash,"received hash mismatch");
  if(conflicts.has(entry.recordId)){blocked.push({recordId:entry.recordId,reason:"existing_conflict"});continue;}
  if(pending.has(entry.recordId)){blocked.push({recordId:entry.recordId,reason:"pending_edit"});continue;}
  units.push(entry.record);
 }
 const plan=adapter.merge(local,units);
 blocked.push(...plan.conflicts);
 require(bytes(plan.next)<=10000000,"mirror capacity");
 const sourceHash=await hash(local),outputHash=await hash(plan.next);
 const receipt={schema:1,sourceHash,outputHash,added:plan.add.length,predictionsAdded:plan.trialAdd.length,blocked,unchanged:plan.unchanged.length};
 const confirmation=await hash({key,version:saved.version,receipt});
 return {confirmation,receipt,archive:plan.next,summary:{confirmation,added:receipt.added,predictionsAdded:receipt.predictionsAdded,blocked:copy(blocked),unchanged:receipt.unchanged}};
}
export async function commitReflection({saved,key,adapter,source,prepared,confirmation,outbox}){
 require(typeof confirmation==="string"&&prepared?.confirmation===confirmation,"reflection confirmation required");
 const p=await prepareReflection({saved,key,adapter,source});
 require(p.confirmation===confirmation,"reflection changed; preview again");
 const next=copy(saved.snapshot);
 next.reflection={schema:1,archive:p.archive,receipt:p.receipt};
 require(await outbox.compareAndSet(key,saved.version,next),"snapshot changed; preview again");
 return {status:"reflected",...copy(p.summary)};
}
export async function readReflection(saved){
 const r=saved?.snapshot?.reflection;
 if(!r)return null;
 require(r.schema===1&&await hash(r.archive)===r.receipt.outputHash,"mirror integrity");
 return copy(r);
}
