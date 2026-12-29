// Synthetic Google sign-in and sync server for browser tests. Same messages as google-login-kit, no network.
import {archiveFetch,archiveReferenceStore} from "../sync/archive-wire.mjs";
import {rotatingIdentityVerifier} from "../sync/web-identity.mjs";
import {makeOperation} from "../sync/protocol.mjs";
import {archiveAdapter} from "../sync/archive.mjs";
export const CONFIG={login:"https://login.invalid",sync:"https://sync.invalid/",returnTo:"https://app.invalid/tool/"};
const SUB="11111111-1111-4111-8111-111111111111",b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""),text=o=>b64(new TextEncoder().encode(JSON.stringify(o)));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
export async function fakeGoogleSync(core){
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]),{kty,crv,x,y}=await crypto.subtle.exportKey("jwk",pair.publicKey);
 const store=archiveReferenceStore(core),adapter=archiveAdapter(core),grants=new Map(),sessions=new Set(),w={online:true,calls:[],store};
 const access=async()=>{const t=Math.floor(Date.now()/1000),s=text({alg:"ES256",kid:"k"})+"."+text({iss:CONFIG.login,aud:"time-estimate",sub:SUB,iat:t,exp:t+900});return s+"."+b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},pair.privateKey,new TextEncoder().encode(s)));};
 const issue=async()=>{const refresh=random();sessions.add(refresh);return Response.json({access:await access(),expires_in:900,refresh});};
 async function loginServer(path,init){
  if(path==="/.well-known/jwks.json")return Response.json({keys:[{kty,crv,x,y,alg:"ES256",use:"sig",kid:"k"}]});
  const b=JSON.parse(init.body);
  if(path==="/token"){const g=grants.get(b.code);grants.delete(b.code);return g&&g===b64(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(b.verifier)))&&b.return_to===CONFIG.returnTo?issue():new Response(null,{status:401});}
  if(!sessions.delete(b.refresh))return new Response(null,{status:401});
  return path==="/refresh"?issue():Response.json({});
 }
 const handler=archiveFetch({core,archiveStore:store,verifyIdentity:rotatingIdentityVerifier({issuer:CONFIG.login,audience:"time-estimate",jwksUrl:CONFIG.login+"/.well-known/jwks.json",fetcher:u=>loginServer(new URL(u).pathname)})});
 w.fetcher=async(u,init={})=>{
  const url=new URL(u);w.calls.push(url.origin+url.pathname);if(!w.online)throw new TypeError("offline");
  return url.origin===CONFIG.login?loginServer(url.pathname,init):handler(new Request(u,init));
 };
 // What Google and the login server do: check the request, then return a one-time code.
 w.approve=address=>{const q=new URL(address).searchParams;if(q.get("app")!=="time-estimate"||q.get("return_to")!==CONFIG.returnTo)throw Error("login request");const code=random();grants.set(code,q.get("challenge"));return "?"+new URLSearchParams({code,state:q.get("state")});};
 w.endLogins=()=>sessions.clear();
 let n=0;w.otherDevice=async(record,baseRevision=0)=>store.push(SUB,await makeOperation({deviceId:"other",opId:"other-"+n++,baseRevision,record:{archiveVersion:1,id:record.id,status:"completed",record,trial:null}},adapter.validate));
 w.server=()=>store.pull(SUB,0,500).changes;
 return w;
}
