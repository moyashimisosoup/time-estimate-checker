import config from "./pilot-config.mjs";
import {archiveAdapter} from "./sync/archive.mjs";
import {openOutbox} from "./sync/outbox.mjs";
import {browserSessionFence} from "./sync/session-fence.mjs";
import {supabaseAuthAdapter} from "./sync/supabase-auth.mjs";
import {mountAuthPanel,pendingLogin} from "./sync/auth-panel.mjs";
import {mountSyncReview} from "./sync/review-panel.mjs";
import {isOwnerFixture} from "./sync/owner-pilot-fixture.mjs";
// iPhone may reload this page while the owner is reading the mail. Bring them back to the link field.
export function returnToLogin(waiting,{doc=document,desktop=false,now=Date.now()}={}){
 if(!waiting||now-waiting.sentAt>900000)return false;
 const at=id=>doc.getElementById(id);
 if(!desktop&&at("historyPanel").hidden)at("historyToggle").click();
 at("deviceTransfer").open=true;at("liveAuthPanel").scrollIntoView({block:"center"});
 return true;
}
export function ownerFixtureFetch(baseUrl,fetcher=globalThis.fetch){
 return async(url,init)=>{
  const endpoint=new URL(url).href,body=JSON.parse(init.body);
  if(init.method!=="POST")throw Error("owner pilot method rejected");
  if(endpoint===baseUrl+"v3/push"){
   if(body?.protocol!==3||body.baseRevision!==0||body.recordId!==body.record?.id||!isOwnerFixture(body.record))throw Error("only exact synthetic create may be sent");
  }else if(endpoint===baseUrl+"v3/pull"){
   if(![0,1,2].includes(body?.cursor))throw Error("owner pilot cursor rejected");
  }else throw Error("owner pilot endpoint rejected");
  return fetcher(url,init);
 };
}
async function start(){
 if(config===null||window.tecDesktopDual===true&&window.tecDesktopRole!=="analysis")return;
 const origin=new URL(config.frontendOrigin);
 if(origin.protocol!=="https:"||origin.origin!==config.frontendOrigin||origin.origin!==location.origin||origin.hostname.endsWith(".github.io")||origin.hostname==="github.io"||origin.hostname==="localhost"||window.top!==window)throw Error("dedicated pilot origin required");
 if(typeof window.supabase?.createClient!=="function"||typeof window.connectLiveAuth!=="function"||typeof window.makeCore!=="function")throw Error("pilot bundle missing");
 const db=await openOutbox(indexedDB,"tec-owner-pilot-v2");
 try{
  const adapter=archiveAdapter(window.makeCore());
 const restricted={...adapter,validate(unit){if(!isOwnerFixture(unit))throw Error("synthetic fixture required");adapter.validate(unit);}};
 const auth=supabaseAuthAdapter({createClient:window.supabase.createClient,projectUrl:config.projectUrl,publishableKey:config.publishableKey,baseUrl:config.baseUrl,outbox:db,archiveAdapter:restricted,apiFetch:ownerFixtureFetch(config.baseUrl),sessionFence:browserSessionFence({storage:localStorage,eventTarget:window})});
  const pending=pendingLogin({storage:localStorage}),waiting=pending.load();
  const panel=window.connectLiveAuth((root,opts)=>mountAuthPanel(root,{...opts,pending}),(root,opts)=>mountSyncReview(root,{...opts,ownerFixtureOnly:true}),auth);
  window.addEventListener("storage",()=>panel.invalidate());
  returnToLogin(waiting,{desktop:window.tecDesktopDual===true});
 }catch(e){db.close();throw e;}
}
start().catch(()=>{const note=document.getElementById("syncConnectionNote");if(note)note.textContent="試験用同期を接続できません。通常の計測とJSON移動はそのまま利用できます。";});
