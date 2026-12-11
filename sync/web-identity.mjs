// Provider-neutral WebCrypto JWT verification. No provider is selected by this module.
const ok=(v,m="unauthenticated")=>{if(!v)throw Error(m);};
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const decode=s=>{
 ok(typeof s==="string"&&/^[A-Za-z0-9_-]+$/.test(s)&&s.length%4!==1);
 const bin=atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4));
 ok(btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")===s);
 return Uint8Array.from(bin,c=>c.charCodeAt(0));
};
const object=s=>{const x=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decode(s)));ok(x&&typeof x==="object"&&!Array.isArray(x));return x;};
const algs={RS256:{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},ES256:{name:"ECDSA",namedCurve:"P-256",hash:"SHA-256"}};
function secureURL(value){
 const u=new URL(value);ok(u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash,"invalid HTTPS configuration");return u;
}
function configuration({issuer,audience,now,leeway,maxLifetime}){
 secureURL(issuer);ok(typeof audience==="string"&&audience.length>0&&typeof now==="function"&&Number.isInteger(leeway)&&leeway>=0&&leeway<=60&&Number.isInteger(maxLifetime)&&maxLifetime>=1,"invalid identity configuration");
}
function parse(token){
 ok(typeof token==="string"&&token.length<=8192);
 const p=token.split(".");ok(p.length===3);
 const h=object(p[0]),claims=object(p[1]);
 ok(Object.hasOwn(algs,h.alg)&&typeof h.kid==="string"&&h.kid.length>0&&h.kid.length<=256&&["crit","jku","jwk","x5u","b64"].every(k=>!Object.hasOwn(h,k)));
 const sig=decode(p[2]);ok(h.alg!=="ES256"||sig.length===64);
 return {header:h,claims,sig,data:new TextEncoder().encode(p[0]+"."+p[1])};
}
async function importKeys(jwks){
 ok(Array.isArray(jwks?.keys)&&jwks.keys.length>0&&jwks.keys.length<=32,"invalid key set");
 const keys=new Map();
 for(const k of jwks.keys){
  ok(k&&typeof k.kid==="string"&&k.kid.length>0&&k.kid.length<=256&&!keys.has(k.kid)&&Object.hasOwn(algs,k.alg)&&(!k.use||k.use==="sig")&&(!k.key_ops||Array.isArray(k.key_ops)&&k.key_ops.includes("verify"))&&["d","p","q","dp","dq","qi","oth","k"].every(x=>!Object.hasOwn(k,x)),"invalid public key");
  ok(k.alg==="RS256"?k.kty==="RSA":k.kty==="EC"&&k.crv==="P-256","invalid public key");
  const key=await crypto.subtle.importKey("jwk",k,algs[k.alg],false,["verify"]);
  ok(k.alg!=="RS256"||key.algorithm.modulusLength>=2048,"weak public key");
  keys.set(k.kid,{alg:k.alg,key});
 }
 return keys;
}
async function verifyParsed(p,keys,{issuer,audience,now,leeway,maxLifetime,includeExpiry=false}){
 const key=keys.get(p.header.kid),c=p.claims,t=now(),aud=Array.isArray(c.aud)?c.aud:[c.aud];
 ok(key&&key.alg===p.header.alg);
 ok(Number.isFinite(t)&&c.iss===issuer&&aud.includes(audience)&&uuid(c.sub)&&Number.isSafeInteger(c.iat)&&Number.isSafeInteger(c.exp)&&c.iat<=t+leeway&&c.exp>t-leeway&&c.exp>c.iat&&c.exp-c.iat<=maxLifetime&&(c.nbf===undefined||Number.isSafeInteger(c.nbf)&&c.nbf<=t+leeway));
 ok(await crypto.subtle.verify(key.alg==="ES256"?{name:"ECDSA",hash:"SHA-256"}:{name:"RSASSA-PKCS1-v1_5"},key.key,p.sig,p.data));
 return {subject:c.sub.toLowerCase(),...(includeExpiry?{expiresAt:c.exp}:{})};
}
export async function webIdentityVerifier({issuer,audience,jwks,now=()=>Date.now()/1000,leeway=30,maxLifetime=3600,includeExpiry=false}){
 const config={issuer,audience,now,leeway,maxLifetime,includeExpiry};configuration(config);
 const keys=await importKeys(jwks);
 return async token=>{try{return await verifyParsed(parse(token),keys,config);}catch{return null;}};
}
// Server-side only: fixed same-origin JWKS endpoint, bounded cache and unknown-kid refresh.
// No token is transmitted to the key endpoint. No stale-key fallback after expiry.
export function rotatingIdentityVerifier({issuer,audience,jwksUrl,fetcher=globalThis.fetch,now=()=>Date.now()/1000,leeway=30,maxLifetime=3600,ttl=300,minRefresh=15,includeExpiry=false}){
 const config={issuer,audience,now,leeway,maxLifetime,includeExpiry};configuration(config);
 const url=secureURL(jwksUrl);
 ok(url.origin===secureURL(issuer).origin&&typeof fetcher==="function"&&Number.isInteger(ttl)&&ttl>=1&&ttl<=300&&Number.isInteger(minRefresh)&&minRefresh>=1&&minRefresh<=ttl,"invalid key refresh configuration");
 let cache=null,loading=null,lastAttempt=-Infinity;
 async function refresh(){
  if(loading)return loading;
  const t=now();ok(Number.isFinite(t)&&t>=lastAttempt+minRefresh,"key refresh throttled");lastAttempt=t;
  loading=(async()=>{
   const r=await fetcher(url.href,{method:"GET",credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
   ok(r.ok&&r.body?.getReader,"key endpoint unavailable");
   const reader=r.body.getReader(),dec=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>131072){await reader.cancel();throw Error("key set too large");}raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{reader.releaseLock();}
   const keys=await importKeys(JSON.parse(raw));const loaded=now();ok(Number.isFinite(loaded)&&loaded>=t);
   cache={keys,loaded,expires:loaded+ttl};return cache;
  })();
  try{return await loading;}finally{loading=null;}
 }
 return async token=>{
  try{
   const p=parse(token),t=now();ok(Number.isFinite(t));
   // Reject a wrong issuer/audience before any key lookup.
   ok(p.claims.iss===issuer&&(Array.isArray(p.claims.aud)?p.claims.aud:[p.claims.aud]).includes(audience));
   let c=cache;
   if(!c||t<c.loaded||t>=c.expires)c=await refresh();
   else if(!c.keys.has(p.header.kid)&&t>=lastAttempt+minRefresh)c=await refresh();
   ok(now()>=c.loaded&&now()<c.expires);
   return await verifyParsed(p,c.keys,config);
  }catch{return null;}
 };
}
