// Provider-neutral archive evaluation. Not accepted by the current /v2 API.
// A record and its optional fixed prediction are one atomic candidate unit.
import {canonical,makeOperation} from "./protocol.mjs";
const clone=x=>JSON.parse(JSON.stringify(x));
const require=(x,msg)=>{if(!x)throw Error(msg);};
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
const equal=(a,b)=>canonical(a)===canonical(b);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const linked=(r,t)=>r.id===t.recordId&&r.startAt===t.at&&r.initialEstimateMs===t.estimateMs;
export function archiveAdapter(core){
 require(typeof core?.importPlan==="function"&&typeof core?.normalizeTrial==="function","core required");
 function record(r){
  require(id(r?.id)&&r.status==="completed","completed record required");
  core.importPlan({schema_version:1,active:null,records:[r]},[]);
  return clone(r);
 }
 function trial(t){
  const clean=core.normalizeTrial(t);
  require(id(clean.recordId),"invalid prediction id");return clone(clean);
 }
 function validate(unit){
  require(exact(unit,["archiveVersion","id","status","record","trial"])&&unit.archiveVersion===1&&unit.status==="completed","invalid archive unit");
  const r=record(unit.record);
  require(unit.id===r.id,"wrong record ID");
  if(unit.trial!==null)require(linked(r,trial(unit.trial)),"prediction link mismatch");
 }
 function local(snapshot){
  require(snapshot?.schema_version===1&&Array.isArray(snapshot.records)&&snapshot.records.length<=10000&&Object.hasOwn(snapshot,"active"),"invalid timer archive");
  const records=new Map(),trials=new Map();
  for(const raw of snapshot.records){const r=record(raw);require(!records.has(r.id),"duplicate record");records.set(r.id,r);}
  const predictionTrials=Object.hasOwn(snapshot,"predictionTrials")?snapshot.predictionTrials:[];
  require(Array.isArray(predictionTrials)&&predictionTrials.length<=10000,"invalid predictions");
  for(const raw of predictionTrials){const t=trial(raw);require(!trials.has(t.recordId),"duplicate prediction");trials.set(t.recordId,t);}
  require(!snapshot.active||id(snapshot.active.id)&&!records.has(snapshot.active.id),"active record collision");
  return {records,trials};
 }
 function preview(snapshot){
  const {records,trials}=local(snapshot),units=[],deferred=[];
  for(const [k,r] of records){
   const t=trials.get(k);
   if(t&&!linked(r,t)){deferred.push({recordId:k,reason:"prediction_mismatch"});continue;}
   units.push({archiveVersion:1,id:k,status:"completed",record:r,trial:t??null});
  }
  for(const [k] of trials)if(!records.has(k))deferred.push({recordId:k,reason:snapshot.active?.id===k?"active":"orphan"});
  return {units,deferred};
 }
 async function operations(snapshot,deviceId,newId){
  const p=preview(snapshot),seen=new Set(),ops=[];
  for(const unit of p.units){
   const opId=newId();require(!seen.has(opId),"duplicate operation");seen.add(opId);
   ops.push(await makeOperation({deviceId,opId,baseRevision:0,record:unit},validate));
  }
  return {operations:ops,deferred:p.deferred};
 }
 // Read-only plan. Commit only after a separate live-state CAS is designed.
 // Conflicts retain both full values in the source and remote input, not in logs.
 function merge(snapshot,units){
  require(Array.isArray(units)&&units.length<=10000,"invalid archive page");
  const {records,trials}=local(snapshot),seen=new Set(),add=[],trialAdd=[],conflicts=[],unchanged=[];
  for(const raw of units){
   validate(raw);const u=clone(raw),k=u.id;
   require(!seen.has(k),"duplicate remote unit");seen.add(k);
   const r=records.get(k),t=trials.get(k);
   if(snapshot.active?.id===k){conflicts.push({recordId:k,reason:"active"});continue;}
   if(r&&!equal(r,u.record)){conflicts.push({recordId:k,reason:"record"});continue;}
   if(t&&(!linked(u.record,t)||u.trial&&!equal(t,u.trial))){conflicts.push({recordId:k,reason:"prediction"});continue;}
   if(!r)add.push(u.record);
   if(!t&&u.trial)trialAdd.push(u.trial);
   if(r&&(t||!u.trial))unchanged.push(k);
  }
  require(records.size+add.length<=10000&&trials.size+trialAdd.length<=10000,"archive capacity");
  return {add,trialAdd,conflicts,unchanged,next:{...clone(snapshot),records:[...clone(snapshot.records),...add],predictionTrials:[...trials.values(),...trialAdd]}};
 }
 return {validate,preview,operations,merge};
}
