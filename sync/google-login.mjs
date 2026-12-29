// Copied from google-login-kit src/client.mjs. Change it there first, then copy it here again.
// Used by a web page and by a desktop app's page. Needs no SDK.
// pending: storage that survives the trip to Google (sessionStorage). session: where the login stays (localStorage).
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const sha=async s=>b64(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
export class LoginRequired extends Error{constructor(){super("login required");this.name="LoginRequired";}}
export function loginClient({server,app,pending,session,fetcher=(...a)=>fetch(...a),now=()=>Date.now(),lock=(name,fn)=>globalThis.navigator?.locks?navigator.locks.request(name,fn):fn()}){
 const key=`google-login.${app}`;let access=null,running=null,epoch=0;
 const post=async(path,body)=>fetcher(server+path,{method:"POST",credentials:"omit",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({app,...body})});
 const keep=(r,e)=>{if(e!==epoch)throw new LoginRequired();session.setItem(key,r.refresh);access={token:r.access,until:now()+(r.expires_in-60)*1000,refresh:r.refresh};return access.token;};
 const forget=()=>{epoch++;access=null;session.removeItem(key);};
 // Tied to the stored login, so a logout or another account in a second tab stops this one at once.
 const usable=()=>access!==null&&now()<access.until&&session.getItem(key)===access.refresh;
 async function renew(){
  const e=epoch;
  return lock(key,async()=>{
   const refresh=session.getItem(key);if(!refresh||e!==epoch)throw new LoginRequired();
   const r=await post("/refresh",{refresh});
   if(r.status===401){if(session.getItem(key)===refresh)forget();throw new LoginRequired();}
   // Any other failure keeps the login, so being offline never signs anyone out.
   if(!r.ok)throw Error("login server unavailable");
   return keep(await r.json(),e);
  });
 }
 async function end(path){
  const refresh=session.getItem(key);
  if(path==="/logout")forget();
  if(!refresh)return true;
  try{const r=await post(path,{refresh});if(r.ok&&path!=="/logout")forget();return r.ok;}catch{return false;}
 }
 return {
  loggedIn:()=>session.getItem(key)!==null,
  current:token=>usable()&&access.token===token,
  // Returns the address to open. The page goes there itself; a desktop app opens the normal browser.
  async start(returnTo){
   const verifier=random(),state=random();
   pending.setItem(key,JSON.stringify({verifier,state,returnTo}));
   return server+"/login?"+new URLSearchParams({app,return_to:returnTo,state,challenge:await sha(verifier)});
  },
  // Pass the address that came back. Returns null when it is an ordinary visit.
  async finish(address){
   const q=new URL(address).searchParams,state=q.get("state");
   if(!state||!q.has("code")&&!q.has("error"))return null;
   let p=null;try{p=JSON.parse(pending.getItem(key));}catch{}
   if(!p||p.state!==state)return {ok:false,reason:"expired"};
   pending.removeItem(key);
   if(q.has("error"))return {ok:false,reason:q.get("error")};
   const e=++epoch,r=await post("/token",{code:q.get("code"),verifier:p.verifier,return_to:p.returnTo});
   if(!r.ok)return {ok:false,reason:"failed"};
   keep(await r.json(),e);return {ok:true};
  },
  async token(){
   if(usable())return access.token;
   running??=renew().finally(()=>{running=null;});
   return running;
  },
  logout:()=>end("/logout"),logoutEverywhere:()=>end("/logout-all"),deleteAccount:()=>end("/delete-account")
 };
}
