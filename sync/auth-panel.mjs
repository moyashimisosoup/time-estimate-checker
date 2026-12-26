// Optional login panel; provider and review are injected. No automatic login or sync.
// Remember only that a mail was requested, so that a reloaded page can accept its link.
// The link, code and session are never stored. The address leaves on login, cancel or expiry.
export function pendingLogin({storage,now=()=>Date.now(),key="time-estimate-checker.sync-login-pending.v1",maxAgeMs=3600000}){
 const clear=()=>{try{storage.removeItem(key);}catch{}};
 return {clear,
  save(email){try{storage.setItem(key,JSON.stringify({email,sentAt:now()}));}catch{}},
  load(){
   let v=null;try{v=JSON.parse(storage.getItem(key));}catch{}
   if(v===null)return null;
   const age=now()-v.sentAt;
   if(typeof v.email!=="string"||v.email.length>254||!Number.isSafeInteger(v.sentAt)||age<0||age>=maxAgeMs){clear();return null;}
   return {email:v.email,sentAt:v.sentAt};
  }};
}
export function mountAuthPanel(root,{auth,connectReview,pending=null}){
 if(!root||!["current","requestCode","resumeCode","acceptsCode","verifyCode","refresh","signOut"].every(k=>typeof auth?.[k]==="function")||typeof connectReview!=="function")throw Error("auth UI adapters required");
 if(auth.current())throw Error("start with a disconnected auth adapter");
 root.innerHTML='<h3>端末間同期（評価用）</h3><p class="history-note">ログインは任意です。計測だけならログイン不要です。登録済みのメールアドレスに、ログイン用のメールを送ります。</p><div data-email><label>メールアドレス<input data-address type="email" autocomplete="email" maxlength="254" placeholder="mail@example.com"></label><button type="button" data-auth="request">ログイン用メールを送る</button><button type="button" data-auth="resume">メールは届いています</button></div><div data-code hidden><p class="history-note">メールを見に行って画面が読み直されても、ここから続けられます。メールのリンクは<strong>開かずに</strong>コピーして、下の欄に貼り付けてください。開くと、そのリンクは使えなくなります。数字のコードが届いた場合は、コードを入力してください。</p><label>メールのリンクまたはコード<input data-token type="text" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="2048"></label><button type="button" data-auth="verify">ログイン</button><button type="button" data-auth="cancel">取り消す</button></div><div data-connected hidden><p class="history-note">ログイン中です。この画面を閉じるか読み直すと、もう一度ログインが必要です。同期を終えてから、ほかのアプリに移ってください。</p><button type="button" data-auth="refresh">認証を更新</button></div><button type="button" data-auth="logout" hidden>ログアウト</button><p data-auth-status class="history-note" role="status" aria-live="polite"></p>';
 const q=s=>root.querySelector(s),address=q("[data-address]"),code=q("[data-token]"),status=q("[data-auth-status]");
 const buttons=Object.fromEntries(Array.from(root.querySelectorAll("[data-auth]"),b=>[b.dataset.auth,b]));
 const view=root.ownerDocument.defaultView;
 let phase="idle",busy=false,disposed=false,generation=0,review=null,lastSession=null;
 const getSession=()=>disposed||busy||phase!=="connected"?null:auth.current();
 function disconnectReview(){if(review){review.dispose();review=null;}lastSession=null;}
 function msg(s){if(!disposed)status.textContent=s;}
 function draw(){
  if(disposed)return;
  const s=getSession();
  if(s!==lastSession){
   if(!s)disconnectReview();
   else if(!review){review=connectReview(getSession);lastSession=s;}
   else{lastSession=s;review.invalidate();}
  }
  q("[data-email]").hidden=phase!=="idle";
  q("[data-code]").hidden=phase!=="code";
  q("[data-connected]").hidden=phase!=="connected";
  buttons.logout.hidden=phase==="idle"||phase==="code";
  buttons.logout.textContent=phase==="expired"?"ログインし直す":"ログアウト";
  for(const b of Object.values(buttons))b.disabled=busy;
  buttons.logout.disabled=false;
  address.disabled=busy;code.disabled=busy;
 }
 function check(){
  if(disposed||busy)return;
  if(phase==="connected"&&!auth.current()){
   phase="expired";msg("認証の期限切れ、または別の画面でログイン状態が変わりました。ログインし直してください。計測は続けられます。");
  }
  draw();
 }
 async function run(fn,failed=null){
  if(disposed||busy)return;
  const g=generation;busy=true;draw();
  try{await fn(g);}catch{if(g===generation&&!disposed){if(failed&&!auth.current())failed();else{phase=auth.current()?"connected":"expired";address.value="";code.value="";msg("認証を完了できませんでした。入力や接続を確認し、ログインし直してください。");}}}
  finally{if(g===generation&&!disposed){busy=false;check();}}
 }
 function guard(g){if(disposed||generation!==g)throw Error("cancelled");}
 buttons.request.onclick=()=>{
  if(!address.value||!address.checkValidity()){address.reportValidity();return;}
  const value=address.value.trim();
  void run(async g=>{await auth.requestCode(value);guard(g);pending?.save(value);phase="code";address.value="";msg("ログイン用のメールを送りました。届かない場合は、迷惑メールとアドレスを確認してください。");},
   ()=>msg("メールを送れませんでした。通信を確認し、しばらく待ってから送ってください。すでに届いたメールがあれば「メールは届いています」から続けられます。"));
 };
 buttons.resume.onclick=()=>{
  if(!address.value||!address.checkValidity()){address.reportValidity();return;}
  const value=address.value.trim();
  try{auth.resumeCode(value);}catch{msg("続きから始められませんでした。もう一度メールを送ってください。");return;}
  pending?.save(value);phase="code";address.value="";msg("新しいメールは送っていません。届いているメールのリンクを貼り付けてください。");draw();
 };
 buttons.verify.onclick=()=>{
  if(!auth.acceptsCode(code.value)){msg("このアプリのログイン用リンクではありません。届いたメールのリンク全体、または数字のコードを貼り付けてください。");return;}
  const value=code.value.trim();code.value="";
  void run(async g=>{await auth.verifyCode(value);guard(g);pending?.clear();phase="connected";msg("ログインしました。記録はまだ送信していません。");},
   ()=>msg("ログインできませんでした。通信を確認して、もう一度貼り付けてください。リンクが使用済みか期限切れの場合は「取り消す」を押し、新しいメールを送ってください。"));
 };
 buttons.refresh.onclick=()=>void run(async g=>{await auth.refresh();guard(g);phase="connected";msg("認証を更新しました。記録はまだ送信していません。");});
 async function logout(){
  if(disposed||phase==="closing")return;
  const g=++generation;busy=true;phase="closing";address.value="";code.value="";pending?.clear();disconnectReview();draw();
  let result=null;try{result=await auth.signOut();}catch{}
  if(g!==generation||disposed)return;
  busy=false;phase=result?.local?"idle":"expired";
  msg(result?.local?(result.providerRevoked?"ログアウトしました。端末の記録はそのままです。":"端末からログアウトしました。サービス側の失効は確認できません。"):"ログアウト状態を確認できません。もう一度操作してください。");draw();
 }
 buttons.cancel.onclick=buttons.logout.onclick=()=>void logout();
 view.addEventListener("focus",check);
 const timer=view.setInterval(check,1000); // local expiry check only; never sends network traffic
 const waiting=pending?.load();
 if(waiting)try{auth.resumeCode(waiting.email);phase="code";}catch{pending.clear();}
 draw();msg(phase==="code"?"ログインの続きです。"+new Date(waiting.sentAt).toLocaleTimeString("ja-JP",{hour:"numeric",minute:"2-digit"})+"に送ったメールのリンクを貼り付けてください。":"同期は未接続です。");
 return {invalidate:check,async dispose(){if(disposed)return;disposed=true;generation++;disconnectReview();view.removeEventListener("focus",check);view.clearInterval(timer);root.replaceChildren();return auth.signOut();}};
}
