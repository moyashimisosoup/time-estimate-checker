// Offline evaluation of a configured asymmetric JWT issuer. No provider is contacted.
import {webcrypto} from "node:crypto";
const subtle=webcrypto.subtle;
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
    // Copy only public key parameters, after rejecting private material.
    // Import asynchronously once; failed imports remain permanently unusable.
    if(["p","q","dp","dq","qi","oth","priv"].some(name=>name in k))throw new Error("invalid public key");
    const alg=k.alg;
    const params=alg==="RS256"?{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"}:{name:"ECDSA",namedCurve:"P-256"};
    const publicJwk=alg==="RS256"?{kty:"RSA",n:k.n,e:k.e}:{kty:"EC",crv:"P-256",x:k.x,y:k.y};
    for(const field of alg==="RS256"?["n","e"]:["x","y"]){
      if(typeof publicJwk[field]!=="string")throw new Error("invalid public key");
      let bytes;
      try{bytes=decode(publicJwk[field]);}catch{throw new Error("invalid public key");}
      if(alg==="ES256"&&bytes.length!==32)throw new Error("invalid public key");
      if(alg==="RS256"&&bytes[0]===0)throw new Error("invalid public key");
      if(alg==="RS256"&&field==="n"&&((bytes.length-1)*8+32-Math.clz32(bytes[0]))<2048)throw new Error("weak public key");
    }
    const key=subtle.importKey("jwk",publicJwk,params,false,["verify"]).then(imported=>{
      if(alg==="RS256"&&imported.algorithm.modulusLength<2048)return null;
      return imported;
    },()=>null);
    keys.set(k.kid,{alg,key});
  }
  return async token=>{
    try{
      if(typeof token!=="string"||token.length>8192)fail();
      const parts=token.split(".");if(parts.length!==3)fail();
      const [h,p,s]=parts,header=parse(h),claims=parse(p),key=keys.get(header.kid);
      if(!key||header.alg!==key.alg||header.crit!==undefined||header.jku!==undefined||header.jwk!==undefined||header.x5u!==undefined||header.b64!==undefined)fail();
      const signature=decode(s);
      if(key.alg==="ES256"&&signature.length!==64)fail();
      const imported=await key.key;
      if(!imported||!await subtle.verify(key.alg==="ES256"?{name:"ECDSA",hash:"SHA-256"}:{name:"RSASSA-PKCS1-v1_5"},imported,signature,Buffer.from(h+"."+p,"ascii")))fail();
      const t=now(),aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
      if(!Number.isFinite(t)||claims.iss!==issuer||!aud.includes(audience)||!uuid(claims.sub)||
         !Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||claims.iat>t+leeway||claims.exp<=t-leeway||
         claims.exp<=claims.iat||claims.exp-claims.iat>maxLifetime||
         (claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>t+leeway)))fail();
      return {subject:claims.sub.toLowerCase()};
    }catch{return null;}
  };
}
