// Reference protocol only: no network, authentication or production storage.
const copy=x=>JSON.parse(JSON.stringify(x));
const require=(ok,msg)=>{if(!ok)throw new Error(msg);};
const token=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
export function canonical(x){
  if(x===null||typeof x==="string"||typeof x==="boolean")return JSON.stringify(x);
  if(typeof x==="number"){require(Number.isFinite(x),"nonfinite");return JSON.stringify(x);}
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  require(x&&typeof x==="object","not JSON");
  return "{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+canonical(x[k])).join(",")+"}";
}
export async function hash(record){
  return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(record)))),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function makeOperation({deviceId,opId,baseRevision,record},validate){
  require(token(deviceId)&&token(opId)&&integer(baseRevision),"invalid operation");
  require(record&&token(record.id)&&record.status==="completed","completed record required");
  validate(record);
  const value=copy(record);
  return {protocol:2,deviceId,opId,baseRevision,recordId:value.id,hash:await hash(value),record:value};
}
export async function migrationPreview(v1,deviceId,newId,validate){
  require(v1?.schema_version===1&&Array.isArray(v1.records)&&token(deviceId),"invalid v1");
  const ids=new Set(),ops=new Set(),pending=[];
  for(const record of v1.records){
    require(!ids.has(record.id),"duplicate record");ids.add(record.id);
    const op=await makeOperation({deviceId,opId:newId(),baseRevision:0,record},validate);
    require(!ops.has(op.opId),"duplicate operation");ops.add(op.opId);pending.push(op);
  }
  return {protocol:2,deviceId,cursor:0,pending,acknowledged:[],conflicts:[]};
}
// Scope must be supplied by an authenticated server adapter, NOT trusted from a client.
// This is an in-memory reference model. Real CAS, receipt and change-log writes must
// be atomic in a durable database transaction.
export class ReferenceStore{
  #scopes=new Map();#serial=Promise.resolve();#validate;#allowUpdate;
  constructor(validate,{allowUpdate=()=>true}={}){require(typeof validate==="function"&&typeof allowUpdate==="function","validator required");this.#validate=validate;this.#allowUpdate=allowUpdate;}
  #scope(scope){require(token(scope),"invalid scope");if(!this.#scopes.has(scope))this.#scopes.set(scope,{records:new Map(),receipts:new Map(),changes:[]});return this.#scopes.get(scope);}
  push(scope,input){
    const captured=copy(input);
    const job=this.#serial.then(()=>this.#apply(scope,captured));this.#serial=job.catch(()=>{});return job;
  }
  async #apply(scope,input){
    const s=this.#scope(scope),op=await makeOperation(input,this.#validate);
    require(input.protocol===2&&input.recordId===op.recordId&&input.hash===op.hash,"integrity");
    const key=op.deviceId+":"+op.opId,fp=canonical(op),prior=s.receipts.get(key);
    if(prior){require(prior.fp===fp,"operation ID reuse");return copy(prior.response);}
    const current=s.records.get(op.recordId);let response;
    if(current?.hash===op.hash)response={status:"identical",entry:copy(current)};
    else if((current?.revision??0)!==op.baseRevision||(current&&!this.#allowUpdate(copy(current.record),copy(op.record))))response={status:"conflict",entry:current?copy(current):null};
    else{
      const entry={recordId:op.recordId,revision:(current?.revision??0)+1,hash:op.hash,record:op.record,cursor:s.changes.length+1};
      s.records.set(op.recordId,entry);s.changes.push(entry);response={status:"applied",entry:copy(entry)};
    }
    s.receipts.set(key,{fp,response:copy(response)});return response;
  }
  pull(scope,cursor=0,limit=100){
    const s=this.#scope(scope);require(integer(cursor)&&cursor<=s.changes.length&&Number.isInteger(limit)&&limit>=1&&limit<=500,"invalid cursor");
    const changes=s.changes.slice(cursor,cursor+limit),next=cursor+changes.length;
    return {changes:copy(changes),cursor:next,hasMore:next<s.changes.length};
  }
}
// Pure local snapshot transitions. Persistence/transaction and authenticated response
// validation are future adapter responsibilities. Never overwrite a pending edit.
export function applyPage(snapshot,page){
  require(Array.isArray(page.changes)&&page.cursor===snapshot.cursor+page.changes.length,"invalid page");
  const next=copy(snapshot);
  page.changes.forEach((e,i)=>{require(e.cursor===snapshot.cursor+i+1,"cursor gap");ack(next,e);});
  next.cursor=page.cursor;return next;
}
function ack(state,entry){
  if(!entry)return;
  const old=state.acknowledged.find(x=>x.recordId===entry.recordId);
  if(old&&old.revision>=entry.revision)return;
  state.acknowledged=state.acknowledged.filter(x=>x.recordId!==entry.recordId);state.acknowledged.push(copy(entry));
}
export async function stage(snapshot,record,opId,validate){
  require(!snapshot.pending.some(p=>p.recordId===record.id||p.opId===opId)&&!snapshot.conflicts.some(c=>c.recordId===record.id),"pending edit");
  const next=copy(snapshot),base=next.acknowledged.find(e=>e.recordId===record.id);
  next.pending.push(await makeOperation({deviceId:next.deviceId,opId,baseRevision:base?.revision??0,record},validate));return next;
}
export function receive(snapshot,opId,response){
  const next=copy(snapshot),op=next.pending.find(p=>p.opId===opId);
  if(!op)return next;
  require(["applied","identical","conflict"].includes(response.status),"invalid response");
  const e=response.entry;
  require((response.status==="conflict"&&!e)||(e?.recordId===op.recordId&&integer(e.revision)&&e.revision>0),"wrong record");
  if(response.status!=="conflict")require(e.hash===op.hash,"wrong acknowledgment");
  ack(next,e);
  if(response.status==="conflict")next.conflicts.push({recordId:op.recordId,local:op,remote:e?copy(e):null});
  next.pending=next.pending.filter(p=>p.opId!==opId);return next;
}
export async function resolve(snapshot,recordId,choice,newOpId,validate){
  const next=copy(snapshot),c=next.conflicts.find(x=>x.recordId===recordId);
  require(c&&["local","remote"].includes(choice),"invalid resolution");
  next.conflicts=next.conflicts.filter(x=>x.recordId!==recordId);
  if(choice==="remote")return next;
  require(newOpId!==c.local.opId,"new operation ID required");
  return stage(next,c.local.record,newOpId,validate);
}
