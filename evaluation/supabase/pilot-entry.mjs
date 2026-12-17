import config from "./pilot-config.mjs";
import {archiveAdapter} from "./sync/archive.mjs";
import {openOutbox} from "./sync/outbox.mjs";
import {browserSessionFence} from "./sync/session-fence.mjs";
import {supabaseAuthAdapter} from "./sync/supabase-auth.mjs";
import {mountAuthPanel} from "./sync/auth-panel.mjs";
import {mountSyncReview} from "./sync/review-panel.mjs";
async function start(){
 if(config===null||window.tecDesktopDual===true&&window.tecDesktopRole!=="analysis")return;
 const origin=new URL(config.frontendOrigin);
 if(origin.protocol!=="https:"||origin.origin!==config.frontendOrigin||origin.origin!==location.origin||origin.hostname.endsWith(".github.io")||origin.hostname==="github.io"||origin.hostname==="localhost"||window.top!==window)throw Error("dedicated pilot origin required");
 if(typeof window.supabase?.createClient!=="function"||typeof window.connectLiveAuth!=="function"||typeof window.makeCore!=="function")throw Error("pilot bundle missing");
 const db=await openOutbox(indexedDB,"tec-pilot-v3");
 try{
  const auth=supabaseAuthAdapter({createClient:window.supabase.createClient,projectUrl:config.projectUrl,publishableKey:config.publishableKey,baseUrl:config.baseUrl,outbox:db,archiveAdapter:archiveAdapter(window.makeCore()),sessionFence:browserSessionFence({storage:localStorage,eventTarget:window})});
  const panel=window.connectLiveAuth(mountAuthPanel,mountSyncReview,auth);
  window.addEventListener("storage",()=>panel.invalidate());
 }catch(e){db.close();throw e;}
}
start().catch(()=>{const note=document.getElementById("syncConnectionNote");if(note)note.textContent="試験用同期を接続できません。通常の計測とJSON移動はそのまま利用できます。";});
