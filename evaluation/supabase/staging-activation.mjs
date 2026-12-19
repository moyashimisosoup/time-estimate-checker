// Explicit, fail-closed staging entrypoint gate. No secret material in source/logs.
// The default disabled bundle does NOT include this module at all.
const disabled=()=>new Response(JSON.stringify({error:"staging_disabled"}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"}});
const need=x=>{if(!x)throw Error("staging activation rejected");};
const provider=x=>typeof x==="string"&&/^https:\/\/[a-z0-9-]{1,63}\.supabase\.co\/?$/.test(x)?x.replace(/\/$/,""):null;
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
function origin(x){
 if(typeof x!=="string")return false;
 if(x==="https://time-estimate-checker.local")return true;
 try{const u=new URL(x);return u.protocol==="https:"&&u.origin===x&&!u.port&&!u.username&&!u.password&&u.hostname.includes(".")&&!u.hostname.endsWith(".github.io")&&u.hostname!=="github.io"&&!u.hostname.endsWith(".local")&&!u.hostname.endsWith(".supabase.co")&&!/^\d/.test(u.hostname);}catch{return false;}
}
export function stagingActivation(readEnv,compose){
 const fallback={enabled:false,handler:disabled,close:async()=>{}};
 if(typeof readEnv!=="function"||typeof compose!=="function")return fallback;
 try{
  if(readEnv("TEC_SYNC_ACTIVATION")!=="owner-pilot-fixture-v1")return fallback;
  const projectUrl=provider(readEnv("SUPABASE_URL")),expected=provider(readEnv("TEC_SYNC_EXPECTED_PROJECT_URL"));
  need(projectUrl&&expected&&projectUrl===expected);
  const origins=JSON.parse(readEnv("TEC_SYNC_ALLOWED_ORIGINS")??"null");
  need(Array.isArray(origins)&&origins.length>=1&&origins.length<=2&&origins.every(origin)&&new Set(origins).size===origins.length);
  const subject=readEnv("TEC_SYNC_ALLOWED_SUBJECT");need(uuid(subject)); // exactly one pre-provisioned user for pilot
  const password=readEnv("TEC_RUNTIME_DB_PASSWORD"),ca=readEnv("TEC_RUNTIME_DB_CA");
  need(typeof password==="string"&&password.length>=32&&password.length<=1024&&typeof ca==="string"&&ca.length<=40000&&ca.includes("-----BEGIN CERTIFICATE-----")&&ca.includes("-----END CERTIFICATE-----"));
  const runtime=compose({projectUrl,origins,allowedSubjects:[subject],password,ca,ownerFixtureOnly:true});
  need(typeof runtime?.handler==="function"&&typeof runtime?.close==="function");
  return {enabled:true,handler:async req=>{try{return await runtime.handler(req);}catch{return new Response(JSON.stringify({error:"staging_unavailable"}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"}});}},close:()=>runtime.close()};
 }catch{return fallback;}
}
