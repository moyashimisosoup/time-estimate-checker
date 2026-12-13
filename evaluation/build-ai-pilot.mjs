// Generate a local-only evaluation copy from the actual app, never modify index.html.
import {readFileSync,writeFileSync} from "node:fs";
const source=readFileSync(new URL("../index.html",import.meta.url),"utf8");
let html=source;
function replaceOnce(a,b){if(html.split(a).length!==2)throw Error("unexpected source boundary");html=html.replace(a,b);}
replaceOnce('key="time-estimate-checker.v1"','key="tec-ai-ui-evaluation.v1"');
replaceOnce('writerLockName="time-estimate-checker.v1.writer"','writerLockName="tec-ai-ui-evaluation.v1.writer"');
replaceOnce('trialPrefix="time-estimate-checker.prediction-trial.v1."','trialPrefix="tec-ai-ui-evaluation.prediction-trial.v1."');
replaceOnce('<button id="retroToggle"','<button id="aiDraftToggle" type="button" aria-expanded="false" aria-controls="aiDraftPanel">AI入力案を取り込む</button><button id="retroToggle"');
replaceOnce('<div id="retroPanel"',`<section id="aiDraftPanel" class="record-edit" hidden>
<h3>AI入力案（隔離試作）</h3><p class="history-note">合成データだけでお試しください。外部通信は行いません。</p>
<button id="aiDraftGuide" type="button">AIへの指示文をコピー</button>
<label for="aiDraftInput">1. JSONを貼り付ける</label>
<textarea id="aiDraftInput" rows="6" maxlength="65536" autocorrect="off" autocapitalize="off" spellcheck="false" style="width:100%;box-sizing:border-box;font:inherit"></textarea>
<button id="aiDraftPreview" type="button">2. 内容を確認</button>
<div id="aiDraftReview" hidden><h3>記録する内容</h3><pre id="aiDraftDetails" style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit"></pre><p class="history-note">事後記録です。見積もり精度の分析には含まれません。</p><button id="aiDraftConfirm" class="primary" type="button" disabled>3. 確認して保存</button></div>
<button id="aiDraftCancel" type="button">取り消す</button><p id="aiDraftStatus" role="status" class="history-note"></p></section><div id="retroPanel"`);
replaceOnce('</script></body></html>','</script><script type="module" src="../evaluation/ai-pilot-ui.mjs"></script></body></html>');
replaceOnce('試作 v0.6.4 · このブラウザに保存 · 同期なし','AI入力隔離試作 · 合成データ専用 · 同期なし');
replaceOnce('return C.archivePlan(payload,state,data.trials);','const plan=C.archivePlan(payload,state,data.trials);return {...plan,...globalThis.aiReceiptPlan(payload,state,plan)};');
replaceOnce('+"件・競合 "+plan.trialConflict+"件";','+"件・競合 "+plan.trialConflict+"件。AI入力保存情報：追加 "+plan.receiptAdd.length+"件・同一 "+plan.receiptDuplicate+"件・競合 "+plan.receiptConflict+"件";');
replaceOnce('plan.add.length+plan.trialAdd.length===0','plan.add.length+plan.trialAdd.length+plan.receiptAdd.length===0');
replaceOnce('if(!plan.add.length&&!plan.trialAdd.length)','if(!plan.add.length&&!plan.trialAdd.length&&!plan.receiptAdd.length)');
replaceOnce('if(save({...state,records:[...state.records,...plan.add],','if(save({...state,aiDraftReceipts:plan.receipts,records:[...state.records,...plan.add],');
replaceOnce('+"件を追加しました。競合・同一記録は変更していません。";','+"件、AI入力保存情報 "+plan.receiptAdd.length+"件を追加しました。競合・同一記録は変更していません。";');
replaceOnce('<p id="aiDraftStatus" role="status" class="history-note"></p>','<p id="aiDraftStatus" role="status" class="history-note"></p><p id="aiReceiptSummary" class="history-note"></p>');
replaceOnce('<div id="aiExportPanel" class="record-edit ai-export" hidden>','<div id="aiExportPanel" class="record-edit ai-export" hidden><section><h3>集計だけをAIに渡す</h3><p class="history-note">作業名・個別記録・正確な日時は含めません。少数の記録は集計を抑止します。匿名性を保証するものではありません。</p><label for="aiAggregatePeriod">期間</label><select id="aiAggregatePeriod"><option value="7">7日間</option><option value="30" selected>30日間</option><option value="90">90日間</option></select><button id="aiAggregatePreview" type="button">集計内容を確認</button><pre id="aiAggregateDetails" hidden style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit"></pre><button id="aiAggregateDownload" type="button" disabled>確認した集計を出力</button><p id="aiAggregateStatus" role="status" class="history-note"></p></section>');
replaceOnce('<button id="retroToggle"','<button id="aiNextToggle" type="button" aria-expanded="false" aria-controls="aiNextPanel">AIと相談した次の作業</button><button id="retroToggle"');
replaceOnce('<section id="aiDraftPanel"',`<section id="aiNextPanel" class="record-edit" hidden>
<h3>次の作業の入力案</h3><p class="history-note">タイマーは自動開始しません。見積もりは自分で決めてください。</p>
<button id="aiNextGuide" type="button">AIへの指示文をコピー</button>
<label for="aiNextInput">1. JSONを貼り付ける</label><textarea id="aiNextInput" rows="5" maxlength="65536" autocorrect="off" autocapitalize="off" spellcheck="false" style="width:100%;box-sizing:border-box;font:inherit"></textarea>
<button id="aiNextPreview" type="button">2. 入力案を確認</button>
<div id="aiNextReview" hidden><p id="aiNextSuggestion" class="history-note"></p><label for="aiNextTitle">作業名（任意）</label><input id="aiNextTitle" maxlength="200"><label for="aiNextMinutes">自分で決めた見積もり（分・任意）</label><input id="aiNextMinutes" type="number" min="1" max="10080" step="1" inputmode="numeric"><p class="history-note">現在の開始欄を置き換えます。開始は通常画面で行います。</p><button id="aiNextApply" type="button" disabled>3. 開始欄に反映</button></div>
<button id="aiNextCancel" type="button">取り消す</button><p id="aiNextStatus" role="status" class="history-note"></p></section><section id="aiDraftPanel"`);
replaceOnce('<pre id="aiAggregateDetails" hidden','<dl id="aiAggregateHuman" hidden class="history-note"></dl><details id="aiAggregateRaw" hidden><summary>実際に出力するJSON</summary><pre id="aiAggregateDetails" hidden');
replaceOnce('</pre><button id="aiAggregateDownload"','</pre></details><button id="aiAggregateDownload"');
if(html.includes('key="time-estimate-checker.v1"')||html.includes('trialPrefix="time-estimate-checker.prediction-trial.v1."'))throw Error("live key");
writeFileSync(new URL("../tests/ai-pilot-generated.html",import.meta.url),html);
