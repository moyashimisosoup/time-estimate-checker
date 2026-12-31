// Fail-closed entrypoint gate for the Google-login sync server. Defaults to disabled.
// No secret material in source or logs. The hosted function must accept requests without a
// Supabase session (verify_jwt off): the gateway checks the login server's proof itself.
import {exactOrigin} from "../../sync/google-gateway.mjs";
const json=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"}});
const disabled=()=>json(503,"sync_disabled");
const need=x=>{if(!x)throw Error("sync activation rejected");};
const provider=x=>typeof x==="string"&&/^https:\/\/[a-z0-9-]{1,63}\.supabase\.co\/?$/.test(x)?x.replace(/\/$/,""):null;
export function googleActivation(readEnv,compose){
 const fallback={enabled:false,handler:disabled,close:async()=>{}};
 if(typeof readEnv!=="function"||typeof compose!=="function")return fallback;
 try{
  if(readEnv("TEC_SYNC_ACTIVATION")!=="google-login-v1")return fallback;
  const projectUrl=provider(readEnv("SUPABASE_URL")),expected=provider(readEnv("TEC_SYNC_EXPECTED_PROJECT_URL"));
  need(projectUrl&&projectUrl===expected);
  const login=readEnv("TEC_SYNC_LOGIN_ORIGIN");need(exactOrigin(login)&&login!==projectUrl);
  const origins=JSON.parse(readEnv("TEC_SYNC_ALLOWED_ORIGINS")??"null");
  need(Array.isArray(origins)&&origins.length>=1&&origins.length<=2&&origins.every(exactOrigin)&&new Set(origins).size===origins.length);
  const password=readEnv("TEC_RUNTIME_DB_PASSWORD"),ca=readEnv("TEC_RUNTIME_DB_CA");
  need(typeof password==="string"&&password.length>=32&&password.length<=1024&&typeof ca==="string"&&ca.length<=40000&&ca.includes("-----BEGIN CERTIFICATE-----")&&ca.includes("-----END CERTIFICATE-----"));
  const runtime=compose({projectUrl,login,origins,password,ca});
  need(typeof runtime?.handler==="function"&&typeof runtime?.close==="function");
  return {enabled:true,handler:async req=>{try{return await runtime.handler(req);}catch{return json(503,"sync_unavailable");}},close:()=>runtime.close()};
 }catch{return fallback;}
}
