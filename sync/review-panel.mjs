import {fixturePatch,isOwnerFixtureRecord,isOwnerFixtureId} from "./owner-pilot-fixture.mjs";
// Guided owner trial: choose a direction, then only the button for the current step is shown.
const icon=d=>'<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const GUIDE={send:["送る","この端末の記録をサーバーへ",["送る記録を選ぶ","送信待ちに入れる","サーバーへ送る"]],receive:["受け取る","ほかの端末の記録をここへ",["サーバーから受け取る","届いた記録を確かめる","この端末に追加する"]]};
const CONFIRM={fixture:"この端末に用意する",migration:"送信待ちに入れる",reflection:"内容を確かめた","direct-import":"この端末に追加する"};
const guideStyle=`.sync-guide{border-top:1px solid var(--line);margin-top:16px;padding-top:16px;display:grid;gap:14px}.sync-guide [hidden]{display:none!important}.sync-guide h3{margin:0;font-size:16px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.sync-guide .tag{font-size:12px;font-weight:600;color:var(--muted);border:1px dashed var(--muted);border-radius:99px;padding:2px 9px}
.sync-map{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px;text-align:center;font-size:12px;color:var(--muted)}.sync-map>span{display:grid;justify-items:center;gap:3px;min-width:64px}.sync-wire{position:relative;border-top:2px dashed var(--line);height:0}.sync-wire b{position:absolute;left:50%;top:0;transform:translate(-50%,-50%);white-space:nowrap;background:var(--card);border:1px solid var(--line);border-radius:99px;padding:3px 11px;font-weight:600}.sync-wire[data-some] b{background:var(--accent);border-color:var(--accent);color:var(--card)}
.sync-roles{display:grid;grid-template-columns:1fr 1fr;gap:8px}.sync-roles button{border-radius:18px;padding:12px 8px;display:grid;justify-items:center;gap:3px;font-weight:650;font-size:16px;color:var(--ink);background:var(--card)}.sync-roles small{font-size:11px;font-weight:450;color:var(--muted);line-height:1.4}.sync-roles button[aria-pressed=true]{border:2px solid var(--accent);background:var(--soft)}
.sync-steps{list-style:none;margin:0;padding:0}.sync-steps>li{display:grid;grid-template-columns:28px 1fr;gap:0 11px;border:0;padding:0 0 14px;position:relative}.sync-steps>li:not(:last-child):before{content:"";position:absolute;left:13px;top:28px;bottom:0;border-left:2px solid var(--line)}.sync-steps i{font-style:normal;font-size:13px;font-weight:650;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;border:2px solid var(--line);color:var(--muted);background:var(--card);box-sizing:border-box}.sync-steps b{line-height:28px;font-weight:500;color:var(--muted)}.sync-steps li[data-state=done] i{background:var(--soft);border-color:var(--accent);color:var(--accent)}.sync-steps li[data-state=now] i{background:var(--accent);border-color:var(--accent);color:var(--card)}.sync-steps li[data-state=now] b{color:var(--ink);font-weight:650}
.sync-now{grid-column:2;display:grid;gap:10px;padding-top:4px}.sync-guide [data-status]{margin:0;line-height:1.6;font-size:14px}.sync-act{display:flex;flex-wrap:wrap;gap:8px}.sync-act button{flex:1 1 auto}.sync-act .primary{min-height:50px;font-weight:650}.sync-act .quiet{flex:0 0 auto;background:none;border-color:transparent;box-shadow:none;color:var(--muted)}.sync-end{background:var(--soft);border-radius:16px;padding:12px 14px}.sync-more .sync-act{margin-top:8px}.sync-more button{font-size:13px}`;
// Evaluation UI only. No provider, credentials, network or live-store writer here.
// The owner supplies a verified current session and a fresh local archive reader.
export function mountSyncReview(root,{getSession,readSource,savePatch,saveRecovery=null,applyServerVersion=null,previewImport=null,applyImport=null,ownerFixtureOnly=false}){
 if(!root||typeof getSession!=="function"||typeof readSource!=="function"||typeof savePatch!=="function")throw Error("review adapters required");
 root.innerHTML='<h2>同期の確認（評価用）</h2><p>元の記録は変更しません。同期は任意です。送信と受信の確認は別々に行います。</p><p data-status role="status" aria-live="polite"></p><div data-actions></div><div data-revisions></div>';
 if(ownerFixtureOnly){
  root.innerHTML='<div class="sync-guide"><h3>記録を同期する <span class="tag">試験：架空記録だけ</span></h3><div class="sync-map"><span>'+icon('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>')+'この端末</span><div class="sync-wire"><b data-wait>送信待ち 0件</b></div><span>'+icon('<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 11.1a3.8 3.8 0 0 1-.6 7.4z"/>')+'サーバー</span></div><div class="sync-roles" role="group" aria-label="すること"></div><ol class="sync-steps" hidden></ol><div data-rest><p data-status role="status" aria-live="polite"></p></div><details class="detail sync-more"><summary>試験と確認の道具</summary><div class="sync-act" data-tools></div></details><div data-actions hidden></div><div data-revisions></div></div>';
  const style=root.ownerDocument.createElement("style");style.textContent=guideStyle;root.prepend(style);
 }
 const status=root.querySelector("[data-status]"),actions=root.querySelector("[data-actions]");
 const buttons={},revisions=root.querySelector("[data-revisions]");
 let review=null,busy=false,disposed=false,observed=null;
 let role=null,step=0,phase="act"; // guided trial only: act, confirm or done
 function button(key,label,fn){
  const b=root.ownerDocument.createElement("button");b.type="button";b.textContent=label;b.dataset.action=key;actions.append(b);buttons[key]=b;
  b.addEventListener("click",()=>run(fn));return b;
 }
 function reset(){review=null;revisions.replaceChildren();}
 function conflictChoice(){const input=revisions.querySelector("input[data-conflict]:checked");return input?{recordId:input.dataset.conflict,choice:input.value}:null;}
 function selected(){return Array.from(revisions.querySelectorAll("input:checked"),x=>x.value);}
 function controls(){
  const s=getSession();if(s!==observed){observed=s;reset();}
  for(const b of Object.values(buttons))b.disabled=disposed||busy||!s;
  buttons.confirm.disabled=disposed||busy||!s||!review||(["direct-import","fixture"].includes(review.kind)&&!review.added&&!review.predictions)||(review.kind==="revision"&&selected().length===0)||((review.kind==="conflict"||review.kind==="adoption")&&!conflictChoice());
  if(buttons.adoption)buttons.adoption.disabled=disposed||busy||!s||typeof applyServerVersion!=="function";
  if(buttons.recovery)buttons.recovery.disabled=disposed||busy||!s||typeof saveRecovery!=="function";
  for(const input of revisions.querySelectorAll("input"))input.disabled=disposed||busy||!s||input.dataset.unavailable==="true";
  buttons.cancel.disabled=disposed||busy||!review;
  buttons.refresh.disabled=disposed||busy;
  draw();
 }
 function current(s){if(disposed||getSession()!==s)throw Error("account changed");}
 function msg(s){if(!disposed)status.textContent=s;}
 // With a chosen direction, move to a step and explain it in one sentence. Nothing is sent or saved here.
 function go(n,how,text){if(!role)return;step=n;phase=how;msg(text);}
 // A tool outside the steps abandons the current step, so no unusable button stays on screen.
 function leave(){if(ownerFixtureOnly){role=null;step=0;phase="act";}}
 function draw(){
  if(!ownerFixtureOnly||disposed)return;
  const doc=root.ownerDocument,q=s=>root.querySelector(s),had=root.contains(doc.activeElement),list=q(".sync-steps"),rest=q("[data-rest]"),idle=q("[data-actions]");
  for(const b of root.querySelectorAll("[data-role]")){b.setAttribute("aria-pressed",String(b.dataset.role===role));b.disabled=busy||!getSession();}
  const tools=q("[data-tools]");
  for(const [k,b] of Object.entries(buttons)){(["refresh","fixture-conflictA","export"].includes(k)?tools:idle).append(b);b.classList.remove("primary","quiet");}
  rest.append(status);rest.classList.toggle("sync-end",phase==="done"&&!!role);list.replaceChildren();list.hidden=!role;
  buttons.confirm.textContent=CONFIRM[review?.kind]??"確認して確定";buttons.sync.textContent=role==="send"?"サーバーへ送る":role==="receive"?"サーバーから受け取る":"同期を実行";
  if(!role)return;
  GUIDE[role][2].forEach((name,i)=>{
   const li=doc.createElement("li"),mark=doc.createElement("i"),title=doc.createElement("b"),state=phase==="done"||i+1<step?"done":i+1===step?"now":"later";
   li.dataset.state=state;mark.textContent=state==="done"?"✓":String(i+1);title.textContent=name;li.append(mark,title);
   if(state==="now"){
    li.setAttribute("aria-current","step");const now=doc.createElement("div"),act=doc.createElement("div");now.className="sync-now";act.className="sync-act";
    const keys=phase==="confirm"?["confirm","cancel"]:role==="send"&&step===1?["fixture-A","fixture-B"]:["sync"];
    for(const k of keys){buttons[k].classList.add(k==="cancel"?"quiet":"primary");act.append(buttons[k]);}
    now.append(status,act);li.append(now);
   }
   list.append(li);
  });
  if(had&&!root.contains(doc.activeElement)||had&&doc.activeElement===doc.body)list.querySelector("button:not(:disabled)")?.focus({preventScroll:true});
 }
 async function waiting(s){
  if(!ownerFixtureOnly||!s)return;
  try{const p=await s.status();current(s);root.querySelector("[data-wait]").textContent="送信待ち "+p.pending+"件";root.querySelector(".sync-wire").toggleAttribute("data-some",p.pending>0);}catch{}
 }
 async function choose(s,name){
  role=name;reset();current(s);
  if(name==="receive"){go(1,"act","サーバーにある記録を取りにいきます。この端末の記録はまだ変わりません。");return;}
  const p=await s.status();current(s);
  if(p.pending)go(3,"act","前回の送信待ちが "+p.pending+"件あります。続きから送れます。");
  else go(1,"act","1台目では A、2台目では B を選んでください。");
 }
 async function run(fn){
  if(busy||disposed)return;
  const s=getSession();if(s!==observed){observed=s;reset();}
  busy=true;controls();
  try{await fn(s);current(s);await waiting(s);}
  catch{reset();if(role){step=1;phase="act";}msg("操作を完了できませんでした。アカウントや保存状態を確認し、"+(role?"手順1からやり直してください。":"もう一度プレビューしてください。"));}
  finally{busy=false;controls();}
 }
 async function source(s){current(s);const data=await readSource();current(s);return structuredClone(data);}
 async function outboundSource(s){const data=await source(s);if(!ownerFixtureOnly)return data;const records=data.records.filter(r=>isOwnerFixtureId(r?.id));if(records.length>2||new Set(records.map(r=>r.id)).size!==records.length||!records.every(isOwnerFixtureRecord))throw Error("only exact synthetic fixture may be sent");return {schema_version:1,active:null,records,predictionTrials:[]};}
 async function refresh(s){reset();if(!s){msg("同期は未接続です。通常の計測はそのまま使えます。");return;}const p=await s.status();current(s);msg("未送信 "+p.pending+"件・競合 "+p.conflicts+"件・確認済み "+p.acknowledged+"件");return p;}
 button("refresh","状態を確認",async s=>{leave();await refresh(s);});
 // Fixed synthetic records only, through the same additive import as any other file.
 if(ownerFixtureOnly&&typeof previewImport==="function"&&typeof applyImport==="function")for(const [variant,label] of [["A","架空記録 A"],["B","架空記録 B"],["conflictA","内容が違うAを用意（競合の試験）"]])button("fixture-"+variant,label,async s=>{
  reset();const p=await previewImport(fixturePatch(variant));current(s);
  review={kind:"fixture",session:s,variant,expected:p.expected,added:p.added,predictions:p.predictions};
  msg("架空記録：追加 "+p.added+"件・同一 "+p.duplicate+"件・競合（変更しない） "+p.conflicts+"件。"+(p.added?"確認して確定すると、この端末に追加します。送信はしません。":"追加するものはありません。"));
  if(variant==="conflictA"){if(p.added){role="send";go(1,"confirm","内容が違うAを、この端末に用意します。まだ送りません。");}else leave();return;}
  if(p.added)go(1,"confirm","架空記録 "+variant+" をこの端末に1件用意します。まだ送りません。");
  else if(role&&p.duplicate)await stageNext(s,"架空記録 "+variant+" は、この端末にあります。");
  else go(1,"act","この端末には内容の違う "+variant+" があります。上書きはしません。");
 });
 async function migrationPreview(s){
  reset();const p=await s.previewMigration(await outboundSource(s));current(s);
  review={kind:"migration",session:s,confirmation:p.confirmation};
  msg("送信待ちに追加 "+p.queued+"件・同一 "+p.unchanged+"件・保留 "+p.deferred.length+"件・競合等 "+p.blocked.length+"件。確定しても、同期を実行するまで送信しません。");
  return p;
 }
 button("migration","この端末の記録を確認",migrationPreview);
 async function stageNext(s,lead){
  if(!role)return;
  const p=await migrationPreview(s);
  if(p.queued)go(2,"confirm",lead+"送信待ちに入れるのは "+p.queued+"件だけです。もとからある記録は含みません。");
  else{const q=await s.status();current(s);reset();q.pending?go(3,"act",lead+"送信待ちは "+q.pending+"件です。"):go(3,"done",lead+"サーバーへの送信も済んでいます。");}
 }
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
   if(role)step=role==="send"?3:1,phase="act";
   msg(/failed: 40[13]$/.test(e?.message)?"このログインでは同期できません。ログアウトして、ログインし直してください。未送信 "+p.pending+"件はこの端末に残っています。":"同期を終えられませんでした。未送信 "+p.pending+"件はこの端末に残っています。通信を確認して、もう一度「"+buttons.sync.textContent+"」を押してください。同じ記録が二重に登録されることはありません。");
   return;
  }
  current(s);const p=await refresh(s);
  if(role==="send")go(3,"done",p.conflicts?"競合 "+p.conflicts+"件。サーバーの記録を残しました。この端末の記録も変わっていません。":"送信しました。未送信 "+p.pending+"件・確認済み "+p.acknowledged+"件。次は、もう1台の端末で「受け取る」を選んでください。");
  else if(role==="receive")await receiveNext(s);
 });
 async function reflectionPreview(s){
  reset();const existing=await s.reflectedArchive();current(s);
  const initialize=!existing, data=initialize?(ownerFixtureOnly?{schema_version:1,active:null,records:[],predictionTrials:[]}:await source(s)):undefined;
  const p=await s.previewReflection(data);current(s);
  review={kind:"reflection",session:s,confirmation:p.confirmation,initialize};
  msg("受信記録の追加候補 "+p.added+"件・予測 "+p.predictionsAdded+"件・保留 "+p.blocked.length+"件・出力可能 "+p.exportable+"件。確定しても元の計測記録は変更しません。");
  return {...p,existing:!!existing};
 }
 button("reflection","受信記録を確認",reflectionPreview);
 async function receiveNext(s){
  const p=await reflectionPreview(s);
  if(p.added||p.predictionsAdded)go(2,"confirm","サーバーから "+p.added+"件を受け取りました。この端末から送った記録も含みます。実際に増える件数は、次の手順で確かめます。");
  else if(p.existing)await importNext(s);
  else{reset();go(3,"done","サーバーに記録はありません。");}
 }
 if(typeof previewImport==="function"&&typeof applyImport==="function")button("direct-import","受信記録をこの端末に追加",importPreview);
 async function importPreview(s){
  reset();const patch=await s.exportReflectedPatch();current(s);
  if(!patch.records.length){msg("追加候補の受信記録はありません。");return;}
  const p=await previewImport(patch);current(s);
  review={kind:"direct-import",session:s,patch:JSON.stringify(patch),expected:p.expected,added:p.added,predictions:p.predictions};
  msg("追加 "+p.added+"件・予測 "+p.predictions+"件・同一 "+p.duplicate+"件・競合（変更しない） "+p.conflicts+"件。確認して確定すると端末に追加します。");
  return p;
 }
 async function importNext(s){
  if(!role||typeof previewImport!=="function"||typeof applyImport!=="function")return;
  const p=await importPreview(s);
  if(p?.added||p?.predictions)go(3,"confirm","この端末に "+p.added+"件を追加します。もとの記録と計測中のタイマーは変わりません。");
  else{reset();go(3,"done",p?.conflicts?"競合 "+p.conflicts+"件。この端末の記録を残しました。":"追加 0件。この端末にはすべてそろっています。");}
 }
 button("confirm","確認して確定",async s=>{
  const p=review,choices=selected(),conflict=conflictChoice();reset();if(!p||p.session!==s)throw Error("review required");
  if(ownerFixtureOnly&&!["migration","reflection","direct-import","fixture"].includes(p.kind))throw Error("owner pilot is additive only");
  if(p.kind==="fixture"){
   const result=await applyImport(fixturePatch(p.variant),p.expected,()=>current(s));current(s);
   msg("架空記録 "+result.added+"件をこの端末に追加しました。まだ送信していません。");
   await stageNext(s,"用意できました。");
  }else if(p.kind==="direct-import"){
   const patch=await s.exportReflectedPatch();current(s);
   if(JSON.stringify(patch)!==p.patch||typeof applyImport!=="function")throw Error("received archive changed");
   const result=await applyImport(patch,p.expected,()=>current(s));current(s);
   msg(result.added+"件、予測 "+result.predictions+"件をこの端末に追加しました。既存記録と計測中のタイマーは変更していません。");
   go(3,"done",result.added+"件をこの端末に追加しました。もとの記録と計測中のタイマーは変わっていません。");
  }else if(p.kind==="migration"){
   const data=await outboundSource(s);const r=await s.confirmMigration(data,p.confirmation);current(s);msg("送信待ち "+r.queued+"件を登録しました。まだ送信していません。");
   go(3,"act","送信待ちが "+r.queued+"件あります。押すとサーバーへ送ります。");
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
   const data=p.initialize?(ownerFixtureOnly?{schema_version:1,active:null,records:[],predictionTrials:[]}:await source(s)):undefined;const r=await s.confirmReflection(data,p.confirmation);current(s);msg("受信確認を保存しました。出力可能 "+r.exportable+"件。"+(typeof previewImport==="function"&&typeof applyImport==="function"?"受信記録をこの端末に追加できます。":"JSONを保存し、通常の記録取り込みで追加してください。"));
   await importNext(s);
  }
 });
 button("cancel","確認を取り消す",async s=>{reset();current(s);msg("確認を取り消しました。");if(role)await choose(s,role);});
 button("export","受信JSONを保存",async s=>{
  leave();reset();const patch=await s.exportReflectedPatch();current(s);
  if(!patch.records.length){msg("追加取り込み用の受信記録はありません。");return;}
  // Adapter must save synchronously after this session check; no implicit import.
  savePatch(JSON.stringify(patch,null,2));msg("追加取り込み用JSONを出力しました。元の記録は変更していません。");
 });
 if(ownerFixtureOnly)for(const [name,[label,note]] of Object.entries(GUIDE)){
  const b=root.ownerDocument.createElement("button"),small=root.ownerDocument.createElement("small");b.type="button";b.dataset.role=name;
  b.innerHTML=icon(name==="send"?'<path d="M12 19V5m-6 6 6-6 6 6"/>':'<path d="M12 5v14m-6-6 6 6 6-6"/>');b.append(label,small);small.textContent=note;
  b.addEventListener("click",()=>run(s=>choose(s,name)));root.querySelector(".sync-roles").append(b);
 }
 function invalidate(){observed=getSession();reset();role=null;step=0;phase="act";msg(ownerFixtureOnly?"ログイン状態が変わりました。「送る」か「受け取る」を選び直してください。送信待ちは残っています。":"同期状態が変わりました。状態を確認してください。");controls();}
 controls();msg(ownerFixtureOnly?"「送る」か「受け取る」を選んでください。":"同期は任意です。状態を確認してください。");
 if(ownerFixtureOnly)void waiting(getSession());
 return {invalidate,dispose(){disposed=true;reset();root.replaceChildren();}};
}
