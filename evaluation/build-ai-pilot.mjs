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
// Purpose-first navigation, confined to the history workspace.
const extract=(pattern)=>{const match=html.match(pattern);if(!match)throw Error("purpose layout boundary");replaceOnce(match[0],"");return match[0];};
const draftButton=extract(/<button id="aiDraftToggle"[^>]*>[^<]*<\/button>/);
const nextButton=extract(/<button id="aiNextToggle"[^>]*>[^<]*<\/button>/);
const analysisButton=extract(/<button id="aiExportToggle"[^>]*>[^<]*<\/button>/);
const draftPanel=extract(/<section id="aiDraftPanel"[\s\S]*?<\/section>/);
const nextPanel=extract(/<section id="aiNextPanel"[\s\S]*?<\/section>/);
const analysisPanel=extract(/<div id="aiExportPanel"[\s\S]*?<\/div>(?=<div id="restorePanel")/);
const card=(button,title,description,panel)=>'<article class="dash-card ai-purpose">'+button.replace(/>[^<]*<\/button>/,'><strong>'+title+'</strong><span>'+description+'</span></button>')+panel+'</article>';
replaceOnce('<section class="analysis-region" id="overview"','<section id="aiPurpose" class="analysis-region" aria-labelledby="aiPurposeHeading"><div class="analysis-section-head"><h3 id="aiPurposeHeading">AIを活用する</h3><small>必要なときだけ</small></div><p class="history-note">計測と集計はこのアプリで。会話の整理・振り返り・見積もりの相談は、ご自身のAIと行います。自動送信はありません。</p>'+card(draftButton,"過去の作業を記録する","AIとの会話から、記録忘れを補う。",draftPanel)+card(analysisButton,"自分の時間感覚を分析する","見積もりの癖を知り、改善策を相談する。",analysisPanel)+card(nextButton,"次の作業時間を相談する","作業の進め方と必要な時間を考える。",nextPanel)+'</section><section class="analysis-region" id="overview"');
replaceOnce('<button id="aiDraftGuide"','<div id="aiDraftEntry"><p class="history-note">① 依頼文をコピーし、作業について話したAIのチャットに貼ります。</p><button id="aiDraftGuide"');
replaceOnce('1. JSONを貼り付ける','② AIの回答をここに貼り付ける');
replaceOnce('2. 内容を確認</button>','内容を確認</button></div><button id="aiDraftEdit" type="button" hidden>入力を見直す</button>');
replaceOnce('3. 確認して保存','この内容で記録する');
replaceOnce('<h3>次の作業の入力案</h3>','<h3>次の作業の見積もりを考える</h3>');
replaceOnce('タイマーは自動開始しません。見積もりは自分で決めてください。','AIと作業の手順や時間について相談します。回答を取り込むと開始欄を準備できます。見積もりと開始は自分で決めます。');
replaceOnce('1. JSONを貼り付ける','AIの回答をここに貼り付ける');
replaceOnce('<h3>集計だけをAIに渡す</h3>','<h3>時間感覚の振り返り</h3>');
replaceOnce('集計内容を確認</button>','相談材料を確認</button><textarea id="aiConsultText" aria-label="AIへの相談文" readonly hidden rows="8"></textarea><button id="aiConsultCopy" type="button" disabled>相談文をコピー</button>');
replaceOnce('確認した集計を出力','集計JSONを保存（任意）');
replaceOnce('<h3>AIに渡す分析資料</h3>','<details class="detail"><summary>詳しい記録で分析する（任意）</summary><h3>詳細分析資料</h3>');
replaceOnce('<p id="aiStatus" role="status" class="history-note"></p></div>','<p id="aiStatus" role="status" class="history-note"></p></details></div>');
replaceOnce('<div class="history-actions"><button id="csv"','<details id="dataManagement" class="detail"><summary>バックアップ・データ管理</summary><div class="history-actions"><button id="csv"');
replaceOnce('>CSV出力</button>','>CSVで保存</button>');
replaceOnce('>JSON出力</button>','>バックアップを保存（JSON）</button>');
replaceOnce('>記録を取り込む</button>','>バックアップを復元</button>');
replaceOnce('<ul id="records">','</details><ul id="records">');
replaceOnce('</head>','<style>#aiPurpose .ai-purpose{margin:8px 0;min-width:0}#aiPurpose .ai-purpose>button{width:100%;text-align:left;display:grid;gap:4px;white-space:normal;min-height:60px;box-shadow:none;border:0;padding:10px 12px}#aiPurpose .ai-purpose>button strong{font-size:15px}#aiPurpose .ai-purpose>button span{font-size:12px;color:var(--muted);font-weight:400}#aiPurpose .record-edit{min-width:0;overflow-wrap:anywhere}#aiPurpose textarea,#aiPurpose input,#aiPurpose select{max-width:100%;min-width:0}#aiConsultText{width:100%;font:inherit;margin:8px 0;box-sizing:border-box}#aiPurpose button,#dataManagement button{white-space:normal;max-width:100%;overflow-wrap:anywhere}#historyPanel .log-name{min-width:0;overflow-wrap:anywhere}#historyPanel .log-card,#historyPanel .history-actions,#historyPanel .record-edit{min-width:0;max-width:100%}#historyPanel .log-times{min-width:0}#dataManagement{width:100%;min-width:0}</style></head>');
if(html.includes('key="time-estimate-checker.v1"')||html.includes('trialPrefix="time-estimate-checker.prediction-trial.v1."'))throw Error("live key");
writeFileSync(new URL("../tests/ai-pilot-generated.html",import.meta.url),html);
