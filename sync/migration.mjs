// Local-only evaluation: copy a consented archive into the account outbox.
// Source storage is never written. Queue and journal share a single CAS snapshot.
import {canonical,hash,makeOperation} from "./protocol.mjs";
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const copy=x=>JSON.parse(JSON.stringify(x));
const bytes=x=>new TextEncoder().encode(canonical(x)).length;
export async function migrationPlan({source,saved,key,adapter}){
 require(typeof key==="string"&&key.startsWith("archive_")&&saved?.snapshot?.protocol===2&&Number.isSafeInteger(saved.version),"archive account required");
 require(typeof adapter?.preview==="function"&&typeof adapter?.validate==="function","archive adapter required");
 const local=copy(source),snapshot=copy(saved.snapshot);
 require(bytes(local)<=10000000,"source too large");
 const sourceHash=await hash(local),p=adapter.preview(local);
 const prior=snapshot.migration;
 if(prior?.sourceHash===sourceHash)return {key,version:saved.version,sourceHash,alreadyStaged:true,queued:0,unchanged:0,deferred:prior.deferred,blocked:prior.blocked,operations:[]};
 const pending=new Map(snapshot.pending.map(o=>[o.recordId,o])),ack=new Map(snapshot.acknowledged.map(e=>[e.recordId,e])),conflicts=new Set(snapshot.conflicts.map(c=>c.recordId));
 const operations=[],blocked=[];let unchanged=0;
 for(const unit of p.units){
  adapter.validate(unit);
  const h=await hash(unit),id=unit.id;
  if(conflicts.has(id)){blocked.push({recordId:id,reason:"existing_conflict"});continue;}
  const waiting=pending.get(id),remote=ack.get(id);
  if(waiting){if(waiting.hash===h)unchanged++;else blocked.push({recordId:id,reason:"pending_edit"});continue;}
  if(remote){if(remote.hash===h)unchanged++;else blocked.push({recordId:id,reason:"remote_differs"});continue;}
  const opId="migration_"+await hash([key,snapshot.deviceId,sourceHash,id,h]);
  const op=await makeOperation({deviceId:snapshot.deviceId,opId,baseRevision:0,record:unit},adapter.validate);
  if(bytes({...op,protocol:3})>900000){blocked.push({recordId:id,reason:"operation_too_large"});continue;}
  operations.push(op);
 }
 require(snapshot.pending.length+operations.length<=10000,"queue capacity");
 return {key,version:saved.version,sourceHash,alreadyStaged:false,queued:operations.length,unchanged,deferred:p.deferred,blocked,operations};
}
export async function prepareMigration(args){
 const plan=await migrationPlan(args);
 return {plan,summary:{confirmation:await hash(plan),queued:plan.queued,unchanged:plan.unchanged,deferred:copy(plan.deferred),blocked:copy(plan.blocked),alreadyStaged:plan.alreadyStaged}};
}
export async function commitMigration({source,saved,key,adapter,prepared,confirmation,outbox}){
 require(prepared?.summary?.confirmation===confirmation&&typeof confirmation==="string","confirmation required");
 const nextPlan=await prepareMigration({source,saved,key,adapter});
 require(nextPlan.summary.confirmation===confirmation,"source or queue changed; preview again");
 if(nextPlan.plan.alreadyStaged)return {status:"already_staged",queued:0};
 const p=nextPlan.plan,next=copy(saved.snapshot);
 next.pending.push(...p.operations);
 next.migration={schema:1,sourceHash:p.sourceHash,operationIds:p.operations.map(o=>o.opId),deferred:p.deferred,blocked:p.blocked};
 require(await outbox.compareAndSet(key,saved.version,next),"snapshot changed; preview again");
 return {status:"staged",queued:p.queued};
}
