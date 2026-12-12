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
<textarea id="aiDraftInput" rows="6" maxlength="65536" style="width:100%;box-sizing:border-box;font:inherit"></textarea>
<button id="aiDraftPreview" type="button">2. 内容を確認</button>
<div id="aiDraftReview" hidden><h3>記録する内容</h3><pre id="aiDraftDetails" style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit"></pre><p class="history-note">事後記録です。見積もり精度の分析には含まれません。</p><button id="aiDraftConfirm" class="primary" type="button" disabled>3. 確認して保存</button></div>
<button id="aiDraftCancel" type="button">取り消す</button><p id="aiDraftStatus" role="status" class="history-note"></p></section><div id="retroPanel"`);
replaceOnce('</script></body></html>','</script><script type="module" src="../evaluation/ai-pilot-ui.mjs"></script></body></html>');
replaceOnce('試作 v0.6.4 · このブラウザに保存 · 同期なし','AI入力隔離試作 · 合成データ専用 · 同期なし');
if(html.includes('key="time-estimate-checker.v1"')||html.includes('trialPrefix="time-estimate-checker.prediction-trial.v1."'))throw Error("live key");
writeFileSync(new URL("../tests/ai-pilot-generated.html",import.meta.url),html);
