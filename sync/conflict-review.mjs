// Account-local conflict review. Never replaces a live record or deletes a version.
import {canonical,hash,stage,makeOperation} from "./protocol.mjs";
import {descendant} from "./revision-review.mjs";
const ok=(x,m)=>{if(!x)throw Error(m);},copy=x=>JSON.parse(JSON.stringify(x)),same=(a,b)=>canonical(a)===canonical(b);
const bytes=x=>new TextEncoder().encode(canonical(x)).length;
const editable=new Set(["title","endAt","wall","active","paused","analysisExcluded","events","corrections"]);
const fixed=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!editable.has(k)));
const events=r=>r.events.filter(e=>e.type!=="complete");
const compatible=(local,remote)=>same(fixed(local.record),fixed(remote.record))&&same(events(local.record),events(remote.record))&&(!remote.trial||same(remote.trial,local.trial));
const brief=u=>u?{title:u.record.title,startAt:u.record.startAt,estimate:u.record.initialEstimateMs,wall:u.record.wall,active:u.record.active,paused:u.record.paused,excluded:!!u.record.analysisExcluded,corrections:u.record.corrections?.length??0,prediction:u.trial}:null;
async function checkEntry(e,adapter){
 ok(e?.recordId===e?.record?.id&&Number.isSafeInteger(e.revision)&&e.revision>0&&Number.isSafeInteger(e.cursor)&&e.cursor>0,"invalid acknowledged version");
 adapter.validate(e.record);ok(await hash(e.record)===e.hash,"version hash mismatch");
}
export async function prepareConflictReview({source,saved,key,adapter}){
 ok(typeof key==="string"&&key.startsWith("archive_")&&saved?.snapshot?.protocol===2&&Number.isSafeInteger(saved.version)&&saved.version>0,"archive account required");
 const s=copy(source),state=copy(saved.snapshot);ok(bytes(s)<=10000000,"source too large");
 const units=new Map(adapter.preview(s).units.map(u=>[u.id,u])),ack=new Map(),rejected=new Map(),pending=new Set(state.pending.map(p=>p.recordId));
 for(const e of state.acknowledged){await checkEntry(e,adapter);ok(!ack.has(e.recordId),"duplicate acknowledged version");ack.set(e.recordId,e);}
 for(const c of state.conflicts){
  ok(c?.recordId===c?.local?.recordId&&!rejected.has(c.recordId),"invalid conflict");
  const op=await makeOperation(c.local,adapter.validate);
  ok(same(op,c.local),"rejected operation integrity");
  if(c.remote){await checkEntry(c.remote,adapter);ok(c.remote.recordId===c.recordId,"conflict id mismatch");}
  rejected.set(c.recordId,c);
 }
 const journal=state.conflictJournal??[];ok(Array.isArray(journal)&&journal.length<=200&&bytes(journal)<=10000000,"recovery journal capacity");
 for(const j of journal)ok(j.schema===1&&await hash(j.payload)===j.digest,"recovery journal integrity");
 const seen=new Set(),candidates=[];let remaining=0;
 for(const id of new Set([...rejected.keys(),...units.keys()])){
  const c=rejected.get(id)??null,live=units.get(id)??null,remote=ack.get(id)??null;
  if(!c&&(!live||!remote||same(live,remote.record)))continue;
  if(pending.has(id))continue;
  // Direct divergent records are also reviewable, but normal descendants may instead use revision review.
  const local=live??c?.local.record??null;
  if(!local)continue;
  const localHash=await hash(local),remoteHash=remote?.hash??null;
  if(!c&&journal.some(j=>j.payload.choice==="server"&&j.payload.recordId===id&&j.payload.localHash===localHash&&j.payload.remoteHash===remoteHash))continue;
  if(candidates.length>=50){remaining++;continue;}
  ok(!seen.has(id),"duplicate review");seen.add(id);
  const changed=!!c&&(!live||!same(live,c.local.record));
  // Missing/changed live records cannot be uploaded from stale rejected payloads.
  // One corrected further since the refusal still contains that refused version; the live copy is what gets staged.
  const grown=changed&&!!live&&same(live.trial,c.local.record.trial)&&descendant(c.local.record.record,live.record);
  const canLocal=!!live&&!!remote&&(!changed||grown)&&compatible(live,remote.record)&&bytes(live)<=850000&&!same(live,remote.record);
  // If the source has an unlinked prediction or an active record, do not pretend the live
  // version matches the rejected operation. Server choice still preserves the full rejected copy.
  candidates.push({recordId:id,local,live,remote,rejected:c,localHash,remoteHash,canLocal,canServer:!!remote,changed});
 }
 const plan={key,version:saved.version,sourceHash:await hash(s),candidates,remaining};
 return {plan,summary:{confirmation:await hash(plan),remaining,candidates:candidates.map(c=>({recordId:c.recordId,local:brief(c.local),remote:brief(c.remote?.record),rejected:brief(c.rejected?.local.record),changed:c.changed,canLocal:c.canLocal,canServer:c.canServer}))}};
}
export async function commitConflictReview({source,saved,key,adapter,prepared,confirmation,recordId,choice,outbox}){
 ok(typeof confirmation==="string"&&prepared?.summary?.confirmation===confirmation,"conflict preview required");
 const fresh=await prepareConflictReview({source,saved,key,adapter});
 ok(fresh.summary.confirmation===confirmation,"source or queue changed; preview again");
 const c=fresh.plan.candidates.find(x=>x.recordId===recordId);
 ok(c&&((choice==="local"&&c.canLocal)||(choice==="server"&&c.canServer)),"unavailable conflict choice");
 let next=copy(saved.snapshot);
 const payload={recordId,choice,localHash:c.localHash,remoteHash:c.remoteHash,local:c.local,live:c.live,remote:c.remote,rejected:c.rejected};
 const item={schema:1,payload,digest:await hash(payload)};
 next.conflictJournal=[...(next.conflictJournal??[]),item];
 ok(next.conflictJournal.length<=200&&bytes(next.conflictJournal)<=10000000,"recovery journal full; no records changed");
 next.conflicts=next.conflicts.filter(x=>x.recordId!==recordId);
 if(choice==="local"){
  const opId="resolve_"+await hash([key,next.deviceId,saved.version,item.digest]);
  ok(next.pending.length<10000,"queue capacity");
  next=await stage(next,c.live,opId,adapter.validate);
  ok(next.pending.at(-1).baseRevision===c.remote.revision,"server version changed");
 }
 ok(await outbox.compareAndSet(key,saved.version,next),"snapshot changed; preview again");
 return {status:choice==="local"?"staged":"server_kept",queued:choice==="local"?1:0,digest:item.digest};
}
export async function readConflictRecovery(saved){
 const journal=copy(saved?.snapshot?.conflictJournal??[]);
 ok(Array.isArray(journal)&&journal.length<=200&&bytes(journal)<=10000000,"invalid recovery journal");
 for(const j of journal)ok(j.schema===1&&await hash(j.payload)===j.digest,"recovery journal integrity");
 return {schema_version:1,kind:"tec-conflict-recovery",entries:journal};
}

