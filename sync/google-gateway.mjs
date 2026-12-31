// Server-only composition for accounts of the Google login server (google-login-kit).
// Does not create resources, listen on a socket, or load a DB driver/credentials.
// Who may have an account is decided there (MAX_ACCOUNTS); here every request needs its signed proof.
import {rotatingIdentityVerifier} from "./web-identity.mjs";
import {archiveFetch} from "./archive-wire.mjs";
import {postgresStore} from "./gateway.mjs";
const ok=(v,m)=>{if(!v)throw Error(m);};
export function exactOrigin(x){
 if(typeof x!=="string")return false;
 try{const u=new URL(x);return u.protocol==="https:"&&u.origin===x&&!u.port&&u.hostname.includes(".")&&!/^[\d.]+$/.test(u.hostname);}catch{return false;}
}
export function googleGateway({login,app="time-estimate",origins,query,core,providerFetch=globalThis.fetch,now=()=>Date.now()/1000}){
 ok(exactOrigin(login)&&!login.endsWith(".local"),"exact login server required");
 ok(Array.isArray(origins)&&origins.length>=1&&origins.length<=2&&new Set(origins).size===origins.length&&origins.every(o=>exactOrigin(o)&&o!==login),"exact app origins required");
 ok(typeof query==="function"&&typeof providerFetch==="function"&&typeof now==="function","server adapters required");
 const verifyIdentity=rotatingIdentityVerifier({issuer:login,audience:app,jwksUrl:login+"/.well-known/jwks.json",fetcher:providerFetch,leeway:5,maxLifetime:900,now});
 const store=postgresStore(query,{archive:true});
 // At most 8 operations of <= 900KB per response; the client follows the returned cursor.
 const archiveStore={push:(id,op)=>store.push(id,op),pull:(id,cursor,limit)=>store.pull(id,cursor,Math.min(limit,8))};
 const handler=archiveFetch({core,archiveStore,allowedOrigins:origins,verifyIdentity});
 return async request=>{
  // CORS is not authorization; this only stops accidental use from another page.
  if(!origins.includes(request.headers.get("origin")))return new Response(JSON.stringify({error:"forbidden"}),{status:403,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"}});
  return handler(request);
 };
}
