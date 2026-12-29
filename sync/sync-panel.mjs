// The cloud button and its one card. Numbers and pictures first; words only where a choice is needed.
const NS="http://www.w3.org/2000/svg";
const ICON={cloud:"M7 18.5h10a4 4 0 0 0 .6-7.95A5.8 5.8 0 0 0 6.4 9.9 4.4 4.4 0 0 0 7 18.5z",
 phone:"M9 2.5h6A2.5 2.5 0 0 1 17.5 5v14a2.5 2.5 0 0 1-2.5 2.5H9A2.5 2.5 0 0 1 6.5 19V5A2.5 2.5 0 0 1 9 2.5zM10.5 18.6h3",
 pc:"M4.5 4h15a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8.5 20.5h7M12 16.5v4",check:"m5 12.5 4.5 4.5L19 7.5"};
const REASON={not_registered:"このGoogleアカウントは、まだ使えません。",cancelled:null};
export function mountSyncPanel({button,panel,sync,login,phone}){
 const doc=panel.ownerDocument,here=phone?"phone":"pc",there=phone?"pc":"phone";
 let state=sync.state(),notice=null,shown=null,acting=false;
 const el=(tag,text,cls)=>{const e=doc.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
 const box=(tag,cls,...kids)=>{const e=el(tag,null,cls);e.append(...kids.filter(Boolean));return e;};
 function icon(name){const s=doc.createElementNS(NS,"svg"),p=doc.createElementNS(NS,"path");for(const [k,v] of Object.entries({viewBox:"0 0 24 24",width:"24",height:"24",fill:"none",stroke:"currentColor","stroke-width":"1.7","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))s.setAttribute(k,v);p.setAttribute("d",ICON[name]);s.append(p);return s;}
 const count=(n,unit="件")=>{const s=el("strong",n.toLocaleString("ja-JP"));s.append(el("small",unit));return s;};
 const line=kind=>{const e=el("span",null,"sync-line");if(kind)e.dataset.kind=kind;return e;};
 const pair=(middle,to="cloud",names=["この端末","同期先"])=>box("div","sync-pair",box("div",null,icon(here),names[0]&&el("span",names[0])),box("div",null,...middle),box("div",null,icon(to),names[1]&&el("span",names[1])));
 const act=(label,fn,cls="primary")=>{const b=el("button",label,cls);b.type="button";b.disabled=state.busy||acting;b.onclick=async()=>{if(acting)return;acting=true;notice=null;draw();try{await fn();}catch{notice="うまくいきませんでした。もう一度お試しください。";}finally{acting=false;draw();}};return b;};
 const small=text=>el("p",text,"sync-small");
 const title=text=>{const h=el("h3",text);h.tabIndex=-1;return h;};
 const minutes=ms=>Math.round(ms/6000)/10;
 function ago(at){const m=Math.floor((Date.now()-at)/60000);return m<1?"たった今":m<60?m+"分前":m<1440?Math.floor(m/60)+"時間前":Math.floor(m/1440)+"日前";}
 function settings(){const d=el("details");d.append(el("summary","設定"),act("この端末をログアウト",()=>sync.logout(),"quiet"),small("記録はこの端末に残ります。"));return d;}
 function choice(){
  const item=state.item,sides=[["local",here,"この端末",item.local,item.canLocal],["server",there,"ほかの端末",item.remote,item.canServer]],max=Math.max(1,...sides.map(s=>s[3]?.wall??0));
  const group=el("div",null,"sync-choice");group.setAttribute("role","radiogroup");group.setAttribute("aria-label","使う記録");
  const use=act("これを使う",()=>sync.choose(item.recordId,group.querySelector(":checked").value));use.disabled=true;
  for(const [value,name,label,r,allowed] of sides){
   const input=el("input");input.type="radio";input.name="sync-choice";input.value=value;input.disabled=!allowed;input.onchange=()=>{use.disabled=state.busy||acting;};
   const bar=el("b");bar.style.width=Math.max(4,(r?.wall??0)/max*100)+"%";
   group.append(box("label",null,input,icon(name),el("span",label),r&&count(minutes(r.wall),"分"),r&&bar,r&&item.local?.title!==item.remote?.title&&el("span",r.title||"作業名なし"),r&&item.local?.excluded!==item.remote?.excluded&&el("span",r.excluded?"分析に含めない":"分析に含める")));
  }
  const about=item.local??item.remote,when=new Date(about.startAt).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
  return [title("どちらを使いますか？"),small((item.local?.title===item.remote?.title?(about.title||"作業名なし")+"　":"")+when),group,use,act("あとで決める",async()=>close(),"quiet"),state.left>1&&small("ほかに"+(state.left-1)+"件あります。")];
 }
 const VIEW={
  off:()=>[title("スマホとパソコンで同じ記録を"),pair([line("cut")],there,[]),act("Googleでログイン",login),small("メールアドレスは受け取りません。")],
  login:()=>[title("もう一度ログインすると\n続きから同期します"),pair([line("cut")],there,[]),act("Googleでログイン",login),small("記録はこの端末に保存しています。"),act("同期をやめる",()=>sync.logout(),"quiet")],
  confirm(){
   if(!state.remote)return [title("同期を始めますか？"),pair([count(state.local),line()]),act("同期を始める",()=>sync.begin()),act("やめる",()=>sync.logout(),"quiet")];
   const bar=el("div",null,"sync-bar"),extra=state.total-state.local;for(const n of [state.local,extra])if(n>0){const i=el("i");i.style.flexGrow=n;bar.append(i);}
   return [title("記録を1つにまとめますか？"),box("div","sync-add",box("div",null,icon(here),count(state.local),el("span","この端末")),el("span","＋"),box("div",null,icon("cloud"),count(state.remote),el("span","同期先"))),bar,box("div","sync-sum",count(state.total)),state.local+state.remote>state.total&&small("同じ記録は1件と数えます。"),act("まとめる",()=>sync.begin()),act("やめる",()=>sync.logout(),"quiet")];
  },
  ok:()=>[title("同期しています"),pair([box("span","sync-done",icon("check"))]),box("div","sync-sum",count(state.count),el("span",ago(state.at))),act("今すぐ同期",()=>sync.sync(),""),settings()],
  wait:()=>[title(state.waiting?"つながったら送ります":"つながったら同期します"),pair([state.waiting>0&&count(state.waiting),line("cut")]),small("記録はこの端末に保存しています。"),act("今すぐ同期",()=>sync.sync(),""),settings()],
  conflict:choice,
  error:()=>[title("同期できませんでした"),pair([line("cut")]),small("記録はこの端末に保存しています。"),act("もう一度試す",()=>sync.sync()),settings()]
 };
 const LABEL={off:"同期：使っていません",login:"同期：ログインが必要です",confirm:"同期：始める前の確認があります",ok:"同期：済んでいます",wait:"同期：つながるのを待っています",conflict:"同期：選ぶ記録があります",error:"同期：できませんでした"};
 function draw(){
  const mark=state.phase==="ok"?"check":state.phase==="wait"?(state.waiting?String(Math.min(state.waiting,99)):null):["login","conflict","error","confirm"].includes(state.phase)?"!":null;
  button.replaceChildren(icon("cloud"));button.dataset.busy=String(state.busy);button.title="同期";button.setAttribute("aria-label",LABEL[state.phase]+(state.phase==="wait"&&state.waiting?"（"+state.waiting+"件）":""));
  if(mark){const i=el("i",mark==="check"?null:mark);i.setAttribute("aria-hidden","true");if(mark==="check"){const c=icon("check");c.setAttribute("width","12");c.setAttribute("height","12");c.setAttribute("stroke-width","3");i.append(c);}if(mark==="!")i.dataset.kind="ask";button.append(i);}
  // A picked answer or an open menu survives a background pass that changed nothing.
  const next=JSON.stringify([{...state,busy:0,at:0},notice]),keep=next===shown,focused=panel.contains(doc.activeElement),picked=keep?panel.querySelector(".sync-choice :checked")?.value:null,unfolded=keep&&panel.querySelector("details")?.open;
  if(panel.hidden){shown=null;return;}
  shown=next;const label=focused?doc.activeElement.textContent:null;
  panel.replaceChildren(...VIEW[state.phase]().filter(Boolean));if(notice){const n=small(notice);n.setAttribute("role","status");panel.append(n);}
  if(picked){const i=panel.querySelector('.sync-choice [value="'+picked+'"]');i.checked=true;i.onchange();}
  if(unfolded&&panel.querySelector("details"))panel.querySelector("details").open=true;
  if(focused)([...panel.querySelectorAll("button,summary")].find(b=>keep&&!b.disabled&&b.textContent===label)??panel.querySelector("h3")).focus({preventScroll:true});
 }
 function show(){panel.hidden=false;button.setAttribute("aria-expanded","true");draw();}
 function close(){const inside=panel.contains(doc.activeElement);panel.hidden=true;button.setAttribute("aria-expanded","false");if(inside)button.focus();}
 button.hidden=false;button.onclick=()=>panel.hidden?show():close();
 const stop=sync.subscribe(s=>{state=s;draw();});
 return {show,close,failed(reason){if(reason!=="cancelled")notice=REASON[reason]??"ログインできませんでした。もう一度お試しください。";show();},dispose(){stop();panel.hidden=true;panel.replaceChildren();button.hidden=true;button.onclick=null;}};
}