// A second, independent confirmation is required before replacing any live record.
// Only a previously preserved server-retention decision can supply a candidate.
export async function prepareServerAdoption({source,saved,key,adapter}){
 ok(typeof key==="string"&&key.startsWith("archive_")&&saved?.snapshot?.protocol===2&&Number.isSafeInteger(saved.version)&&saved.version>0,"archive account required");
 const s=copy(source),state=copy(saved.snapshot);ok(bytes(s)<=10000000,"source too large");
 const units=new Map(adapter.preview(s).units.map(u=>[u.id,u]));
 const journal=(await readConflictRecovery(saved)).entries,ack=new Map();
 for(const e of state.acknowledged){await checkEntry(e,adapter);ok(!ack.has(e.recordId),"duplicate acknowledged version");ack.set(e.recordId,e);}
 const blocked=new Set([...state.pending,...state.conflicts].map(x=>x.recordId)),seen=new Set(),candidates=[];
 for(const j of journal.slice().reverse()){
  const p=j.payload,id=p.recordId,local=units.get(id),remote=ack.get(id);
  if(seen.has(id)||p.choice!=="server"||blocked.has(id)||!local||!remote||!p.live||same(local,remote.record))continue;
  if(!same(local,p.live)||!same(remote,p.remote)||!compatible(remote.record,local))continue;
  adapter.validate(local);adapter.validate(remote.record);
  if(await hash(local)!==p.localHash||remote.hash!==p.remoteHash)continue;
  seen.add(id);candidates.push({recordId:id,digest:j.digest,before:local,after:remote.record});
  if(candidates.length>=50)break;
 }
 const plan={key,version:saved.version,sourceHash:await hash(s),candidates};
 return {plan,summary:{confirmation:await hash(plan),candidates:candidates.map(c=>({recordId:c.recordId,local:brief(c.before),remote:brief(c.after)}))}};
}
export async function confirmServerAdoption({source,saved,key,adapter,prepared,confirmation,recordId}){
 ok(prepared?.summary?.confirmation===confirmation&&typeof confirmation==="string","adoption preview required");
 const fresh=await prepareServerAdoption({source,saved,key,adapter});
 ok(fresh.summary.confirmation===confirmation,"source or queue changed; preview again");
 const item=fresh.plan.candidates.find(c=>c.recordId===recordId);ok(item,"unreviewed adoption");
 return copy(item);
}
