import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {signInCredential,supabaseAuthAdapter} from "../sync/supabase-auth.mjs";
import {pendingLogin} from "../sync/auth-panel.mjs";
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",projectUrl="https://synthetic.supabase.co",issuer=projectUrl+"/auth/v1",now=2000000000;
const pair=generateKeyPairSync("ec",{namedCurve:"P-256"}),jwk={...pair.publicKey.export({format:"jwk"}),alg:"ES256",kid:"test"};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const token=sub=>{const body=enc({alg:"ES256",kid:"test"})+"."+enc({iss:issuer,aud:"authenticated",sub,iat:now-1,exp:now+100});return body+"."+sign("sha256",Buffer.from(body),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");};
function fixture(){
 const map=new Map(),calls=[],providerCalls=[];let subject=A,user=A,mail="synthetic@example.invalid",failLogout=false,delay=null,options,epoch=0;
 const sessionFence={rotate:()=>++epoch,isCurrent:e=>e===epoch};
 const session=()=>({data:{session:{access_token:token(subject),refresh_token:"synthetic-refresh"}}});
 const auth={
  async signInWithOtp(x){calls.push(["otp",x]);return {data:{}};},
  async verifyOtp(x){calls.push(["verify",x]);if(delay)await delay;return session();},
  async refreshSession(){calls.push(["refresh"]);return session();},
  async getUser(t){calls.push(["user",t]);return {data:{user:{id:user,email:mail}}};},
  async signOut(x){calls.push(["logout",x]);return {error:failLogout?Error("offline"):null};}
 };
 const outbox={read:async k=>structuredClone(map.get(k)??null),compareAndSet:async(k,v,s)=>{if((map.get(k)?.version??0)!==v)return false;map.set(k,structuredClone({version:v+1,snapshot:s}));return true;}};
 const config={createClient:(url,key,o)=>{options=o;return {auth};},projectUrl,publishableKey:"sb_publishable_synthetic_only",baseUrl:"https://sync.evaluation.invalid/",outbox,archiveAdapter:{validate:()=>{}},sessionFence,now:()=>now,providerFetch:async(url,init)=>{providerCalls.push([url,init]);return new Response(JSON.stringify({keys:[jwk]}));},apiFetch:async()=>{throw Error("unexpected API");}};
 return {config,adapter:supabaseAuthAdapter(config),map,calls,providerCalls,getOptions:()=>options,setSubject:s=>{subject=s;user=s;},setUser:s=>user=s,setMail:s=>mail=s,failLogout:()=>failLogout=true,delay:p=>delay=p};
}
test("SDK OTP contract, no signup or persisted session, same account refresh and local logout",async()=>{
 const f=fixture(),a=f.adapter;
 assert.deepEqual(f.getOptions().auth,{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false});
 await assert.rejects(a.verifyCode("123456"),/request a code/);
 await a.requestCode("synthetic@example.invalid");assert.deepEqual(f.calls[0],["otp",{email:"synthetic@example.invalid",options:{shouldCreateUser:false}}]);
 const s=await a.verifyCode("123456");assert.equal(a.current(),s);
 assert.equal(f.map.size,1);const s2=await a.refresh();assert.equal(a.current(),s2);assert.equal(f.map.size,1);
 await assert.rejects(s.status(),/session changed/);
 assert.equal(f.providerCalls.length,1);assert.equal(f.providerCalls[0][0],issuer+"/.well-known/jwks.json");
 assert.throws(()=>f.getOptions().global.fetch("https://evil.invalid/auth/v1/token"),/rejected/);
 assert.deepEqual(await a.signOut(),{local:true,providerRevoked:true});assert.equal(a.current(),null);
 assert.deepEqual(f.calls.at(-1),["logout",{scope:"local"}]);
 assert(!JSON.stringify([...f.map.values()]).includes("synthetic-refresh"));
});
test("refresh cannot switch account and provider user mismatch fails closed",async()=>{
 const f=fixture(),a=f.adapter;await a.requestCode("synthetic@example.invalid");await a.verifyCode("123456");f.setSubject(B);
 await assert.rejects(a.refresh(),/authentication operation failed/);assert.equal(a.current(),null);assert.equal(f.map.size,1);
 await a.requestCode("synthetic@example.invalid");f.setUser(A);
 await assert.rejects(a.verifyCode("123456"),/authentication operation failed/);assert.equal(a.current(),null);assert.equal(f.map.size,1);
});
test("signout cancels in-flight verification and reports remote logout failure",async()=>{
 const f=fixture(),a=f.adapter;await a.requestCode("synthetic@example.invalid");let release;f.delay(new Promise(r=>release=r));
 const pending=a.verifyCode("123456"),rejected=assert.rejects(pending,/authentication operation failed/);await Promise.resolve();
 f.failLogout();const logout=a.signOut();assert.equal(a.current(),null);release();await rejected;
 assert.deepEqual(await logout,{local:true,providerRevoked:false});assert.equal(f.map.size,0);
});
test("configuration refuses secret keys and non-provider domains",()=>{
 const f=fixture();assert.throws(()=>supabaseAuthAdapter({...f.config,publishableKey:"sb_secret_private"}),/publishable key/);
 assert.throws(()=>supabaseAuthAdapter({...f.config,projectUrl:"https://evil.invalid"}),/provider configuration/);
});

test("same-project Edge pilot pins exact sync route without widening provider auth",async()=>{
 const f=fixture(),calls=[],baseUrl=projectUrl+"/functions/v1/tec-staging-sync/";
 const a=supabaseAuthAdapter({...f.config,baseUrl,apiFetch:async(u,opts)=>{
  calls.push([u.href,opts]);return Response.json({changes:[],cursor:0,hasMore:false});
 }});
 await a.requestCode("synthetic@example.invalid");
 const s=await a.verifyCode("123456");await s.sync();
 assert.equal(calls[0][0],baseUrl+"v3/pull");
 assert.match(calls[0][1].headers.Authorization,/^Bearer /);
 assert.throws(()=>f.getOptions().global.fetch(baseUrl+"v3/pull"),/rejected/);
 for(const u of [projectUrl+"/",projectUrl+"/functions/v1/other/",baseUrl+"extra/","https://other.supabase.co/functions/v1/tec-staging-sync/"]){
  assert.throws(()=>supabaseAuthAdapter({...f.config,baseUrl:u}),/invalid sync endpoint/);
 }
});

const hash="ab12".repeat(14),link=(q,base=projectUrl+"/auth/v1/verify")=>base+"?"+q;
test("a pasted sign-in link is read as text and bound to the requested address",async()=>{
 const f=fixture(),a=f.adapter,value=link("token="+hash+"&type=magiclink&redirect_to=http://localhost:3000");
 await assert.rejects(a.verifyCode(value),/request a code/);
 await a.requestCode("Synthetic@example.invalid");const s=await a.verifyCode(" "+value+"\n");assert.equal(a.current(),s);
 assert.deepEqual(f.calls.find(x=>x[0]==="verify"),["verify",{token_hash:hash,type:"email"}]);
 assert(f.providerCalls.every(x=>x[0]===issuer+"/.well-known/jwks.json"),"link never fetched");
 const other=fixture();other.setMail("someone@example.invalid");await other.adapter.requestCode("synthetic@example.invalid");
 await assert.rejects(other.adapter.verifyCode(value),/authentication operation failed/);
 assert.equal(other.adapter.current(),null);assert.equal(other.map.size,0);assert.equal(other.calls.at(-1)[0],"logout");
});
test("a reloaded page resumes the sent mail without another one, and a failed try keeps only the address",async()=>{
 const f=fixture(),a=f.adapter,value=link("token="+hash+"&type=magiclink");
 assert.throws(()=>a.resumeCode("not-an-address"));a.resumeCode("synthetic@example.invalid");assert.equal(f.calls.length,0,"nothing sent");
 f.setUser(B);await assert.rejects(a.verifyCode(value),/authentication operation failed/);assert.equal(a.current(),null);
 f.setUser(A);const s=await a.verifyCode(value);assert.equal(a.current(),s);assert(!f.calls.some(c=>c[0]==="otp"));
 assert.throws(()=>a.resumeCode("synthetic@example.invalid"),/sign out/);
 const other=fixture();other.setMail("someone@example.invalid");other.adapter.resumeCode("synthetic@example.invalid");
 await assert.rejects(other.adapter.verifyCode(value),/authentication operation failed/);
 const left=fixture();left.adapter.resumeCode("synthetic@example.invalid");await left.adapter.signOut();await assert.rejects(left.adapter.verifyCode(value),/request a code/);
});
test("the pending login holds only an address and a time, and expires",()=>{
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};let t=1000000;
 const p=pendingLogin({storage,now:()=>t});assert.equal(p.load(),null);p.save("synthetic@example.invalid");
 assert.deepEqual(Object.keys(JSON.parse([...m.values()][0])),["email","sentAt"]);t+=3599999;assert.equal(p.load().email,"synthetic@example.invalid");
 t+=1;assert.equal(p.load(),null);assert.equal(m.size,0);
 for(const bad of ["5","{}","broken",'{"email":1,"sentAt":1}','{"email":"x@example.invalid","sentAt":99999999999999}']){m.set("time-estimate-checker.sync-login-pending.v1",bad);assert.equal(p.load(),null);}
 const denied=pendingLogin({storage:{getItem(){throw Error();},setItem(){throw Error();},removeItem(){throw Error();}}});denied.save("x");assert.equal(denied.load(),null);denied.clear();
});
test("links from other places or of other kinds are refused before any request",()=>{
 const good="token="+hash+"&type=magiclink";
 assert.deepEqual(signInCredential("123456",projectUrl),{token:"123456"});
 assert.deepEqual(signInCredential(link(good),projectUrl),{token_hash:hash});
 for(const v of ["","12345",null,"https://evil.invalid/auth/v1/verify?"+good,link(good,"http://synthetic.supabase.co/auth/v1/verify"),link(good,"https://x@synthetic.supabase.co/auth/v1/verify"),link(good,projectUrl+"/auth/v1/verify/extra"),link(good,projectUrl+".evil.invalid/auth/v1/verify"),
  link("token="+hash+"&type=invite"),link("token="+hash+"&type=recovery"),link("token="+hash),link("type=magiclink"),link("token=short&type=magiclink"),link(good+"&token="+hash),link(good)+"#access_token=x",link(good+"&x="+"y".repeat(2048))])
  assert.equal(signInCredential(v,projectUrl),null,String(v).slice(0,90));
});
