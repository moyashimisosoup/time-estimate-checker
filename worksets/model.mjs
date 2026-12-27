// Q1 isolated domain model. No DOM, network, clock, storage or timer mutations.
export const LIMITS=Object.freeze({sets:20,items:200,title:200,minutes:10080,input:300000,bytes:2000000});
export const KEY="time-estimate-checker.worksets.v1";
const fail=m=>{throw Error(m)};
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,200}$/.test(x);
const name=x=>typeof x==="string"&&x.trim().length>0&&x.length<=LIMITS.title;
const time=x=>Number.isSafeInteger(x)&&x>=0;
const estimate=x=>x===null||Number.isInteger(x)&&x>=1&&x<=LIMITS.minutes;
const ms=x=>x===null||Number.isSafeInteger(x)&&x>0&&x<=LIMITS.minutes*60000;
const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const copy=x=>JSON.parse(JSON.stringify(x));
// "90", "90分", "1時間", "1時間30分", "1時間半", "1.5時間". Whole minutes only; null means unreadable.
export function readMinutes(text){
 const v=String(text).normalize("NFKC").trim().replace(/時間半$/,"時間30分"),m=v.match(/^(?:(\d{1,3}(?:\.\d{1,2})?)\s*時間)?\s*(?:(\d{1,5})\s*分?)?$/u);
 if(!v||!m||m[1]===undefined&&m[2]===undefined||m[1]?.includes(".")&&m[2]!==undefined||m[1]!==undefined&&m[2]!==undefined&&!v.endsWith("分"))return null;
 const n=Math.round(Number(m[1]??0)*6000)/100+Number(m[2]??0);
 return Number.isInteger(n)&&n>=1&&n<=LIMITS.minutes?n:null;
}
export function parsePaste(input,{header=false}={}){
 if(typeof input!=="string"||input.length>LIMITS.input)fail("貼付データが大きすぎます。");
 const lines=input.replace(/^\uFEFF/,"").split(/\r\n|\n|\r/),rows=[],errors=[];
 let first=true;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];if(!line.trim())continue;
  if(first&&header){first=false;continue;}first=false;
  const cols=line.split("\t"),title=cols[0].trim(),value=(cols[1]??"").trim(),n=value?readMinutes(value):null;
  const message=cols.length>2?"列が多すぎます。":!name(title)?"作業名を1〜200文字で入力してください。":value&&n===null?"見積もりは1〜10080分、「1時間30分」の形、または空欄で入力してください。":"";
  if(message)errors.push({line:i+1,message});
  else if(rows.length>=LIMITS.items)errors.push({line:i+1,message:"200件を超えています。"});
  else rows.push({line:i+1,title,estimateMinutes:n});
 }
 if(!rows.length&&!errors.length)errors.push({line:0,message:"作業がありません。"});
 return {rows,errors,knownMinutes:rows.reduce((n,r)=>n+(r.estimateMinutes??0),0),unknown:rows.filter(r=>r.estimateMinutes===null).length};
}
export const empty=()=>({schema_version:1,revision:0,sets:[],links:[],intent:null});
function itemFor(s,setId,itemId){const set=s.sets.find(v=>v.id===setId),item=set?.items.find(v=>v.id===itemId);if(!item)fail("作業が見つかりません。");return {set,item};}
function binding(x){return exact(x,["setId","itemId","recordId","startedAt","adoptedEstimateMs"])&&id(x.setId)&&id(x.itemId)&&id(x.recordId)&&time(x.startedAt)&&ms(x.adoptedEstimateMs);}
export function validate(s){
 if(!exact(s,["schema_version","revision","sets","links","intent"])||s.schema_version!==1||!time(s.revision)||s.revision>=Number.MAX_SAFE_INTEGER||!Array.isArray(s.sets)||s.sets.length>LIMITS.sets||!Array.isArray(s.links))fail("作業セット形式が不正です。");
 const sets=new Set(),items=new Set(),records=new Set(),linked=new Set();
 for(const set of s.sets){
  if(!exact(set,["id","title","createdAt","updatedAt","items"])||!id(set.id)||sets.has(set.id)||!name(set.title)||!time(set.createdAt)||!time(set.updatedAt)||set.updatedAt<set.createdAt||!Array.isArray(set.items)||set.items.length<1||set.items.length>LIMITS.items)fail("セットが不正です。");
  sets.add(set.id);
  for(const item of set.items){if(!exact(item,["id","title","estimateMinutes","deferred","createdAt"])||!id(item.id)||items.has(item.id)||!name(item.title)||!estimate(item.estimateMinutes)||typeof item.deferred!=="boolean"||!time(item.createdAt))fail("作業が不正です。");items.add(item.id);}
 }
 function checkLink(l){
  if(!binding(l)||records.has(l.recordId)||linked.has(l.itemId))fail("実行リンクが不正または重複しています。");
  if(itemFor(s,l.setId,l.itemId).item.deferred)fail("保留作業への実行リンクです。");
  records.add(l.recordId);linked.add(l.itemId);
 }
 for(const l of s.links)checkLink(l);
 if(s.intent!==null){const i=s.intent;if(!exact(i,["operationId","expectedRevision","binding"])||!id(i.operationId)||!time(i.expectedRevision)||i.expectedRevision!==s.revision-1)fail("開始予約が不正です。");checkLink(i.binding);}
 if(new TextEncoder().encode(JSON.stringify(s)).length>LIMITS.bytes)fail("作業セットの保存容量を超えています。");
 return s;
}
function next(s,mutate){validate(s);const n=copy(s);mutate(n);n.revision++;return validate(n);}
function noIntent(s){if(s.intent)fail("未解決の開始予約があります。");}
export function createSet(s,{setId,title,rows,itemIds,now}){
 validate(s);noIntent(s);
 if(!Array.isArray(rows)||rows.length<1||rows.length>LIMITS.items||!Array.isArray(itemIds)||rows.length!==itemIds.length)fail("取込内容を確認してください。");
 return next(s,n=>n.sets.push({id:setId,title,createdAt:now,updatedAt:now,items:rows.map((r,i)=>({id:itemIds[i],title:r.title,estimateMinutes:r.estimateMinutes,deferred:false,createdAt:now}))}));
}
function observe(l,timer){
 if(!obj(timer)||!Array.isArray(timer.records)||!("active" in timer))return "conflict";
 const matches=timer.records.filter(r=>r?.id===l.recordId);
 if(timer.active?.id===l.recordId)matches.push(timer.active);
 if(matches.length>1)return "conflict";
 if(!matches.length)return "missing";
 const r=matches[0];
 if(r.startAt!==l.startedAt||r.initialEstimateMs!==l.adoptedEstimateMs)return "conflict";
 if(r===timer.active)return ["running","paused"].includes(r.status)?r.status:"conflict";
 return r.status==="completed"?"done":"conflict";
}
export function status(s,timer,setId,itemId){
 validate(s);const {item}=itemFor(s,setId,itemId),link=s.links.find(l=>l.itemId===itemId);
 const reserved=s.intent?.binding.itemId===itemId?s.intent.binding:null;
 if(link||reserved){const x=observe(link??reserved,timer);return x==="missing"?(reserved?"reserved":"conflict"):x;}
 return item.deferred?"deferred":"pending";
}
export function summarize(s,timer,setId){
 validate(s);const set=s.sets.find(x=>x.id===setId);if(!set)fail("セットがありません。");
 const rows=set.items.map(item=>({...item,status:status(s,timer,setId,item.id)}));
 return {rows,total:rows.length,done:rows.filter(r=>r.status==="done").length,deferred:rows.filter(r=>r.status==="deferred").length,unknown:rows.filter(r=>r.status!=="done"&&r.estimateMinutes===null).length,knownMinutes:rows.reduce((sum,r)=>sum+(r.status==="done"?0:r.estimateMinutes??0),0)};
}
export function setDeferred(s,timer,setId,itemId,value,now){
 validate(s);noIntent(s);if(typeof value!=="boolean"||!["pending","deferred"].includes(status(s,timer,setId,itemId)))fail("未開始の作業だけ変更できます。");
 return next(s,n=>{const {set,item}=itemFor(n,setId,itemId);item.deferred=value;set.updatedAt=now;});
}
export function move(s,timer,setId,itemId,target,now){
 validate(s);noIntent(s);const {set}=itemFor(s,setId,itemId);
 if(!Number.isInteger(target)||target<0||target>=set.items.length||!["pending","deferred"].includes(status(s,timer,setId,itemId)))fail("移動先を確認してください。");
 // Completed/running rows keep their positions; reorder only within a contiguous editable span.
 const from=set.items.findIndex(i=>i.id===itemId);
 for(let i=Math.min(from,target);i<=Math.max(from,target);i++)if(!["pending","deferred"].includes(status(s,timer,setId,set.items[i].id)))fail("実行済み作業をまたいで移動できません。");
 return next(s,n=>{const {set}=itemFor(n,setId,itemId);const [item]=set.items.splice(from,1);set.items.splice(target,0,item);set.updatedAt=now;});
}
export function prepare(s,timer,{setId,itemId,recordId,operationId,startedAt,adoptedEstimateMs,expectedRevision}){
 validate(s);noIntent(s);
 if(expectedRevision!==s.revision||!obj(timer)||timer.active!==null||!Array.isArray(timer.records)||timer.records.some(r=>r?.id===recordId)||status(s,timer,setId,itemId)!=="pending")fail("開始前の状態が変わりました。");
 const binding={setId,itemId,recordId,startedAt,adoptedEstimateMs};
 return next(s,n=>{n.intent={operationId,expectedRevision,binding};});
}
export function recover(s,timer){
 validate(s);if(!s.intent)return {kind:"none",state:s};
 const l=s.intent.binding,v=observe(l,timer);
 if(["running","paused","done"].includes(v))return {kind:"linked",state:next(s,n=>{n.links.push(n.intent.binding);n.intent=null;})};
 // No auto-clear on missing: absence can also mean a damaged/restored timer store.
 return {kind:v==="missing"?"verify-not-started":"conflict",state:s};
}
export function cancelReservation(s,timer,operationId,{confirmed=false}={}){
 validate(s);
 if(!confirmed||s.intent?.operationId!==operationId||observe(s.intent.binding,timer)!=="missing"||timer.active!==null)fail("開始予約の解除を確認できません。");
 return next(s,n=>{n.intent=null;});
}
// Adapter contract for W2: call with the existing origin lock held.
// Compare BOTH captured raw values; write journal before timer; recover after either failure.
export function startTransaction({read,writeSet,writeTimer,makeTimer,expectedSetRaw,expectedTimerRaw,request}){
 const initial=read();if(initial.setRaw!==expectedSetRaw||initial.timerRaw!==expectedTimerRaw)fail("保存状態が変わりました。");
 const s=initial.setRaw===null?empty():validate(JSON.parse(initial.setRaw));
 const timer=JSON.parse(initial.timerRaw??'{"schema_version":1,"active":null,"records":[]}');
 const prepared=prepare(s,timer,request);writeSet(JSON.stringify(prepared));
 let proposed;
 try{
  proposed=makeTimer(timer,request);
  if(observe(prepared.intent.binding,proposed)!=="running")fail("開始記録が一致しません。");
  writeTimer(JSON.stringify(proposed));
 }catch(error){return {kind:"timer-unconfirmed",error};}
 try{
  const linked=recover(prepared,proposed);if(linked.kind!=="linked")fail("開始リンクが一致しません。");
  writeSet(JSON.stringify(linked.state));return {kind:"started"};
 }catch(error){return {kind:"started-link-pending",error};}
}

