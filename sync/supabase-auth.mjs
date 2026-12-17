// Optional Supabase SDK boundary. No SDK import, project credentials or automatic mounting.
import {accountController} from "./account.mjs";
import {rotatingIdentityVerifier} from "./web-identity.mjs";
const ok=(v,m)=>{if(!v)throw Error(m);};
const emailValid=e=>typeof e==="string"&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const otpValid=t=>typeof t==="string"&&/^[0-9]{6,10}$/.test(t);
export function supabaseAuthAdapter({createClient,projectUrl,publishableKey,baseUrl,outbox,archiveAdapter,sessionFence,providerFetch=globalThis.fetch,apiFetch=globalThis.fetch,now=()=>Date.now()/1000}){
 const project=new URL(projectUrl);
 ok(project.protocol==="https:"&&/^[a-z0-9-]+\.supabase\.co$/.test(project.hostname)&&!project.port&&!project.username&&!project.password&&project.pathname==="/"&&!project.search&&!project.hash,"invalid provider configuration");
 ok(typeof publishableKey==="string"&&/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(publishableKey),"publishable key required");
 ok(typeof createClient==="function"&&typeof providerFetch==="function"&&typeof apiFetch==="function"&&typeof sessionFence?.rotate==="function"&&typeof sessionFence?.isCurrent==="function","missing authentication adapter");
 const api=new URL(baseUrl);
 ok(api.protocol==="https:"&&!api.username&&!api.password&&!api.search&&!api.hash&&(api.pathname==="/"&&api.origin!==project.origin||api.origin===project.origin&&api.pathname==="/functions/v1/tec-staging-sync/"),"invalid sync endpoint");
 const issuer=project.origin+"/auth/v1",audience="authenticated";
 const boundedFetch=(input,init={})=>{
  const target=new URL(typeof input==="string"||input instanceof URL?input:input.url);
  ok(target.origin===project.origin&&target.pathname.startsWith("/auth/v1/"),"provider endpoint rejected");
  return providerFetch(input,{...init,redirect:"error",credentials:"omit",cache:"no-store"});
 };
 const client=createClient(project.origin,publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:boundedFetch}});
 const auth=client?.auth;
 ok(["signInWithOtp","verifyOtp","refreshSession","getUser","signOut"].every(k=>typeof auth?.[k]==="function"),"SDK contract missing");
 const verify=rotatingIdentityVerifier({issuer,audience,jwksUrl:issuer+"/.well-known/jwks.json",fetcher:boundedFetch,now,leeway:0,includeExpiry:true});
 const controller=accountController({issuer,audience,verifyIdentity:verify,outbox,baseUrl:api.href,fetcher:apiFetch,validate:archiveAdapter.validate,wireVersion:3,archiveAdapter,sessionFence,requireExpiry:true,now});
 let subject=null,email=null,active=null,generation=0,closing=false,handle=null;
 function guard(g){ok(g===generation&&!closing,"authentication cancelled");}
 function localClear(){subject=null;email=null;handle=null;controller.signOut();}
 async function revoke(){
  try{const r=await auth.signOut({scope:"local"});return !r?.error;}catch{return false;}
 }
 function run(fn){
  ok(!active&&!closing,"authentication busy");
  const g=generation;
  const p=Promise.resolve().then(()=>{guard(g);return fn(g);}).catch(()=>{throw Error("authentication operation failed; retry or sign out");});
  active=p;
  return p.finally(()=>{if(active===p)active=null;});
 }
 async function bind(result,g,expected=null,prior=null){
  guard(g);ok(!result?.error,"provider rejected");
  const token=result?.data?.session?.access_token;ok(typeof token==="string"&&token.length<=8192,"missing access token");
  const identity=await verify(token);guard(g);ok(identity&&(!expected||identity.subject===expected),"wrong account");
  const who=await auth.getUser(token);guard(g);
  ok(!who?.error&&who?.data?.user?.id?.toLowerCase()===identity.subject,"provider identity mismatch");
  if(prior)ok(controller.current()===prior,"session changed");
  const session=await controller.signIn(token);guard(g);
  subject=identity.subject;handle=session;return session;
 }
 return {
  current:()=>controller.current(),
  async requestCode(address){
   ok(emailValid(address)&&!subject&&!controller.current(),"sign out before requesting a code");
   return run(async g=>{
    email=null;
    const r=await auth.signInWithOtp({email:address,options:{shouldCreateUser:false}});guard(g);ok(!r?.error,"code request rejected");email=address;
   });
  },
  async verifyCode(code){
   ok(otpValid(code)&&email&&!subject,"request a code first");
   return run(async g=>{
    try{return await bind(await auth.verifyOtp({email,token:code,type:"email"}),g);}
    catch(e){if(g===generation){localClear();await revoke();}throw e;}
    finally{email=null;}
   });
  },
  async refresh(){
   const prior=controller.current(),expected=subject;
   ok(prior&&prior===handle&&expected,"sign in again");
   return run(async g=>{
    try{return await bind(await auth.refreshSession(),g,expected,prior);}
    catch(e){if(g===generation){localClear();await revoke();}throw e;}
   });
  },
  async signOut(){
   ok(!closing,"sign-out busy");closing=true;generation++;
   let local=true;
   try{try{localClear();}catch{local=false;}if(active)await active.catch(()=>{});
    return {local,providerRevoked:await revoke()};
   }finally{closing=false;}
  }
 };
}
