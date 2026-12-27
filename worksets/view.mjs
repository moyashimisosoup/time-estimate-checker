import * as W from './model.mjs';
// A reusable view, deliberately without access to the timer store.
// W3 supplies a writer-locked adapter and selection/return callback.
export function mountWorksets(root,adapter){
 const el=(tag,txt,attrs={})=>{const n=document.createElement(tag);if(txt!==null)n.textContent=txt;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
 const button=(txt,fn,attrs={})=>{const b=el('button',txt,{type:'button',...attrs});b.disabled=busy;b.onclick=()=>{if(!busy&&!disposed)fn();};return b;};
 const add=(p,...xs)=>{p.append(...xs);return p;};
 const freshDraft=()=>({title:'',paste:'',header:false,mode:'text',json:'',template:false});
 let snapshot,selected=null,preview=null,draft=freshDraft(),screen='list',busy=false,disposed=false;
 const status=el('p','',{role:'status',class:'ws-message','aria-live':'polite'});
 const body=el('div',null);
 root.replaceChildren(body,status);
 function message(s=''){status.textContent=s;}
 const state=()=>snapshot.state;
 function getSet(){return state().sets.find(s=>s.id===selected);}
 async function refresh(){snapshot=await adapter.read();W.validate(snapshot.state);}
 function show(which){screen=which;render();}
 async function action(fn){
  if(busy||disposed)return;busy=true;message();render();
  try{await fn();}catch(e){message(e?.message||'操作できませんでした。');}
  finally{busy=false;if(!disposed)render();}
 }
 // The text is selected first, so it can still be copied by hand where the clipboard is unavailable.
 async function copyFrom(area){area.focus();area.select();try{await navigator.clipboard.writeText(area.value);if(!disposed)message('コピーしました。');}catch{if(!disposed)message('選択しました。コピーの操作をしてください。');}}
 function labelled(label,input){return add(el('label',null),el('span',label),input);}
 function render(){
  if(disposed||!snapshot)return;body.replaceChildren();
  const head=el('div',null,{class:'ws-head'});
  if(screen!=='list')head.append(button('‹ 一覧',()=>{preview=null;show('list')}));
  head.append(el('h1',screen==='list'?'作業セット':screen==='import'?'作業を取り込む':screen==='preview'?'取り込み内容の確認':getSet()?.title||'作業セット'));
  body.append(head);
  if(screen==='list'){
   body.append(button('＋ 作業セットを作る',()=>{draft=freshDraft();preview=null;show('import')},{class:'ws-primary',id:'ws-new'}));
   if(!state().sets.length)body.append(el('p','作業を1行ずつ貼り付けて、順番に計測できます。',{class:'ws-muted'}));
   for(const s of state().sets){const summary=W.summarize(state(),snapshot.timer,s.id);
    body.append(button(s.title+'　'+summary.done+'/'+summary.total+'件',()=>{selected=s.id;show('set')},{class:'ws-set','data-set':s.id}));}
  }else if(screen==='import'){
   body.append(button('文字・Excel',()=>{draft.mode='text';message();render();},{id:'ws-mode-text','aria-pressed':String(draft.mode==='text')}),button('AI用JSON',()=>{draft.mode='json';message();render();},{id:'ws-mode-json','aria-pressed':String(draft.mode==='json')}));
   if(draft.mode==='json'){
    const details=el('details',null),prompt=el('textarea',null,{id:'ws-ai-prompt',readonly:'',rows:'7','aria-label':'AIへの依頼文'});prompt.value=W.AI_WORKSET_PROMPT;
    details.append(el('summary','自分のAIに渡す依頼文'),prompt,button('依頼文をコピー',()=>copyFrom(prompt),{id:'ws-prompt-select'}),el('p','必要な情報だけを自分でAIへ渡してください。アプリから送信はしません。',{class:'ws-muted'}));
    const json=el('textarea',null,{id:'ws-json',rows:'8',maxlength:String(W.LIMITS.input),placeholder:'{"kind":"tec.work-set", ...}'});json.value=draft.json;json.oninput=()=>draft.json=json.value;
    const file=el('input',null,{id:'ws-json-file',type:'file',accept:'.json,application/json'});
    file.onchange=async()=>{
     const selectedFile=file.files?.[0],original=draft,originalJson=draft.json;
     if(!selectedFile)return;
     try{
      if(selectedFile.size>W.LIMITS.input)throw Error('JSONは300KB以内で入力してください。');
      const value=await selectedFile.text();
      if(disposed||screen!=='import'||draft!==original||draft.mode!=='json'||draft.json!==originalJson||!json.isConnected)return;
      draft.json=value;json.value=value;message();
     }catch(e){if(!disposed&&screen==='import'&&draft===original&&json.isConnected)message(e.message);}
    };
    body.append(details,labelled('AIから受け取ったJSON',json),labelled('またはJSONファイル',file));
   }else{
   const title=el('input',null,{id:'ws-title',maxlength:'200',placeholder:'例：文書確認'});title.value=draft.title;title.oninput=()=>draft.title=title.value;
   const paste=el('textarea',null,{id:'ws-paste',rows:'7',maxlength:String(W.LIMITS.input),placeholder:'準備\t5\n確認\t10\n集計'});paste.value=draft.paste;paste.oninput=()=>draft.paste=paste.value;
   const header=el('input',null,{id:'ws-header',type:'checkbox'});header.checked=draft.header;header.onchange=()=>draft.header=header.checked;
   body.append(labelled('セット名',title),labelled('1行に1つの作業名（Excelの「作業名・時間」の2列も貼れます）',paste),add(el('label',null,{class:'ws-check'}),header,el('span','先頭行を見出しとして除外')));
   }
   body.append(button('内容を確認',()=>{try{preview=draft.mode==='json'?W.parseAiWorkset(draft.json):W.parsePaste(draft.paste,{header:draft.header});previewRevision=state().revision;show('preview');}catch(e){message(e.message);}},{class:'ws-primary',id:'ws-preview'}));
  }else if(screen==='preview'){
   // Valid JSON proposals can be adjusted without editing JSON syntax.
   const editable=draft.mode==='json'&&!preview.errors.length;
   if(editable&&!preview.edits)preview.edits={title:preview.title,rows:preview.rows.map(r=>({title:r.title,minutes:r.estimateMinutes===null?'':String(r.estimateMinutes)}))};
   const getPlan=()=>{
    if(editable){try{return W.editProposal(preview.edits.title,preview.edits.rows);}catch{return null;}}
    return {...preview,title:draft.mode==='json'?preview.title:draft.title.trim()};
   };
   if(draft.mode==='json')body.append(el('p',draft.template==='measured'?'完了した作業には、前回の実績を分単位で入れています。次の見積もりとして確認し、必要なら直してください。':draft.template?'元の計画だけを複製します。計測履歴や完了・保留状態は引き継ぎません。':'AIなどが出した時間の案です。実測ではありません。確認して直してから作成してください。作成しても計測は始まりません。',{class:'ws-muted'}));
   const summary=el('p','',{id:'ws-preview-summary','aria-live':'polite'}),feedback=el('p','',{id:'ws-preview-validation',class:'ws-errors','aria-live':'polite'}),duplicateNote=el('p','同じ内容のセットがあります。別のセットとして作成できます。',{class:'ws-muted',id:'ws-duplicate'});
   if(editable){
    const name=el('input',null,{id:'ws-preview-title',maxlength:'200'});name.value=preview.edits.title;name.disabled=busy;name.oninput=()=>{preview.edits.title=name.value;update();};
    body.append(labelled('セット名',name));
   }else if(draft.mode==='json')body.append(el('p','セット名：'+preview.title));
   body.append(summary,feedback,duplicateNote);
   if(preview.errors.length){const errors=el('ul',null,{class:'ws-errors',id:'ws-errors'});for(const e of preview.errors)errors.append(el('li',(e.line?e.line+'行目：':'')+e.message));body.append(errors);}
   const list=el('ol',null,{class:'ws-rows',id:'ws-preview-rows'});
   if(editable){
    list.classList.add('ws-editable-preview');
    for(const [i,r] of preview.edits.rows.entries()){
     const title=el('input',null,{id:'ws-preview-task-'+i,maxlength:'200','aria-label':(i+1)+'件目の作業名'}),time=el('input',null,{id:'ws-preview-minutes-'+i,maxlength:'12',placeholder:'未設定','aria-label':(i+1)+'件目の見積もり（分、または1時間30分の形）'});
     title.value=r.title;time.value=r.minutes;title.disabled=time.disabled=busy;
     title.oninput=()=>{r.title=title.value;update();};time.oninput=()=>{r.minutes=time.value;update();};
     list.append(add(el('li',null),title,time));
    }
   }else for(const r of preview.rows)list.append(add(el('li',null),el('span',r.title),el('span',r.estimateMinutes===null?'未設定':r.estimateMinutes+'分',{class:'ws-muted'})));
   body.append(list,button(editable?'元のJSONを編集（ここでの変更は破棄）':'修正する',()=>{preview=null;show('import');},{id:'ws-edit'}));
   const confirm=button('この内容で作成',()=>{
    const plan=getPlan();if(!plan||plan.errors.length||!plan.title)return;
    return action(async()=>{
     await refresh();if(state().revision!==previewRevision){previewRevision=state().revision;message('内容が更新されました。もう一度確認してください。');return;}
     const id=adapter.id();const next=W.createSet(state(),{setId:id,title:plan.title,rows:plan.rows,itemIds:plan.rows.map(()=>adapter.id()),now:adapter.now()});
     await adapter.commit(snapshot,next);await refresh();selected=id;preview=null;screen='set';
    });
   },{class:'ws-primary',id:'ws-confirm'});
   function update(){
    const plan=getPlan(),valid=!!plan&&!plan.errors.length&&!!plan.title;
    summary.textContent=plan?plan.rows.length+'件　見積もりの合計 '+plan.knownMinutes+'分'+(plan.unknown?'　見積もりなし '+plan.unknown+'件':''):'入力内容を確認してください。';
    feedback.textContent=!plan?'セット名・件数・入力容量を確認してください。':!plan.title?'セット名を入力してください。':editable&&plan.errors.length?plan.errors.map(e=>e.line+'件目：'+e.message).join(' / '):'';
    const duplicate=valid&&state().sets.some(s=>s.items.length===plan.rows.length&&s.items.every((r,i)=>r.title===plan.rows[i].title&&r.estimateMinutes===plan.rows[i].estimateMinutes));
    duplicateNote.hidden=!duplicate;confirm.textContent=duplicate?'別セットとして作成':'この内容で作成';confirm.disabled=busy||!valid;
   }
   body.append(confirm);update();
  }else if(screen==='set'){
   const s=getSet();if(!s){screen='list';render();return;}
   const info=W.summarize(state(),snapshot.timer,s.id);
   const span=ms=>{const m=Math.round(Math.abs(ms)/60000);return m<1?'1分未満':m<60?m+'分':Math.floor(m/60)+'時間'+(m%60?m%60+'分':'');},gap=ms=>Math.abs(ms)<30000?'差なし':span(ms)+(ms>0?'長い':'短い');
   body.append(el('p',info.done+' / '+info.total+'件 完了'+(info.deferred?'　保留 '+info.deferred+'件':''),{id:'ws-count'}));
   const progress=el('progress',null,{value:String(info.done),max:String(info.total),'aria-label':'完了件数'});body.append(progress,el('p',info.done===info.total?'':'残りの見積もり '+span(info.knownMinutes*60000).replace('1分未満','0分')+(info.unknown?'　見積もりなし '+info.unknown+'件':''),{class:'ws-muted'}));
   const compared=W.compareWorkset(state(),snapshot.timer,s.id),actuals=new Map(compared.rows.map(r=>[r.id,r]));
   if(compared.n)body.append(el('p','完了した'+compared.n+'件の計画 '+span(compared.planMs)+' → 実績 '+span(compared.actualMs)+'（'+gap(compared.actualMs-compared.planMs)+'）'+(compared.withoutPlan?'　ほかに計画なし '+compared.withoutPlan+'件':''),{id:'ws-compare'}));
   const estimate=W.forecastWorkset(state(),snapshot.timer,s.id,typeof adapter.predict==='function'?(title,ms)=>adapter.predict(snapshot.timer.records,title,ms):null);
   const minutes=ms=>Math.round(ms/60000*10)/10+'分';
   const forecast=el('details',null,{id:'ws-forecast'});
   forecast.append(el('summary','残り時間の目安'),el('p','未開始・保留なしの作業だけを試算します。途中の休憩は含みません。',{class:'ws-muted'}));
   forecast.append(el('p','元の設定済み見積 '+minutes(estimate.baselineMs),{id:'ws-forecast-base'}),el('p','同じ作業名の過去実績で補正 '+estimate.corrected+'件 / '+minutes(estimate.correctedMs),{id:'ws-forecast-corrected'}),el('p','元の見積のまま '+estimate.manual+'件 / '+minutes(estimate.manualMs),{id:'ws-forecast-manual'}));
   forecast.append(el('p',estimate.scenarioMs===null?'全体時間は未確定（未見積 '+estimate.unknown+'件、保留・進行中・要確認 '+estimate.excluded+'件）':'残りの参考合計 約'+minutes(estimate.scenarioMs),{id:'ws-forecast-total'}));
   forecast.append(el('p','同名の有効な記録5件以上の補正中央値を使います。作業名が同じでも条件は異なり得ます。合計は確率的な完了予測ではありません。元の見積は変更しません。',{class:'ws-muted'}));
   const predictions=new Map(estimate.rows.map(r=>[r.id,r]));
   body.append(forecast);
   const template=el('details',null,{id:'ws-template'}),data=el('textarea',null,{id:'ws-template-json',readonly:'',rows:'5','aria-label':'再利用用JSON'});
   data.value=W.templateWorkset(state(),s.id);
   template.append(el('summary','この計画を再利用'),el('p','作業名と元の見積だけを再利用します。外部に渡す場合は内容を確認してください。',{class:'ws-muted'}),button('別セットとして複製',()=>{draft=freshDraft();draft.mode='json';draft.template=true;draft.json=data.value;preview=W.parseAiWorkset(draft.json);previewRevision=state().revision;show('preview');},{id:'ws-template-clone'}),data,button('JSONをコピー',()=>copyFrom(data),{id:'ws-template-select'}));
   if(compared.rows.length)template.insertBefore(button('前回の実績を入れて複製',()=>{draft=freshDraft();draft.mode='json';draft.template='measured';draft.json=W.templateWorkset(state(),s.id,snapshot.timer);preview=W.parseAiWorkset(draft.json);previewRevision=state().revision;show('preview');},{id:'ws-template-measured'}),data);
   body.append(template);
   const rows=el('ul',null,{class:'ws-rows',id:'ws-items'}),labels={pending:'未開始',deferred:'保留',running:'計測中',paused:'中断中',done:'完了',conflict:'要確認',reserved:'開始確認待ち'};
   const editable=r=>['pending','deferred'].includes(r.status);
   for(const [i,r] of info.rows.entries()){
    const row=el('li',null,{'data-item':r.id}),line=el('div',null,{class:'ws-rowmain'});
    line.append(el('span',r.title,{class:'ws-name'}),el('span',r.estimateMinutes===null?'未設定':r.estimateMinutes+'分',{class:'ws-muted'}),el('span',labels[r.status],{class:'ws-state'}));row.append(line);
    const actual=actuals.get(r.id);
    if(actual)row.append(el('small','実績 '+span(actual.actualMs)+(actual.planMs===null?'':'（計画より'+gap(actual.actualMs-actual.planMs)+'）').replace('計画より差なし','計画どおり')+(actual.adoptedMs!==actual.planMs&&actual.adoptedMs!==null?'　開始時の見積もり '+span(actual.adoptedMs):''),{class:'ws-muted','data-actual':''}));
    const prediction=predictions.get(r.id);
    if(prediction?.kind==='history')row.append(el('small','実績からの目安 約'+minutes(prediction.ms)+'（'+prediction.n+'件）',{class:'ws-muted','data-prediction':'history'}));
    const tools=el('div',null,{class:'ws-actions'});
    if(r.status==='pending'){const select=button('選択',()=>action(async()=>{await refresh();if(W.status(state(),snapshot.timer,s.id,r.id)!=='pending'||snapshot.timer.active!==null)throw Error('作業の状態が変わりました。');await adapter.select({setId:s.id,itemId:r.id,title:r.title,estimateMinutes:r.estimateMinutes,revision:state().revision});}),{'data-act':'select',class:'ws-primary','aria-label':r.title+'を選択'});select.disabled=busy||snapshot.timer.active!==null||state().intent!==null;tools.append(select);}
    if(editable(r)){
     const update=fn=>action(async()=>{const next=fn();await adapter.commit(snapshot,next);await refresh();});
     const defer=button(r.status==='deferred'?'保留解除':'保留',()=>update(()=>W.setDeferred(state(),snapshot.timer,s.id,r.id,r.status!=='deferred',adapter.now())),{'data-act':'defer','aria-label':r.title+'の'+(r.status==='deferred'?'保留解除':'保留')});
     const up=button('↑',()=>update(()=>W.move(state(),snapshot.timer,s.id,r.id,i-1,adapter.now())),{'data-act':'up','aria-label':r.title+'を上へ'});
     const down=button('↓',()=>update(()=>W.move(state(),snapshot.timer,s.id,r.id,i+1,adapter.now())),{'data-act':'down','aria-label':r.title+'を下へ'});
     defer.disabled=busy||state().intent!==null;up.disabled=defer.disabled||!info.rows[i-1]||!editable(info.rows[i-1]);down.disabled=defer.disabled||!info.rows[i+1]||!editable(info.rows[i+1]);tools.append(defer,up,down);
    }
    row.append(tools);rows.append(row);
   }
   body.append(rows);
   if(info.done===info.total)body.append(el('p','すべての作業が完了しました。',{role:'status'}));
  }
 }
 let previewRevision=0;
 const ready=refresh().then(()=>{if(adapter.openSet&&snapshot.state.sets.some(s=>s.id===adapter.openSet)){selected=adapter.openSet;screen='set';}render();}).catch(e=>message(e.message));
 return {ready,refresh:()=>action(refresh),hasDraft:()=>busy||screen==='import'||screen==='preview',dispose:()=>{disposed=true;root.replaceChildren();}};
}
