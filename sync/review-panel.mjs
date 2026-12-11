// Evaluation UI only. No provider, credentials, network or live-store writer here.
// The owner supplies a verified current session and a fresh local archive reader.
export function mountSyncReview(root,{getSession,readSource,savePatch}){
 if(!root||typeof getSession!=="function"||typeof readSource!=="function"||typeof savePatch!=="function")throw Error("review adapters required");
 root.innerHTML='<h2>同期の確認（評価用）</h2><p>元の記録は変更しません。同期は任意です。送信と受信の確認は別々に行います。</p><p data-status role="status" aria-live="polite"></p><div data-actions></div>';
 const status=root.querySelector("[data-status]"),actions=root.querySelector("[data-actions]");
 const buttons={};
 let review=null,busy=false,disposed=false,observed=null;
 function button(key,label,fn){
  const b=root.ownerDocument.createElement("button");b.type="button";b.textContent=label;b.dataset.action=key;actions.append(b);buttons[key]=b;
  b.addEventListener("click",()=>run(fn));return b;
 }
 function reset(){review=null;}
 function controls(){
  const s=getSession();if(s!==observed){observed=s;reset();}
  for(const b of Object.values(buttons))b.disabled=disposed||busy||!s;
  buttons.confirm.disabled=disposed||busy||!s||!review;
  buttons.cancel.disabled=disposed||busy||!review;
  buttons.refresh.disabled=disposed||busy;
 }
 function current(s){if(disposed||getSession()!==s)throw Error("account changed");}
 function msg(s){if(!disposed)status.textContent=s;}
 async function run(fn){
  if(busy||disposed)return;
  const s=getSession();if(s!==observed){observed=s;reset();}
  busy=true;controls();
  try{await fn(s);current(s);}
  catch{reset();msg("操作を完了できませんでした。アカウントや保存状態を確認し、もう一度プレビューしてください。");}
  finally{busy=false;controls();}
 }
 async function source(s){current(s);const data=await readSource();current(s);return structuredClone(data);}
 async function refresh(s){reset();if(!s){msg("同期は未接続です。通常の計測はそのまま使えます。");return;}const p=await s.status();current(s);msg("未送信 "+p.pending+"件・競合 "+p.conflicts+"件・確認済み "+p.acknowledged+"件");}
 button("refresh","状態を確認",refresh);
 button("migration","この端末の記録を確認",async s=>{
  reset();const p=await s.previewMigration(await source(s));current(s);
  review={kind:"migration",session:s,confirmation:p.confirmation};
  msg("送信待ちに追加 "+p.queued+"件・同一 "+p.unchanged+"件・保留 "+p.deferred.length+"件・競合等 "+p.blocked.length+"件。確定しても、同期を実行するまで送信しません。");
 });
 button("sync","同期を実行",async s=>{reset();current(s);await s.sync();current(s);await refresh(s);});
 button("reflection","受信記録を確認",async s=>{
  reset();const existing=await s.reflectedArchive();current(s);
  const initialize=!existing, data=initialize?await source(s):undefined;
  const p=await s.previewReflection(data);current(s);
  review={kind:"reflection",session:s,confirmation:p.confirmation,initialize};
  msg("受信記録の追加候補 "+p.added+"件・予測 "+p.predictionsAdded+"件・保留 "+p.blocked.length+"件・出力可能 "+p.exportable+"件。確定しても元の計測記録は変更しません。");
 });
 button("confirm","確認して確定",async s=>{
  const p=review;reset();if(!p||p.session!==s)throw Error("review required");
  if(p.kind==="migration"){
   const data=await source(s);const r=await s.confirmMigration(data,p.confirmation);current(s);msg("送信待ち "+r.queued+"件を登録しました。まだ送信していません。");
  }else{
   const data=p.initialize?await source(s):undefined;const r=await s.confirmReflection(data,p.confirmation);current(s);msg("受信確認を保存しました。出力可能 "+r.exportable+"件。JSONを保存し、通常の記録取り込みで追加してください。");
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
