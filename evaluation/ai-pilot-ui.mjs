// Only the generated synthetic app loads this module. Its existing writer is
// synchronous, so revalidate and commit within that same lock, not a new store.
import {contract,preparePreview,checkedInstant,analysisPreview,normalizeDraftPaste} from "./ai-bridge.mjs";
import {nextContract,nextPreview,aggregateLabels} from "./ai-prospective.mjs";
import {canonical} from "../sync/protocol.mjs";
import {receiptPlan,checkedReceipts} from "./ai-receipt-plan.mjs";
if(key!=="tec-ai-ui-evaluation.v1")throw Error("isolated app required");
globalThis.aiReceiptPlan=receiptPlan;
function pasteError(e){
 const messages={invalid_json:"JSONの形式が正しくありません。AI回答のコードブロック全体をコピーしてください。",paste_quotes:"引用符の組み合わせを判定できません。半角の引用符を使ったJSONを貼り付けてください。",duplicate_or_reserved:"重複項目または使用できない項目があります。AIに指示文どおりのJSONを再作成させてください。",size:"入力が長すぎます。1件分のJSONを貼り付けてください。",depth:"JSONの構造が深すぎます。",number:"数値の形式を確認してください。",unicode:"文字の形式を確認してください。",contract:"このアプリ・操作の指定と一致しません。対応するAI指示文を使ってください。",payload:"入力項目または値が指示文と一致しません。",title:"作業名は200文字以内にしてください。",precision:"時刻の確かさを確認してください。",time_type:"日時・タイムゾーンの形式を確認してください。",time:"日時・タイムゾーンの形式を確認してください。",calendar:"実在する日付・時刻を指定してください。",offset:"時差の形式を確認してください。",zone_offset:"タイムゾーンと時差が一致しません。",instant:"日時を確認してください。",source:"見積もりの出所と時間の指定が一致しません。",active:"計測を完了してから次の作業を取り込んでください。",lock:"このブラウザでは安全なAI保存に対応していません。"};
 if(Object.hasOwn(messages,e?.message))return messages[e.message];
 if(e instanceof RangeError)return "タイムゾーンの指定を確認してください。";
 if(e?.message==="開始・終了日時を確認してください。"||e?.message==="別の画面で記録が更新されました。再読み込みしてから取り込んでください。")return e.message;
 return "入力案または保存状態を確認してください。";
}
let pending=null;
const input=$("aiDraftInput"),review=$("aiDraftReview"),confirm=$("aiDraftConfirm"),status=$("aiDraftStatus");
function invalidate(message=""){pending=null;review.hidden=true;confirm.disabled=true;status.textContent=message;}
// A new preview is not a replay token. Refuse an exact existing task/time match,
 // even after restart or restore. Similar records require the ordinary manual flow.
