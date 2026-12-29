// Connects the page to Google sign-in and automatic sync. Without settings nothing is mounted or requested.
import {archiveAdapter} from "./archive.mjs";
import {openOutbox} from "./outbox.mjs";
import {rotatingIdentityVerifier} from "./web-identity.mjs";
import {loginClient} from "./google-login.mjs";
import {autoSync} from "./auto-sync.mjs";
import {mountSyncPanel} from "./sync-panel.mjs";
const APP="time-estimate";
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
 const page=win.location;if(page.origin+page.pathname!==config.returnTo||win.top!==win)throw Error("sync is not set up for this address");
 return connectGoogleSync(config,{win,fetcher,go,database});
}
export async function connectGoogleSync(config,{win,fetcher,go,database}){
 const store=win.localStorage,adapter=archiveAdapter(win.makeCore()),outbox=await openOutbox(win.indexedDB,database);
 const login=loginClient({server:config.login,app:APP,pending:win.sessionStorage,session:store,fetcher});
 const verifyIdentity=rotatingIdentityVerifier({issuer:config.login,audience:APP,jwksUrl:config.login+"/.well-known/jwks.json",fetcher,includeExpiry:true,minRefresh:1});
 let returned=null;
 try{returned=await login.finish(win.location.href);}catch{returned={ok:false,reason:"failed"};}
 // The one-time code leaves the address bar and the history at once.
 if(returned)win.history.replaceState(null,"",win.location.pathname);
 return win.connectAutoSync(({button,panel,app,open,shorten})=>{
  shorten(true);
  const sync=autoSync({login,issuer:config.login,audience:APP,baseUrl:config.sync,verifyIdentity,adapter,outbox,app,storage:store,fetcher,online:()=>win.navigator.onLine,lock:(n,f)=>win.navigator.locks.request(n,f)});
  const view=mountSyncPanel({button,panel,sync,phone:win.matchMedia("(pointer:coarse)").matches,login:async()=>go(await login.start(config.returnTo))});
  const on=[[win,"tec:records",()=>sync.recordsChanged()],[win,"online",()=>sync.returned()],[win,"storage",()=>sync.loginChanged()],[win.document,"visibilitychange",()=>{if(!win.document.hidden)sync.returned();}]];
  for(const [t,n,f] of on)t.addEventListener(n,f);
  if(returned){open();returned.ok?view.show():view.failed(returned.reason);}
  void sync.sync();
  return {sync,view,dispose(){for(const [t,n,f] of on)t.removeEventListener(n,f);sync.dispose();view.dispose();shorten(false);outbox.close();}};
 });
}
