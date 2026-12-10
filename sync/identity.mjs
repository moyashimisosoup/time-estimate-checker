// Offline evaluation of a configured asymmetric JWT issuer. No provider is contacted.
import {createPublicKey,verify} from "node:crypto";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const fail=()=>{throw new Error("unauthenticated");};
const decode=s=>{if(!/^[A-Za-z0-9_-]+$/.test(s))fail();const b=Buffer.from(s,"base64url");if(b.toString("base64url")!==s)fail();return b;};
const parse=s=>{const x=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decode(s)));if(!x||typeof x!=="object"||Array.isArray(x))fail();return x;};
export function identityVerifier({issuer,audience,jwks,now=()=>Date.now()/1000,leeway=30,maxLifetime=3600}){
  if(typeof issuer!=="string"||!issuer.startsWith("https://")||typeof audience!=="string"||!audience||
     !Number.isInteger(leeway)||leeway<0||leeway>60||!Number.isInteger(maxLifetime)||maxLifetime<1||!Array.isArray(jwks?.keys)||!jwks.keys.length)throw new Error("invalid identity configuration");
  const keys=new Map();
  for(const k of jwks.keys){
    if(typeof k.kid!=="string"||!k.kid||keys.has(k.kid)||!["RS256","ES256"].includes(k.alg)||k.use&&k.use!=="sig"||k.key_ops&&!k.key_ops.includes("verify")||"d" in k||
      (k.alg==="RS256"&&k.kty!=="RSA")||(k.alg==="ES256"&&(k.kty!=="EC"||k.crv!=="P-256")))throw new Error("invalid public key");
    const key=createPublicKey({key:k,format:"jwk"});
    if(k.alg==="RS256"&&key.asymmetricKeyDetails.modulusLength<2048)throw new Error("weak public key");
    keys.set(k.kid,{alg:k.alg,key});
  }
  return async token=>{
    try{
      if(typeof token!=="string"||token.length>8192)fail();
      const parts=token.split(".");if(parts.length!==3)fail();
      const [h,p,s]=parts,header=parse(h),claims=parse(p),key=keys.get(header.kid);
      if(!key||header.alg!==key.alg||header.crit!==undefined||header.jku!==undefined||header.jwk!==undefined||header.x5u!==undefined||header.b64!==undefined)fail();
      const signature=decode(s),opts=key.alg==="ES256"?{key:key.key,dsaEncoding:"ieee-p1363"}:key.key;
      if(key.alg==="ES256"&&signature.length!==64)fail();
      if(!verify("sha256",Buffer.from(h+"."+p,"ascii"),opts,signature))fail();
      const t=now(),aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
      if(!Number.isFinite(t)||claims.iss!==issuer||!aud.includes(audience)||!uuid(claims.sub)||
         !Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||claims.iat>t+leeway||claims.exp<=t-leeway||
         claims.exp<=claims.iat||claims.exp-claims.iat>maxLifetime||
         (claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>t+leeway)))fail();
      return {subject:claims.sub.toLowerCase()};
    }catch{return null;}
  };
}