function sameExisting(v){
 const start=checkedInstant(v.start,v.zone).instant,end=checkedInstant(v.end,v.zone).instant;
 return state.records.some(r=>r.status==="completed"&&r.startAt===start&&r.endAt===end&&r.title===(v.title??"").trim());
}
const guide=JSON.stringify({...contract,payload:{kind:"retrospective",title:"架空の資料整理",start:"2024-01-02T14:10:00+09:00",end:"2024-01-02T14:40:00+09:00",zone:"Asia/Tokyo",time_precision:"exact"}},null,2);
$("aiDraftGuide").onclick=async()=>{try{await navigator.clipboard.writeText("次の形式のJSONのみ出力。JSONコードブロックを使い、引用符は半角の二重引用符にしてください。過去の作業一件。時刻や時差が不明ならnull、曖昧ならtime_precisionをapproximateまたはunknown。見積もりや実作業時間を推測しない。IDや確認情報を追加しない。例は架空です。\n"+guide);status.textContent="指示文をコピーしました。";}catch{status.textContent="コピーできませんでした。";}};
$("aiDraftToggle").onclick=()=>{const panel=$("aiDraftPanel");panel.hidden=!panel.hidden;$("aiDraftToggle").setAttribute("aria-expanded",String(!panel.hidden));if(panel.hidden)invalidate();};
$("aiDraftCancel").onclick=()=>{input.value="";invalidate("取り消しました。記録は変更していません。");};
input.addEventListener("input",()=>invalidate());
$("aiDraftPreview").onclick=()=>{
 invalidate();
 try{
  if(!coordinatedWriter)throw Error("lock");
  restoreCurrent();
  const normalized=normalizeDraftPaste(input.value);const p=preparePreview(normalized.text,C,Date.now());
  if(p.status!=="ready_for_review"){status.textContent="日時が未確定です。JSONを修正してから再確認してください。";return;}
  const v=p.preview;
  if(sameExisting(v)){invalidate("同じ作業名・開始・終了日時の記録が既にあります。履歴を確認してください。");return;}
  pending={source:input.value,snapshot:raw,fingerprint:canonical(v),id:crypto.randomUUID(),expires:Date.now()+300000};
  $("aiDraftDetails").textContent=[v.title??"名称なし",v.start+" → "+v.end,v.zone,"経過 "+v.elapsed_ms/60000+"分","実作業・中断・事前見積もり：不明"].join("\n");
  review.hidden=false;confirm.disabled=false;status.textContent=(normalized.changed?"コピー時の形式を整えました。内容をご確認ください。":"保存前の確認です。")+"まだ記録していません。";
 }catch(e){invalidate(pasteError(e));}
};
confirm.onclick=async()=>{
 const ticket=pending;
 if(!ticket||confirm.disabled)return;
 confirm.disabled=true;
 let result="保存できませんでした。再確認してください。";
 withWriter(()=>{
  try{
   if(pending!==ticket||input.value!==ticket.source||Date.now()>=ticket.expires)throw Error("expired");
   restoreCurrent();
   if(raw!==ticket.snapshot)throw Error("conflict");
   const p=preparePreview(normalizeDraftPaste(ticket.source).text,C,Date.now());
   if(p.status!=="ready_for_review"||canonical(p.preview)!==ticket.fingerprint)throw Error("changed");
   if(sameExisting(p.preview))throw Error("existing");
   const v=p.preview,s=checkedInstant(v.start,v.zone),e=checkedInstant(v.end,v.zone),now=Date.now();
   const record=C.retrospective(ticket.id,v.title??"",s.instant,e.instant,v.zone,s.offset,now);
   const plan=C.importPlan({schema_version:1,active:null,records:[record]},state.records);
   if(plan.add.length!==1||plan.conflict||plan.duplicate||state.active?.id===ticket.id)throw Error("duplicate");
   const receipts=checkedReceipts(state);
   if(!Array.isArray(receipts)||receipts.length>=10000||receipts.some(r=>r?.recordId===ticket.id)||state.records.length>=10000)throw Error("capacity");
   const receipt={recordId:ticket.id,savedAt:now};
   if(!save({...state,records:[record,...state.records],aiDraftReceipts:[...receipts,receipt]}))throw Error("save");
   if(localStorage.getItem(key)!==raw)throw Error("readback");
   result="1件を保存しました。";
   input.value="";renderHistory();showReceiptSummary();
  }catch{}
 });
 await writerIdle();
 if(pending===ticket)invalidate(result);
};

function showReceiptSummary(){
 try{restoreCurrent();const rs=checkedReceipts(state);$("aiReceiptSummary").textContent=rs.length?"この端末の保存領域にAI入力保存情報 "+rs.length+"件があります（復元分を含む）。":"AI入力保存情報はありません。";}
 catch{$("aiReceiptSummary").textContent="保存情報を確認できません。";}
}
showReceiptSummary();
// Local projection only; download exactly the previewed aggregate, not a new query.
let aggregate=null;
function clearAggregate(message=""){aggregate=null;$("aiAggregateDetails").hidden=true;$("aiAggregateHuman").hidden=true;$("aiAggregateRaw").hidden=true;$("aiAggregateRaw").open=false;$("aiAggregateDownload").disabled=true;$("aiAggregateStatus").textContent=message;}
$("aiAggregatePeriod").onchange=()=>clearAggregate();
$("aiAggregatePreview").onclick=()=>{
 clearAggregate();
 try{restoreCurrent();const days=Number($("aiAggregatePeriod").value),t=Date.now(),packet=analysisPreview(C,state.records,{days,now:t});
  aggregate={raw,days,expires:t+300000,text:JSON.stringify(packet,null,2)};
  $("aiAggregateDetails").textContent=aggregate.text;$("aiAggregateDetails").hidden=false;$("aiAggregateRaw").hidden=false;
  const human=$("aiAggregateHuman");human.replaceChildren();for(const [label,value] of aggregateLabels(packet)){const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=label;dd.textContent=value;human.append(dt,dd);}human.hidden=false;
  $("aiAggregateDownload").disabled=packet.status!=="aggregate_preview";
  $("aiAggregateStatus").textContent=packet.status==="aggregate_preview"?"この内容だけを書き出します。外部送信は行いません。":"分析対象が少ないため集計を出力しません。";
 }catch{clearAggregate("保存状態を確認してください。");}
};
$("aiAggregateDownload").onclick=()=>{
 try{restoreCurrent();if(!aggregate||aggregate.raw!==raw||aggregate.days!==Number($("aiAggregatePeriod").value)||Date.now()>=aggregate.expires)throw Error("stale");
  download("time-estimate-ai-aggregate.json",aggregate.text,"application/json");
  $("aiAggregateStatus").textContent="確認した集計を出力しました。共有先はご自身で選んでください。";
 }catch{clearAggregate("記録または期間が変わりました。再確認してください。");}
};

