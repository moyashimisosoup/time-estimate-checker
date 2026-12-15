import * as W from './model.mjs';
// A reusable view, deliberately without access to the timer store.
// W3 supplies a writer-locked adapter and selection/return callback.
export function mountWorksets(root,adapter){
 const el=(tag,txt,attrs={})=>{const n=document.createElement(tag);if(txt!==null)n.textContent=txt;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
 const button=(txt,fn,attrs={})=>{const b=el('button',txt,{type:'button',...attrs});b.onclick=fn;return b;};
 const add=(p,...xs)=>{p.append(...xs);return p;};
 let snapshot,selected=null,preview=null,draft={title:'',paste:'',header:false},screen='list',busy=false,disposed=false;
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
 function labelled(label,input){return add(el('label',null),el('span',label),input);}
 function render(){
  if(disposed||!snapshot)return;body.replaceChildren();
  const head=el('div',null,{class:'ws-head'});
  if(screen!=='list')head.append(button('‹ 一覧',()=>{preview=null;show('list')}));
  head.append(el('h1',screen==='list'?'作業セット':screen==='import'?'作業を取り込む':screen==='preview'?'取り込み内容の確認':getSet()?.title||'作業セット'));
  body.append(head);
  if(screen==='list'){
   body.append(button('＋ 作業セットを作る',()=>{draft={title:'',paste:'',header:false};preview=null;show('import')},{class:'ws-primary',id:'ws-new'}));
   if(!state().sets.length)body.append(el('p','作業を1行ずつ貼り付けて、順番に計測できます。',{class:'ws-muted'}));
   for(const s of state().sets){const summary=W.summarize(state(),snapshot.timer,s.id);
    body.append(button(s.title+'　'+summary.done+'/'+summary.total+'件',()=>{selected=s.id;show('set')},{class:'ws-set','data-set':s.id}));}
  }else if(screen==='import'){
   const title=el('input',null,{id:'ws-title',maxlength:'200',placeholder:'例：文書確認'});title.value=draft.title;title.oninput=()=>draft.title=title.value;
   const paste=el('textarea',null,{id:'ws-paste',rows:'7',maxlength:String(W.LIMITS.input),placeholder:'準備\t5\n確認\t10\n集計'});paste.value=draft.paste;paste.oninput=()=>draft.paste=paste.value;
   const header=el('input',null,{id:'ws-header',type:'checkbox'});header.checked=draft.header;header.onchange=()=>draft.header=header.checked;
   body.append(labelled('セット名',title),labelled('作業名、またはExcelの作業名＋分の2列',paste),add(el('label',null,{class:'ws-check'}),header,el('span','先頭行を見出しとして除外')));
   body.append(button('内容を確認',()=>{try{preview=W.parsePaste(draft.paste,{header:draft.header});previewRevision=state().revision;show('preview');}catch(e){message(e.message);}},{class:'ws-primary',id:'ws-preview'}));
  }else if(screen==='preview'){
   body.append(el('p',preview.rows.length+'件　見積設定済み '+preview.knownMinutes+'分　未見積 '+preview.unknown+'件'));
   if(preview.errors.length){const errors=el('ul',null,{class:'ws-errors',id:'ws-errors'});for(const e of preview.errors)errors.append(el('li',(e.line?e.line+'行目：':'')+e.message));body.append(errors);}
   if(!draft.title.trim())body.append(el('p','セット名を入力してください。',{class:'ws-errors'}));
   const duplicate=state().sets.some(s=>s.items.length===preview.rows.length&&s.items.every((r,i)=>r.title===preview.rows[i].title&&r.estimateMinutes===preview.rows[i].estimateMinutes));
   if(duplicate)body.append(el('p','同じ内容のセットがあります。別のセットとして作成できます。',{class:'ws-muted',id:'ws-duplicate'}));
   const list=el('ol',null,{class:'ws-rows',id:'ws-preview-rows'});
   for(const r of preview.rows)list.append(add(el('li',null),el('span',r.title),el('span',r.estimateMinutes===null?'未設定':r.estimateMinutes+'分',{class:'ws-muted'})));
   body.append(list,button('修正する',()=>show('import'),{id:'ws-edit'}));
   const confirm=button(duplicate?'別セットとして作成':'この内容で作成',()=>action(async()=>{
    await refresh();if(state().revision!==previewRevision){previewRevision=state().revision;message('内容が更新されました。もう一度確認してください。');return;}
    if(preview.errors.length||!draft.title.trim())throw Error('取り込み内容を修正してください。');
    const id=adapter.id();const next=W.createSet(state(),{setId:id,title:draft.title.trim(),rows:preview.rows,itemIds:preview.rows.map(()=>adapter.id()),now:adapter.now()});
    await adapter.commit(snapshot,next);await refresh();selected=id;preview=null;screen='set';
   }),{class:'ws-primary',id:'ws-confirm'});confirm.disabled=busy||!!preview.errors.length||!draft.title.trim();body.append(confirm);
  }else if(screen==='set'){
   const s=getSet();if(!s){screen='list';render();return;}
   const info=W.summarize(state(),snapshot.timer,s.id);
   body.append(el('p',info.done+' / '+info.total+'件 完了　保留 '+info.deferred+'件',{id:'ws-count'}));
   const progress=el('progress',null,{value:String(info.done),max:String(info.total),'aria-label':'完了件数'});body.append(progress,el('p','未完了の設定済み見積 '+info.knownMinutes+'分　未見積 '+info.unknown+'件',{class:'ws-muted'}));
   const rows=el('ul',null,{class:'ws-rows',id:'ws-items'}),labels={pending:'未開始',deferred:'保留',running:'計測中',paused:'中断中',done:'完了',conflict:'要確認',reserved:'開始確認待ち'};
   const editable=r=>['pending','deferred'].includes(r.status);
   for(const [i,r] of info.rows.entries()){
    const row=el('li',null,{'data-item':r.id}),line=el('div',null,{class:'ws-rowmain'});
    line.append(el('span',r.title,{class:'ws-name'}),el('span',r.estimateMinutes===null?'未設定':r.estimateMinutes+'分',{class:'ws-muted'}),el('span',labels[r.status],{class:'ws-state'}));row.append(line);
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
