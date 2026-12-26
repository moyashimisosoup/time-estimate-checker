import {fixturePatch,isOwnerFixtureRecord,isOwnerFixtureId} from "./owner-pilot-fixture.mjs";
// Evaluation UI only. No provider, credentials, network or live-store writer here.
// The owner supplies a verified current session and a fresh local archive reader.
export function mountSyncReview(root,{getSession,readSource,savePatch,saveRecovery=null,applyServerVersion=null,previewImport=null,applyImport=null,ownerFixtureOnly=false}){
 if(!root||typeof getSession!=="function"||typeof readSource!=="function"||typeof savePatch!=="function")throw Error("review adapters required");
 root.innerHTML='<h2>同期の確認（評価用）</h2><p>元の記録は変更しません。同期は任意です。送信と受信の確認は別々に行います。</p><p data-status role="status" aria-live="polite"></p><div data-actions></div><div data-revisions></div>';
 if(ownerFixtureOnly)root.querySelector("h2").textContent="本人同期試験（架空記録のみ）";
 const status=root.querySelector("[data-status]"),actions=root.querySelector("[data-actions]");
 const buttons={},revisions=root.querySelector("[data-revisions]");
 let review=null,busy=false,disposed=false,observed=null,next=null;
 function button(key,label,fn){
  const b=root.ownerDocument.createElement("button");b.type="button";b.textContent=label;b.dataset.action=key;actions.append(b);buttons[key]=b;
  b.addEventListener("click",()=>run(fn));return b;
 }
 function reset(){review=null;revisions.replaceChildren();}
 function conflictChoice(){const input=revisions.querySelector("input[data-conflict]:checked");return input?{recordId:input.dataset.conflict,choice:input.value}:null;}
 function selected(){return Array.from(revisions.querySelectorAll("input:checked"),x=>x.value);}
 function controls(){
  const s=getSession();if(s!==observed){observed=s;reset();}
  for(const [k,b] of Object.entries(buttons)){b.disabled=disposed||busy||!s;b.style.boxShadow=k===next&&!busy?"0 0 0 3px currentColor":"";}
  buttons.confirm.disabled=disposed||busy||!s||!review||(["direct-import","fixture"].includes(review.kind)&&!review.added&&!review.predictions)||(review.kind==="revision"&&selected().length===0)||((review.kind==="conflict"||review.kind==="adoption")&&!conflictChoice());
  if(buttons.adoption)buttons.adoption.disabled=disposed||busy||!s||typeof applyServerVersion!=="function";
  if(buttons.recovery)buttons.recovery.disabled=disposed||busy||!s||typeof saveRecovery!=="function";
  for(const input of revisions.querySelectorAll("input"))input.disabled=disposed||busy||!s||input.dataset.unavailable==="true";
  buttons.cancel.disabled=disposed||busy||!review;
  buttons.refresh.disabled=disposed||busy;
 }
 function current(s){if(disposed||getSession()!==s)throw Error("account changed");}
 // The owner trial names and outlines the next button; nothing is pressed automatically.
 function msg(s,then=null){if(disposed)return;next=ownerFixtureOnly?then:null;status.textContent=s+(next?" 次は「"+buttons[next].textContent+"」です。":"");}
 async function run(fn){
  if(busy||disposed)return;
  const s=getSession();if(s!==observed){observed=s;reset();}
  busy=true;controls();
  try{await fn(s);current(s);}
  catch{reset();msg("操作を完了できませんでした。アカウントや保存状態を確認し、もう一度プレビューしてください。");}
  finally{busy=false;controls();}
 }
 async function source(s){current(s);const data=await readSource();current(s);return structuredClone(data);}
 async function outboundSource(s){const data=await source(s);if(!ownerFixtureOnly)return data;const records=data.records.filter(r=>isOwnerFixtureId(r?.id));if(records.length>2||new Set(records.map(r=>r.id)).size!==records.length||!records.every(isOwnerFixtureRecord))throw Error("only exact synthetic fixture may be sent");return {schema_version:1,active:null,records,predictionTrials:[]};}
 async function refresh(s){reset();if(!s){msg("同期は未接続です。通常の計測はそのまま使えます。");return;}const p=await s.status();current(s);msg("未送信 "+p.pending+"件・競合 "+p.conflicts+"件・確認済み "+p.acknowledged+"件",p.pending?"sync":null);}
 button("refresh","状態を確認",refresh);
 // Fixed synthetic records only, through the same additive import as any other file.
 if(ownerFixtureOnly&&typeof previewImport==="function"&&typeof applyImport==="function")for(const [variant,label] of [["A","架空記録Aを用意"],["B","架空記録Bを用意"],["conflictA","内容が違うAを用意（競合の試験）"]])button("fixture-"+variant,label,async s=>{
  reset();const p=await previewImport(fixturePatch(variant));current(s);
  review={kind:"fixture",session:s,variant,expected:p.expected,added:p.added,predictions:p.predictions};
  msg("架空記録：追加 "+p.added+"件・同一 "+p.duplicate+"件・競合（変更しない） "+p.conflicts+"件。"+(p.added?"確認して確定すると、この端末に追加します。送信はしません。":"追加するものはありません。"),p.added?"confirm":null);
 });
 button("migration","この端末の記録を確認",async s=>{
  reset();const p=await s.previewMigration(await outboundSource(s));current(s);
  review={kind:"migration",session:s,confirmation:p.confirmation};
  msg("送信待ちに追加 "+p.queued+"件・同一 "+p.unchanged+"件・保留 "+p.deferred.length+"件・競合等 "+p.blocked.length+"件。確定しても、同期を実行するまで送信しません。",p.queued?"confirm":null);
 });
 if(!ownerFixtureOnly){
 button("revision","訂正した記録を確認",async s=>{
  reset();const p=await s.previewRevisions(await source(s));current(s);
  review={kind:"revision",session:s,confirmation:p.confirmation};
  const describe=x=>(x.title||"作業名なし")+" / "+Math.round(x.wall/600)/100+"分 / 訂正 "+x.corrections+"回"+(x.excluded?" / 分析対象外":"")+(x.prediction?" / 予測あり":"");
  for(const item of p.candidates){
   const label=root.ownerDocument.createElement("label"),box=root.ownerDocument.createElement("input"),description=root.ownerDocument.createElement("span");
   label.style.display="block";label.style.overflowWrap="anywhere";box.type="checkbox";box.value=item.recordId;box.style.width="auto";box.style.minHeight="0";box.addEventListener("change",controls);
   description.textContent="サーバー："+describe(item.remote)+" → この端末："+describe(item.local);
   label.append(box,description);revisions.append(label);
  }
  msg("訂正の送信候補 "+p.candidates.length+"件・保留 "+p.blocked.length+"件"+(p.remaining?"・次回候補 "+p.remaining+"件":"")+"。選んで確定したものだけ送信待ちに追加します。異なる訂正履歴は上書きしません。");
 });
 button("conflict","異なる記録を確認",async s=>{
  reset();const p=await s.previewConflicts(await source(s));current(s);
  review={kind:"conflict",session:s,confirmation:p.confirmation};
  const format=x=>x===null?"不明":Math.round(x/600)/100+"分";
  const describe=x=>x?(x.title||"作業名なし")+" / 開始 "+new Date(x.startAt).toLocaleString("ja-JP")+" / 見積 "+format(x.estimate)+" / 実績 "+format(x.wall)+" / 作業 "+format(x.active)+" / 中断 "+format(x.paused)+" / 訂正 "+x.corrections+"回"+(x.excluded?" / 分析対象外":"")+(x.prediction?" / 予測あり":""):"なし";
  for(const item of p.candidates){
   const box=root.ownerDocument.createElement("fieldset"),legend=root.ownerDocument.createElement("legend");legend.textContent="異なる記録";box.append(legend);
   for(const [name,value] of [["この端末",item.local],["サーバー",item.remote],...(item.changed?[["以前の送信候補",item.rejected]]:[])]){
    const p=root.ownerDocument.createElement("p");p.style.overflowWrap="anywhere";p.textContent=name+"："+describe(value);box.append(p);
   }
   for(const [choice,allowed,labelText] of [["server",item.canServer,"サーバー版を維持（この端末は変更しない）"],["local",item.canLocal,"この端末版を送信待ちにする"]]){
    const label=root.ownerDocument.createElement("label"),input=root.ownerDocument.createElement("input");
    input.type="radio";input.name="tec-conflict-choice";input.value=choice;input.dataset.conflict=item.recordId;input.dataset.unavailable=String(!allowed);input.style.width="auto";input.style.minHeight="0";input.addEventListener("change",controls);label.style.display="block";label.append(input,root.ownerDocument.createTextNode(labelText+(allowed?"":"（選択不可）")));box.append(label);
   }
   revisions.append(box);
  }
  msg("比較候補 "+p.candidates.length+"件"+(p.remaining?"・次回 "+p.remaining+"件":"")+"。1件ずつ選択して確定します。両版を復旧用に保存し、この端末の計測記録は変更しません。");
 });
 button("adoption","保全済みサーバー版を反映",async s=>{
  reset();const p=await s.previewServerAdoption(await source(s));current(s);
  review={kind:"adoption",session:s,confirmation:p.confirmation};
  const describe=x=>(x.title||"作業名なし")+" / "+Math.round(x.wall/600)/100+"分 / 訂正 "+x.corrections+"回"+(x.excluded?" / 分析対象外":"");
  for(const item of p.candidates){
   const label=root.ownerDocument.createElement("label"),input=root.ownerDocument.createElement("input"),span=root.ownerDocument.createElement("span");
   input.type="radio";input.name="tec-adoption";input.dataset.conflict=item.recordId;input.value="adopt";input.style.width="auto";input.style.minHeight="0";input.addEventListener("change",controls);
   label.style.display="block";label.style.overflowWrap="anywhere";span.textContent="この端末："+describe(item.local)+" → 保全済みサーバー版："+describe(item.remote);
   label.append(input,span);revisions.append(label);
  }
  msg("反映候補 "+p.candidates.length+"件。選択して確定すると、この端末の完了記録を保全済みサーバー版に置き換えます。元の版は復旧用JSONに残ります。");
 });
 button("recovery","競合の復旧用JSONを保存",async s=>{
  reset();const data=await s.conflictRecovery();current(s);
  if(!data.entries.length){msg("確定済みの競合記録はありません。");return;}
  if(typeof saveRecovery!=="function")throw Error("recovery download unavailable");
  saveRecovery(JSON.stringify(data,null,2));msg("復旧用データを保存しました。通常の記録取り込みには使用できません。");
 });
 }
 button("sync","同期を実行",async s=>{
  reset();current(s);
  try{await s.sync();}catch(e){
   current(s);const p=await s.status();current(s);
   msg(/failed: 40[13]$/.test(e?.message)?"このログインでは同期できません。ログアウトして、ログインし直してください。未送信 "+p.pending+"件はこの端末に残っています。":"同期を終えられませんでした。未送信 "+p.pending+"件はこの端末に残っています。通信を確認して、もう一度「同期を実行」を押してください。同じ記録が二重に登録されることはありません。",/failed: 40[13]$/.test(e?.message)?null:"sync");
   return;
  }
  current(s);await refresh(s);
 });
 button("reflection","受信記録を確認",async s=>{
  reset();const existing=await s.reflectedArchive();current(s);
  const initialize=!existing, data=initialize?(ownerFixtureOnly?{schema_version:1,active:null,records:[],predictionTrials:[]}:await source(s)):undefined;
  const p=await s.previewReflection(data);current(s);
  review={kind:"reflection",session:s,confirmation:p.confirmation,initialize};
  msg("受信記録の追加候補 "+p.added+"件・予測 "+p.predictionsAdded+"件・保留 "+p.blocked.length+"件・出力可能 "+p.exportable+"件。確定しても元の計測記録は変更しません。","confirm");
 });
 if(typeof previewImport==="function"&&typeof applyImport==="function")button("direct-import","受信記録をこの端末に追加",async s=>{
  reset();const patch=await s.exportReflectedPatch();current(s);
  if(!patch.records.length){msg("追加候補の受信記録はありません。");return;}
  const p=await previewImport(patch);current(s);
  review={kind:"direct-import",session:s,patch:JSON.stringify(patch),expected:p.expected,added:p.added,predictions:p.predictions};
  msg("追加 "+p.added+"件・予測 "+p.predictions+"件・同一 "+p.duplicate+"件・競合（変更しない） "+p.conflicts+"件。確認して確定すると端末に追加します。",p.added||p.predictions?"confirm":null);
 });
 button("confirm","確認して確定",async s=>{
  const p=review,choices=selected(),conflict=conflictChoice();reset();if(!p||p.session!==s)throw Error("review required");
  if(ownerFixtureOnly&&!["migration","reflection","direct-import","fixture"].includes(p.kind))throw Error("owner pilot is additive only");
  if(p.kind==="fixture"){
   const result=await applyImport(fixturePatch(p.variant),p.expected,()=>current(s));current(s);
   msg("架空記録 "+result.added+"件をこの端末に追加しました。まだ送信していません。","migration");
  }else if(p.kind==="direct-import"){
   const patch=await s.exportReflectedPatch();current(s);
   if(JSON.stringify(patch)!==p.patch||typeof applyImport!=="function")throw Error("received archive changed");
   const result=await applyImport(patch,p.expected,()=>current(s));current(s);
   msg(result.added+"件、予測 "+result.predictions+"件をこの端末に追加しました。既存記録と計測中のタイマーは変更していません。");
  }else if(p.kind==="migration"){
   const data=await outboundSource(s);const r=await s.confirmMigration(data,p.confirmation);current(s);msg("送信待ち "+r.queued+"件を登録しました。まだ送信していません。",r.queued?"sync":null);
  }else if(p.kind==="revision"){
   const data=await source(s);const r=await s.confirmRevisions(data,p.confirmation,choices);current(s);msg("訂正 "+r.queued+"件を送信待ちに登録しました。まだ送信していません。");
  }else if(p.kind==="adoption"){
   if(!conflict||typeof applyServerVersion!=="function")throw Error("choice required");
   const data=await source(s),item=await s.confirmServerAdoption(data,p.confirmation,conflict.recordId);current(s);
   await applyServerVersion(item,data,()=>current(s));current(s);
   msg("保全済みサーバー版をこの端末に反映しました。元の版は復旧用データに残っています。");
  }else if(p.kind==="conflict"){
   if(!conflict)throw Error("choice required");
   const data=await source(s),r=await s.confirmConflict(data,p.confirmation,conflict.recordId,conflict.choice);current(s);
   msg(r.queued?"両版を保全し、端末版を送信待ちに登録しました。まだ送信していません。":"両版を保全し、サーバー版を維持しました。この端末の記録は変更していません。");
  }else{
   const data=p.initialize?(ownerFixtureOnly?{schema_version:1,active:null,records:[],predictionTrials:[]}:await source(s)):undefined;const r=await s.confirmReflection(data,p.confirmation);current(s);msg("受信確認を保存しました。出力可能 "+r.exportable+"件。"+(typeof previewImport==="function"&&typeof applyImport==="function"?"受信記録をこの端末に追加できます。":"JSONを保存し、通常の記録取り込みで追加してください。"),buttons["direct-import"]?"direct-import":null);
  }
 });
 button("cancel","確認を取り消す",async s=>{reset();current(s);msg("確認を取り消しました。");});
 button("export","受信JSONを保存",async s=>{
  reset();const patch=await s.exportReflectedPatch();current(s);
  if(!patch.records.length){msg("追加取り込み用の受信記録はありません。");return;}
  // Adapter must save synchronously after this session check; no implicit import.
  savePatch(JSON.stringify(patch,null,2));msg("追加取り込み用JSONを出力しました。元の記録は変更していません。");
 });
 function invalidate(){observed=getSession();reset();msg("同期状態が変わりました。状態を確認してください。");controls();}
 controls();msg("同期は任意です。状態を確認してください。");
 return {invalidate,dispose(){disposed=true;reset();root.replaceChildren();}};
}