let nextTicket=null;
const nextInput=$("aiNextInput"),nextApply=$("aiNextApply");
function clearNext(message=""){nextTicket=null;$("aiNextReview").hidden=true;nextApply.disabled=true;$("aiNextStatus").textContent=message;}
$("aiNextToggle").onclick=()=>{const panel=$("aiNextPanel");panel.hidden=!panel.hidden;$("aiNextToggle").setAttribute("aria-expanded",String(!panel.hidden));if(panel.hidden)clearNext();};
$("aiNextCancel").onclick=()=>{nextInput.value="";clearNext("取り消しました。開始欄は変更していません。");};
nextInput.addEventListener("input",()=>clearNext());
$("aiNextGuide").onclick=async()=>{const example={...nextContract,payload:{kind:"prospective",title:"架空の資料整理",minutes:45,estimate_source:"ai_suggestion"}};try{await navigator.clipboard.writeText("次の作業一件についてJSONだけを返してください。JSONコードブロックを使い、引用符は半角の二重引用符にしてください。minutesは1〜10080の整数またはnull。本人が明示した見積もりだけuser、AIの提案はai_suggestion、不明はminutes:null・unknown。実行や確定の指示を付けないでください。例：\n"+JSON.stringify(example,null,2));$("aiNextStatus").textContent="指示文をコピーしました。";}catch{$("aiNextStatus").textContent="コピーできませんでした。";}};
$("aiNextPreview").onclick=()=>{
 clearNext();
 try{
  restoreCurrent();if(state.active)throw Error("active");
  const normalized=normalizeDraftPaste(nextInput.value);const p=nextPreview(normalized.text);
  nextTicket={source:nextInput.value,raw,title:$("title").value,selection:canonical(selection),lastId:last?.id??null,expires:Date.now()+300000};
  $("aiNextTitle").value=p.title??"";
  // Never prefill an AI's suggested estimate as the person's own estimate.
  $("aiNextMinutes").value=p.estimate_source==="user"?String(p.minutes):"";
  $("aiNextSuggestion").textContent=p.estimate_source==="ai_suggestion"?"AIの提案："+p.minutes+"分（参考値。採用する場合も自分で入力してください。）":p.estimate_source==="user"?"本人の見積もりとして入力案に記載："+p.minutes+"分（確認してください。）":"見積もりは未指定です。";
  $("aiNextReview").hidden=false;nextApply.disabled=false;if(normalized.changed)$("aiNextStatus").textContent="コピー時の形式を整えました。内容をご確認ください。";
 }catch(e){clearNext(pasteError(e));}
};
nextApply.onclick=()=>{
 const t=nextTicket;if(!t||nextApply.disabled)return;
 try{
  restoreCurrent();if(state.active||writerBusy||raw!==t.raw||nextInput.value!==t.source||Date.now()>=t.expires||$("title").value!==t.title||canonical(selection)!==t.selection||(last?.id??null)!==t.lastId)throw Error("stale");
  const title=$("aiNextTitle").value,field=$("aiNextMinutes"),v=field.value,minutes=v===""?null:Number(v);
  if(title.length>200||field.validity.badInput||minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>10080))throw Error("invalid");
  last=null;$("title").value=title;selection=minutes===null?null:{kind:"duration",value:minutes};selectionSummary();setHistory(false);render();$("title").focus();
  nextInput.value="";clearNext("開始欄に反映しました。計測はまだ始めていません。");
 }catch{clearNext("入力値や開始欄が変わりました。再確認してください。");}
};