// Local backup only: never use this envelope for existing transfer or AI exports.
export const BACKUP_KIND="tec.worksets.local-backup";
export function checkLinks(s,timer,{finishedOnly=false}={}){
 validate(s);
 if(!obj(timer)||timer.schema_version!==1||!Array.isArray(timer.records)||!("active" in timer))fail("計測記録を確認してください。");
 if(s.intent)fail("開始予約が未解決です。");
 for(const l of s.links){const v=observe(l,timer);if(!(finishedOnly?["done"]:["running","paused","done"]).includes(v))fail("対応する計測記録が一致しません。");}
 return true;
}
export function makeBackup(s,timer){
 validate(s);
 if(!obj(timer)||timer.schema_version!==1||!Array.isArray(timer.records)||!("active" in timer)||!Array.isArray(timer.predictionTrials))fail("計測記録を確認してください。");
 const value={kind:BACKUP_KIND,schema_version:1,timer,worksets:s};
 if(new TextEncoder().encode(JSON.stringify(value)).length>12*1024*1024)fail("作業セットバックアップが大きすぎます。");
 return value;
}
// Restore only a missing sidecar. Timer data are never changed by this operation.
// The caller must validate timer payloads with the existing timer core.
export function restoreSidecar(bundle,existing,timer){
 if(!exact(bundle,["kind","schema_version","timer","worksets"])||bundle.kind!==BACKUP_KIND||bundle.schema_version!==1)fail("作業セット用バックアップではありません。");
 if(existing!==null)fail("既存の作業セットを上書きできません。");
 if(timer.active!==null||bundle.timer?.active!==null)fail("計測完了後のバックアップを選んでください。");
 const s=validate(bundle.worksets);
 checkLinks(s,bundle.timer,{finishedOnly:true});checkLinks(s,timer,{finishedOnly:true});
 // The older timer archive may contain extra records; identity/start/estimate of
 // every linked completed record must match in both copies.
 return copy(s);
}

 
// Q2: untrusted AI proposal only, not a local backup or an execution command.
export const AI_WORKSET_PROMPT=`次の作業を、計測用の作業セットJSONに分解してください。
個人情報、機密情報、評価結果は入力しないでください。
JSONだけを返し、説明やMarkdownは付けないでください。
形式：{"kind":"tec.work-set","schema_version":1,"title":"作業セット名","items":[{"id":"a1","title":"作業名","estimate_minutes":null}]}
項目は1〜200件、名前は1〜200文字、idは英数字・_・-のみ（重複不可）。
estimate_minutesは1〜10080の整数（分）または不明ならnull。根拠のない時間を作らないでください。
追加フィールドや実行命令を入れないでください。
作業内容：
`;
export function parseAiWorkset(input){
 if(typeof input!=="string"||input.length>LIMITS.input||new TextEncoder().encode(input).length>LIMITS.input)fail("JSONは300KB以内で入力してください。");
 // Chat answers often wrap the JSON in one code fence. Several fences would be ambiguous.
 const text=input.replace(/^\uFEFF/,""),fences=[...text.matchAll(/^```[a-z]*[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gim)];
 let v;try{v=JSON.parse(fences.length===1?fences[0][1]:text);}catch{fail("JSONを読み取れません。AIの返答にあるJSONを、最初の { から最後の } まで貼り付けてください。");}
 if(!exact(v,["kind","schema_version","title","items"])||v.kind!=="tec.work-set"||v.schema_version!==1||!name(v.title)||!Array.isArray(v.items)||v.items.length<1||v.items.length>LIMITS.items)fail("作業セットJSONの形式・版・名前・件数を確認してください。");
 const seen=new Set(),rows=[],errors=[];
 for(const [i,item] of v.items.entries()){
  if(!exact(item,["id","title","estimate_minutes"])||!id(item.id)||!name(item.title)||!estimate(item.estimate_minutes)){
   errors.push({line:i+1,message:"項目のID・作業名・見積もり・フィールドを確認してください。"});continue;
  }
  if(seen.has(item.id)){errors.push({line:i+1,message:"IDが重複しています。"});continue;}
  seen.add(item.id);rows.push({line:i+1,title:item.title.trim(),estimateMinutes:item.estimate_minutes});
 }
 return {title:v.title.trim(),rows,errors,knownMinutes:rows.reduce((sum,r)=>sum+(r.estimateMinutes??0),0),unknown:rows.filter(r=>r.estimateMinutes===null).length};
}

// Q3: reuse the supplied existing predictor; do not silently substitute the global pool.
// Only not-started, non-deferred items contribute. The sum is a scenario, not a calibrated interval.
export function forecastWorkset(s,timer,setId,predict){
 const info=summarize(s,timer,setId),rows=[];
 const out={rows,corrected:0,manual:0,unknown:0,excluded:0,baselineMs:0,correctedMs:0,manualMs:0,scenarioMs:null};
 for(const item of info.rows){
  if(item.status!=="pending"){if(item.status!=="done")out.excluded++;continue;}
  const base=item.estimateMinutes===null?null:item.estimateMinutes*60000;
  if(base===null){out.unknown++;rows.push({id:item.id,kind:"unknown",baseMs:null,ms:null,n:0});continue;}
  out.baselineMs+=base;
  const p=typeof predict==="function"?predict(item.title,base):null;
  if(p?.scope==="task"&&Number.isInteger(p.n)&&p.n>=5&&Number.isFinite(p.p50)&&p.p50>0&&p.p50<=LIMITS.minutes*60000*100){
   out.corrected++;out.correctedMs+=p.p50;rows.push({id:item.id,kind:"history",baseMs:base,ms:p.p50,n:p.n});
  }else{out.manual++;out.manualMs+=base;rows.push({id:item.id,kind:"plan",baseMs:base,ms:base,n:0});}
 }
 if(out.unknown===0&&out.excluded===0)out.scenarioMs=out.correctedMs+out.manualMs;
 return out;
}
// Plan and measurement side by side. "plan" is the set's own estimate; "adopted" is what the
// timer started with and may differ. Totals only add finished items that have both sides.
export function compareWorkset(s,timer,setId){
 const info=summarize(s,timer,setId),out={rows:[],n:0,planMs:0,actualMs:0,withoutPlan:0};
 for(const item of info.rows){
  if(item.status!=="done")continue;
  const link=s.links.find(l=>l.itemId===item.id)??s.intent?.binding,r=timer.records.find(x=>x.id===link.recordId);
  if(!Number.isFinite(r?.wall)||r.wall<0)continue;
  const planMs=item.estimateMinutes===null?null:item.estimateMinutes*60000;
  out.rows.push({id:item.id,title:item.title,planMs,adoptedMs:link.adoptedEstimateMs,actualMs:r.wall});
  if(planMs===null)out.withoutPlan++;else{out.n++;out.planMs+=planMs;out.actualMs+=r.wall;}
 }
 return out;
}
// Q4: export a reusable plan only; never carry record IDs, status, measured values or reservations.
// With a timer, finished items take their measured time instead; the caller shows it for review.
export function templateWorkset(s,setId,timer=null){
 validate(s);const measured=new Map(timer?compareWorkset(s,timer,setId).rows.filter(r=>r.actualMs!==null).map(r=>[r.id,Math.min(LIMITS.minutes,Math.max(1,Math.round(r.actualMs/60000)))]):[]);const set=s.sets.find(x=>x.id===setId);if(!set)fail("セットがありません。");
 const data={kind:"tec.work-set",schema_version:1,title:set.title,items:set.items.map((item,i)=>({id:"t"+(i+1),title:item.title,estimate_minutes:measured.get(item.id)??item.estimateMinutes}))};
 return JSON.stringify(data,null,2);
}

// Edit a valid, uncommitted proposal using human-readable fields, without inventing estimates.
export function editProposal(title,rows){
 if(!Array.isArray(rows)||rows.length<1||rows.length>LIMITS.items)fail("作業件数を確認してください。");
 return parseAiWorkset(JSON.stringify({kind:"tec.work-set",schema_version:1,title,items:rows.map((r,i)=>{
  const raw=typeof r.minutes==="string"?r.minutes.trim():null;
  return {id:"edit"+(i+1),title:r.title,estimate_minutes:raw===""?null:raw===null?"invalid":readMinutes(raw)??"invalid"};
 })}));
}
