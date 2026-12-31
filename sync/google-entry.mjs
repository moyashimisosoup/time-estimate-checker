// Connects the page to Google sign-in and automatic sync. Without settings nothing is mounted or requested.
import {archiveAdapter} from "./archive.mjs";
import {openOutbox} from "./outbox.mjs";
import {rotatingIdentityVerifier} from "./web-identity.mjs";
import {loginClient} from "./google-login.mjs";
import {autoSync,SYNC_MEMORY} from "./auto-sync.mjs";
import {mountSyncPanel} from "./sync-panel.mjs";
const APP="time-estimate",DESKTOP="https://time-estimate-checker.local";
export function checkSyncConfig(c){
 const need=v=>{if(!v)throw Error("invalid sync settings");};
 need(c&&Object.keys(c).length===3&&["login","sync","returnTo"].every(k=>typeof c[k]==="string"));
 const login=new URL(c.login),sync=new URL(c.sync),back=new URL(c.returnTo);
 for(const u of [login,sync,back])need(u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash);
 need(login.origin===c.login&&sync.href===c.sync&&back.href===c.returnTo);
 return c;
}
export async function startGoogleSync(config,{win=window,fetcher=(...a)=>win.fetch(...a),go=a=>win.location.assign(a),database="tec-google-sync-v1"}={}){
 if(config===null)return null;
 checkSyncConfig(config);
 const page=win.location;if(win.top!==win)throw Error("sync is not set up for this address");
 if(page.origin===DESKTOP){
  // One window means that this WebView2 is too old to coordinate writes; the app then works without sync.
  if(win.tecDesktopDual!==true||!win.chrome?.webview)return null;
  return connectGoogleSync(config,{win,fetcher,database,desktop:{role:win.tecDesktopRole,bridge:win.chrome.webview}});
 }
 if(page.origin+page.pathname!==config.returnTo)throw Error("sync is not set up for this address");
 return connectGoogleSync(config,{win,fetcher,go,database});
}
// The Windows app signs in through the normal browser. The app waits on this computer only
// (127.0.0.1) and hands the answer to this page, which alone holds the matching secret.
export function desktopLogin(bridge,login,done){
 const receive=async e=>{
  const m=e.data;if(typeof m!=="string")return;
  try{
   if(/^login:port:[1-9][0-9]{3,4}$/.test(m))bridge.postMessage("login:open:"+await login.start("http://127.0.0.1:"+m.slice(11)+"/login"));
   else if(m.startsWith("login:back:?"))done(await login.finish("http://127.0.0.1/login"+m.slice(11))??{ok:false,reason:"failed"});
   else if(m==="login:failed")done({ok:false,reason:"failed"});
  }catch{done({ok:false,reason:"failed"});}
 };
 bridge.addEventListener("message",receive);
 return {start:async()=>bridge.postMessage("login:listen"),dispose:()=>bridge.removeEventListener("message",receive)};
}
export async function connectGoogleSync(config,{win,fetcher,go,database,desktop=null}){
 const store=win.localStorage,adapter=archiveAdapter(win.makeCore()),outbox=await openOutbox(win.indexedDB,database);
 const login=loginClient({server:config.login,app:APP,pending:win.sessionStorage,session:store,fetcher});
 const verifyIdentity=rotatingIdentityVerifier({issuer:config.login,audience:APP,jwksUrl:config.login+"/.well-known/jwks.json",fetcher,includeExpiry:true,minRefresh:1});
 let returned=null;
 if(!desktop)try{returned=await login.finish(win.location.href);}catch{returned={ok:false,reason:"failed"};}
 // The one-time code leaves the address bar and the history at once.
 if(returned)win.history.replaceState(null,"",win.location.pathname);
 return win.connectAutoSync(({button,panel,app,open,shorten,connected})=>{
  const sync=autoSync({login,issuer:config.login,audience:APP,baseUrl:config.sync,verifyIdentity,adapter,outbox,app,storage:store,fetcher,online:()=>win.navigator.onLine,lock:(n,f)=>win.navigator.locks.request(n,f)});
  // The timer window of the Windows app syncs too, because work is finished there. It shows nothing.
  const quiet=desktop?.role==="timer";let view=null,bridge=null;connected(true);
  if(!quiet){
   shorten(true);
   if(desktop)bridge=desktopLogin(desktop.bridge,login,r=>{if(r.ok){view.show();void sync.sync();}else view.failed(r.reason);});
   view=mountSyncPanel({button,panel,sync,phone:!desktop&&win.matchMedia("(pointer:coarse)").matches,login:bridge?bridge.start:async()=>go(await login.start(config.returnTo))});
  }
  const on=[[win,"tec:records",()=>sync.recordsChanged()],[win,"online",()=>sync.returned()],[win,"storage",e=>{sync.loginChanged();if(e.key===SYNC_MEMORY)sync.noticed();}],[win.document,"visibilitychange",()=>{if(!win.document.hidden)sync.returned();}]];
  for(const [t,n,f] of on)t.addEventListener(n,f);
  if(returned){open();returned.ok?view.show():view.failed(returned.reason);}
  quiet?sync.returned():void sync.sync();
  return {sync,view,dispose(){for(const [t,n,f] of on)t.removeEventListener(n,f);sync.dispose();bridge?.dispose();view?.dispose();if(!quiet)shorten(false);connected(false);outbox.close();}};
 });
}
