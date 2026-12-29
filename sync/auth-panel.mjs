// Optional login panel; provider and review are injected. No automatic login or sync.
export function mountAuthPanel(root,{auth,connectReview}){
 if(!root||!["current","requestCode","acceptsCode","verifyCode","refresh","signOut"].every(k=>typeof auth?.[k]==="function")||typeof connectReview!=="function")throw Error("auth UI adapters required");
 if(auth.current())throw Error("start with a disconnected auth adapter");
 root.innerHTML='<h3>端末間同期（評価用）</h3><p class="history-note">ログインは任意です。計測だけならログイン不要です。登録済みのメールアドレスに、ログイン用のメールを送ります。</p><div data-email><label>メールアドレス<input data-address type="email" autocomplete="email" maxlength="254" placeholder="mail@example.com"></label><button type="button" data-auth="request">ログイン用メールを送る</button></div><div data-code hidden><p class="history-note">メールのリンクは<strong>開かずに</strong>コピーして、下の欄に貼り付けてください。開くと、そのリンクは使えなくなります。数字のコードが届いた場合は、コードを入力してください。</p><label>メールのリンクまたはコード<input data-token type="text" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="2048"></label><button type="button" data-auth="verify">ログイン</button><button type="button" data-auth="cancel">取り消す</button></div><div data-connected hidden><button type="button" data-auth="refresh">認証を更新</button></div><button type="button" data-auth="logout" hidden>ログアウト</button><p data-auth-status class="history-note" role="status" aria-live="polite"></p>';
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
  buttons.logout.hidden=phase==="idle";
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
 async function run(fn){
  if(disposed||busy)return;
  const g=generation;busy=true;draw();
  try{await fn(g);}catch{if(g===generation&&!disposed){phase=auth.current()?"connected":"expired";address.value="";code.value="";msg("認証を完了できませんでした。入力や接続を確認し、ログインし直してください。");}}
  finally{if(g===generation&&!disposed){busy=false;check();}}
 }
 function guard(g){if(disposed||generation!==g)throw Error("cancelled");}
 buttons.request.onclick=()=>{
  if(!address.value||!address.checkValidity()){address.reportValidity();return;}
  const value=address.value.trim();
  void run(async g=>{await auth.requestCode(value);guard(g);phase="code";address.value="";msg("ログイン用のメールを送りました。届かない場合は、迷惑メールとアドレスを確認してください。");});
 };
 buttons.verify.onclick=()=>{
  if(!auth.acceptsCode(code.value)){msg("このアプリのログイン用リンクではありません。届いたメールのリンク全体、または数字のコードを貼り付けてください。");return;}
  const value=code.value.trim();code.value="";
  void run(async g=>{await auth.verifyCode(value);guard(g);phase="connected";msg("ログインしました。記録はまだ送信していません。");});
 };
 buttons.refresh.onclick=()=>void run(async g=>{await auth.refresh();guard(g);phase="connected";msg("認証を更新しました。記録はまだ送信していません。");});
 async function logout(){
  if(disposed||phase==="closing")return;
  const g=++generation;busy=true;phase="closing";address.value="";code.value="";disconnectReview();draw();
  let result=null;try{result=await auth.signOut();}catch{}
  if(g!==generation||disposed)return;
  busy=false;phase=result?.local?"idle":"expired";
  msg(result?.local?(result.providerRevoked?"ログアウトしました。端末の記録はそのままです。":"端末からログアウトしました。サービス側の失効は確認できません。"):"ログアウト状態を確認できません。もう一度操作してください。");draw();
 }
 buttons.cancel.onclick=buttons.logout.onclick=()=>void logout();
 view.addEventListener("focus",check);
 const timer=view.setInterval(check,1000); // local expiry check only; never sends network traffic
 draw();msg("同期は未接続です。");
 return {invalidate:check,async dispose(){if(disposed)return;disposed=true;generation++;disconnectReview();view.removeEventListener("focus",check);view.clearInterval(timer);root.replaceChildren();return auth.signOut();}};
}
