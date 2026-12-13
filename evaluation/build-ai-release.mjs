// Generate a self-contained release CANDIDATE; never overwrite the real index.html.
// Reuse the tested UI generator, then bundle its existing modules without external loads.
import "./build-ai-pilot.mjs";
import {readFileSync,writeFileSync} from "node:fs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
let html=read("../tests/ai-pilot-generated.html");
const rep=(s,a,b)=>{if(s.split(a).length!==2)throw Error("unexpected release boundary: "+a);return s.replace(a,b)};
const strip=s=>s.replace(/^import [^\n]+;\s*$/gm,"").replace(/^export (?=(const|function|async function|class) )/gm,"");
const wrap=(p,names)=>"const {"+names+"}=(()=>{\n"+strip(read(p))+"\nreturn {"+names+"};\n})();\n";
let ui=strip(read("./ai-pilot-ui.mjs"));
ui=rep(ui,'if(key!=="tec-ai-ui-evaluation.v1")throw Error("isolated app required");','if(!["tec-ai-ui-evaluation.v1","time-estimate-checker.v1"].includes(key))throw Error("unexpected app key");');
ui=rep(ui,'if(!coordinatedWriter)throw Error("lock");','if(!coordinatedWriter&&!isolatedDesktop){invalidate("このブラウザでは安全な保存に対応していません。通常の事後記録をご利用ください。");return;}');
ui=rep(ui,'if(pending!==ticket||input.value!==ticket.source||Date.now()>=ticket.expires)','if((!coordinatedWriter&&!isolatedDesktop)||pending!==ticket||input.value!==ticket.source||Date.now()>=ticket.expires)');
ui=rep(ui,'await navigator.clipboard.writeText("次の形式のJSONのみ出力。','await copyGuide("aiDraftGuideText","次の形式のJSONのみ出力。');
ui=rep(ui,'await navigator.clipboard.writeText("次の作業一件についてJSONだけを返してください。','await copyGuide("aiNextGuideText","次の作業一件についてJSONだけを返してください。');
ui=rep(ui,'status.textContent="コピーできませんでした。";','status.textContent="下の指示文を選択してコピーしてください。";');
ui=rep(ui,'$("aiNextStatus").textContent="コピーできませんでした。";','$("aiNextStatus").textContent="下の指示文を選択してコピーしてください。";');
const fallback=`async function copyGuide(id,text){
 const field=$(id);field.value=text;field.hidden=false;
 try{await navigator.clipboard.writeText(text);}catch(e){field.focus();field.select();throw e;}
}\n`;
const script="(()=>{\n"+wrap("./ai-bridge.mjs","contract,readDraftJSON,preparePreview,checkedInstant,analysisPreview,normalizeDraftPaste")+wrap("./ai-prospective.mjs","nextContract,nextPreview,aggregateLabels")+wrap("../sync/protocol.mjs","canonical")+wrap("./ai-receipt-plan.mjs","receiptPlan,checkedReceipts")+fallback+ui+"\n})();";
if(/<\/script/i.test(script)||/^\s*(import|export)\s/m.test(script))throw Error("inline script boundary");
html=rep(html,'<script type="module" src="../evaluation/ai-pilot-ui.mjs"></script>','<script id="aiBridgeBundle">'+script+'</script>');
html=rep(html,'AI入力案（隔離試作）','AIから事後記録を取り込む');
html=rep(html,'合成データだけでお試しください。外部通信は行いません。','AIが作った入力案を確認してから保存します。外部通信は行いません。');
html=rep(html,'AI入力隔離試作 · 合成データ専用 · 同期なし','v0.6.5候補 · この端末に保存 · 同期なし');
for(const [button,id] of [["aiDraftGuide","aiDraftGuideText"],["aiNextGuide","aiNextGuideText"]]){
 const tag='<button id="'+button+'" type="button">AIへの指示文をコピー</button>';
 html=rep(html,tag,tag+'<textarea id="'+id+'" aria-label="コピー用のAI指示文" readonly hidden rows="6" style="width:100%;box-sizing:border-box;font:inherit"></textarea>');
}
// Carry provenance through manual transfer; block update while draft is open.
html=rep(html,'const patch={schema_version:1,active:null,records:source.records,predictionTrials:trials};','const patch={schema_version:1,active:null,records:source.records,predictionTrials:trials,aiDraftReceipts:globalThis.aiReceiptPlan(source,{records:[]},{add:source.records,sameIds:[]}).receiptAdd};');
html=rep(html,'if(!$("retroPanel").hidden||','if(!$("aiDraftPanel").hidden||!$("aiNextPanel").hidden||!$("retroPanel").hidden||');
html=rep(html,'const backup=JSON.stringify(snapshot,null,2);','globalThis.aiReceiptPlan(snapshot,{records:[]},{add:snapshot.records,sameIds:[]});const backup=JSON.stringify(snapshot,null,2);');
const form=html.match(/<form id="form"[\s\S]*?<\/form>/)?.[0],base=read("../index.html").match(/<form id="form"[\s\S]*?<\/form>/)?.[0];
if(!form||form!==base)throw Error("initial form changed");
if(/<script[^>]+\bsrc\s*=/i.test(html))throw Error("external script not permitted");
writeFileSync(new URL("../tests/ai-release-isolated.html",import.meta.url),html);
for(const [a,b] of [['key="tec-ai-ui-evaluation.v1"','key="time-estimate-checker.v1"'],['writerLockName="tec-ai-ui-evaluation.v1.writer"','writerLockName="time-estimate-checker.v1.writer"'],['trialPrefix="tec-ai-ui-evaluation.prediction-trial.v1."','trialPrefix="time-estimate-checker.prediction-trial.v1."']])html=rep(html,a,b);
writeFileSync(new URL("../tests/ai-release-generated.html",import.meta.url),html);
console.log("Self-contained isolated and production-key candidates generated; original index.html untouched.");
