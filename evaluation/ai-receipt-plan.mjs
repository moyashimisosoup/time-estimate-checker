// Receipt metadata is provenance only, never an authorization or replay token.
const check=(ok)=>{if(!ok)throw Error("AI入力の保存情報に不整合があります。")};
function list(items,records){
 check(Array.isArray(items)&&items.length<=10000);
 const byId=new Map(records.map(r=>[r.id,r])),seen=new Map();
 for(const v of items){
  check(v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===2&&Object.hasOwn(v,"recordId")&&Object.hasOwn(v,"savedAt"));
  check(typeof v.recordId==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.recordId)&&Number.isSafeInteger(v.savedAt)&&v.savedAt>=0&&!seen.has(v.recordId));
  const r=byId.get(v.recordId);
  check(r?.entryMode==="retrospective"&&r.status==="completed"&&r.events?.length===1&&r.events[0].type==="retrospective"&&r.events[0].at===v.savedAt&&r.endAt<=v.savedAt);
  seen.set(v.recordId,{recordId:v.recordId,savedAt:v.savedAt});
 }
 return seen;
}
export function receiptPlan(payload,state,plan){
 const existing=list(Object.hasOwn(state,"aiDraftReceipts")?state.aiDraftReceipts:[],state.records);
 const incoming=list(Object.hasOwn(payload,"aiDraftReceipts")?payload.aiDraftReceipts:[],payload.records??[]);
 const allowed=new Set([...plan.add.map(r=>r.id),...plan.sameIds]),add=[];let duplicate=0,conflict=0;
 for(const [id,r] of incoming){
  if(!allowed.has(id)){conflict++;continue;}
  if(existing.has(id)){check(existing.get(id).savedAt===r.savedAt);duplicate++;continue;}
  add.push(r);
 }
 check(existing.size+add.length<=10000);
 return {receiptAdd:add,receiptDuplicate:duplicate,receiptConflict:conflict,receipts:[...existing.values(),...add]};
}
export function checkedReceipts(state){return [...list(Object.hasOwn(state,"aiDraftReceipts")?state.aiDraftReceipts:[],state.records).values()];}
