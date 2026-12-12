// Isolated synthetic evaluation, never access the live timer key.
// Reuse the actual app's retrospective/importPlan and existing canonical hash.
import {preparePreview,checkedInstant} from "./ai-bridge.mjs";
import {hash} from "../sync/protocol.mjs";
const clone=x=>JSON.parse(JSON.stringify(x));
const check=(ok,code)=>{if(!ok)throw Error(code)};
const key="tec-ai-bridge.synthetic.v1";
const lockName=key+".writer";
const validId=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,200}$/.test(x);
export function syntheticStore({storage,locks,initial}){
 check(typeof locks?.request==="function","lock_required");
 const seed={revision:0,state:clone(initial),receipts:[]};
 const read=()=>{const raw=storage.getItem(key);const value=raw===null?clone(seed):JSON.parse(raw);
  check(Number.isSafeInteger(value.revision)&&value.revision>=0&&value.state?.schema_version===1&&Array.isArray(value.state.records)&&Object.hasOwn(value.state,"active")&&Array.isArray(value.receipts),"bad_store");return {raw,value};};
 return {read:()=>clone(read().value),async transaction(action){
  return locks.request(lockName,{mode:"exclusive"},async lock=>{
   check(lock,"lock_required");const {raw,value}=read();
   const result=await action(clone(value));if(!result.next)return clone(result.result);
   check(result.next.revision===value.revision+1,"revision");
   check(storage.getItem(key)===raw,"conflict");
   if(result.authorize&&!result.authorize())return {status:"cancelled"};
   const next=JSON.stringify(result.next);storage.setItem(key,next);
   check(storage.getItem(key)===next,"readback_failed");
   return clone(result.result);
  });
 }};
}
export function localDraftController({core,store,now=()=>Date.now(),newId=()=>crypto.randomUUID()}){
 let current=null,generation=0;
 function cancel(){generation++;current=null;}
 async function prepare(raw){
  cancel();const g=generation,t=now(),p=preparePreview(raw,core,t);
  if(p.status!=="ready_for_review")return p;
  const snap=store.read(),fp=await hash(p.preview),revision=await hash(snap);
  check(g===generation,"cancelled");const op=newId(),id=newId();
  check(validId(op)&&validId(id)&&op!==id,"id");
  const handle=Object.freeze({});current={handle,op,id,fp,revision,raw,expires:t+300000,preview:clone(p.preview)};
  return {...p,handle};
 }
 // This method is for a local trusted UI click only, never an external AI tool.
 // Object identity binds confirmation to this controller's current preview.
 async function confirm(handle){
  const p=current;
  if(!p||p.handle!==handle)return {status:"denied"};
  try{return await store.transaction(async snapshot=>{
   if(current!==p)return {result:{status:"cancelled"}};
   const prior=snapshot.receipts.find(r=>r.operation_id===p.op);
   if(prior){check(prior.fingerprint===p.fp&&prior.record_id===p.id&&snapshot.state.records.some(r=>r.id===p.id),"receipt_mismatch");return {result:prior.receipt};}
   if(now()>=p.expires)return {result:{status:"expired"}};
   if(await hash(snapshot)!==p.revision)return {result:{status:"conflict"}};
   if(current!==p)return {result:{status:"cancelled"}};
   const t=now();if(t>=p.expires)return {result:{status:"expired"}};
   const verified=preparePreview(p.raw,core,t);
   check(verified.status==="ready_for_review"&&await hash(verified.preview)===p.fp,"draft_changed");
   if(current!==p)return {result:{status:"cancelled"}};
   if(now()>=p.expires)return {result:{status:"expired"}};
   const v=p.preview,start=checkedInstant(v.start,v.zone),end=checkedInstant(v.end,v.zone);
   const record=core.retrospective(p.id,v.title??"",start.instant,end.instant,v.zone,start.offset,t);
   const plan=core.importPlan({schema_version:1,active:null,records:[record]},snapshot.state.records);
   check(plan.add.length===1&&plan.conflict===0&&plan.duplicate===0&&snapshot.state.active?.id!==p.id,"record_collision");
   check(snapshot.state.records.length<10000&&snapshot.receipts.length<10000&&snapshot.revision<Number.MAX_SAFE_INTEGER,"capacity");
   const receipt={status:"committed",receipt_id:p.op,operation:"create_record",revision:snapshot.revision+1,saved_at:t};
   return {authorize:()=>current===p&&now()<p.expires,next:{revision:receipt.revision,state:{...snapshot.state,records:[record,...snapshot.state.records]},receipts:[...snapshot.receipts,{operation_id:p.op,record_id:p.id,fingerprint:p.fp,receipt}]},result:receipt};
  });}catch{return {status:"failed"};}
 }
 return {prepare,confirm,cancel};
}
