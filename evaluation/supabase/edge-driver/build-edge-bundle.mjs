// Build a DISABLED hosted bundle from the existing audited application modules.
 // No project references, secrets, actual data, network calls or deployment in this builder.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {resolve,dirname,relative} from "node:path";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../../../",import.meta.url));
const candidate=process.argv.length===4&&process.argv[3]==="--activation-candidate",google=process.argv.length===4&&process.argv[3]==="--google-candidate";
if(process.argv.length!==3&&!candidate&&!google)throw Error("supply a new empty output directory, optionally --activation-candidate or --google-candidate");
const out=resolve(process.argv[2]);
if(out===root||!relative(root,out)||existsSync(out))throw Error("new directory required");
mkdirSync(out,{recursive:true});
const write=(path,content)=>{const dest=resolve(out,path);if(relative(out,dest).startsWith(".."))throw Error("path");mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,content);};
const sources=[...(google?["sync/google-gateway.mjs","evaluation/supabase/google-activation.mjs"]:["sync/pilot-gateway.mjs","sync/owner-pilot-store.mjs","sync/owner-pilot-fixture.mjs"]),"sync/web-identity.mjs","sync/archive-wire.mjs","sync/fetch.mjs","sync/archive.mjs","sync/gateway.mjs","sync/protocol.mjs","evaluation/supabase/restricted-query.mjs","evaluation/supabase/edge-route.mjs"];
if(candidate)sources.push("evaluation/supabase/staging-activation.mjs");
for(const path of sources){
 const source=readFileSync(resolve(root,path),"utf8");
 for(const m of source.matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)){
  const dep=relative(root,resolve(dirname(resolve(root,path)),m[1])).replaceAll("\\","/");
  if(!sources.includes(dep))throw Error("unreviewed dependency: "+dep);
 }
 write(path,source);
}
const html=readFileSync(resolve(root,"index.html"),"utf8");
const matches=[...html.matchAll(/<script id="core">([\s\S]*?)<\/script>/g)];
if(matches.length!==1)throw Error("unexpected core boundary");
write("core.mjs",matches[0][1]+"\nexport {makeCore};\n");
write("deno.json",JSON.stringify({nodeModulesDir:"none",lock:{path:"deno.lock",frozen:true}},null,2)+"\n");
write("deno.lock",readFileSync(resolve(root,"evaluation/supabase/edge-driver/deno.lock"),"utf8"));
write("gateway.mjs",google?`// Composition only; constructing a pool does not initiate database traffic.
import pg from "npm:pg@8.23.1";
import {makeCore} from "./core.mjs";
import {googleGateway} from "./sync/google-gateway.mjs";
import {directPoolOptions,restrictedArchiveQuery} from "./evaluation/supabase/restricted-query.mjs";
import {stagingEdgeRoute} from "./evaluation/supabase/edge-route.mjs";
export function composeGateway({projectUrl,login,origins,password,ca,providerFetch=globalThis.fetch}){
 const pool=new pg.Pool(directPoolOptions({projectUrl,password,ca}));
 try{
  const handler=stagingEdgeRoute(googleGateway({login,origins,query:restrictedArchiveQuery(pool),core:makeCore(),providerFetch}));
  return {handler,close:()=>pool.end()};
 }catch{void pool.end();throw Error("sync configuration rejected");}
}
`:`// Composition only; constructing a pool does not initiate database traffic.
import pg from "npm:pg@8.23.1";
import {makeCore} from "./core.mjs";
import {pilotGateway} from "./sync/pilot-gateway.mjs";
import {directPoolOptions,restrictedArchiveQuery} from "./evaluation/supabase/restricted-query.mjs";
import {stagingEdgeRoute} from "./evaluation/supabase/edge-route.mjs";
export function composeGateway({projectUrl,origin,origins,allowedSubjects,password,ca,ownerFixtureOnly=false,providerFetch=globalThis.fetch}){
 const pool=new pg.Pool(directPoolOptions({projectUrl,password,ca}));
 try{
  const handler=stagingEdgeRoute(pilotGateway({projectUrl,origin,origins,allowedSubjects,ownerFixtureOnly,query:restrictedArchiveQuery(pool),core:makeCore(),providerFetch}));
  return {handler,close:()=>pool.end()};
 }catch{void pool.end();throw Error("staging configuration rejected");}
}
`);
write("index.ts",google?`// Google-login sync server; defaults to disabled until every setting is present.
import {composeGateway} from "./gateway.mjs";
import {googleActivation} from "./evaluation/supabase/google-activation.mjs";
const runtime=googleActivation((k: string)=>Deno.env.get(k),composeGateway);
Deno.serve(runtime.handler);
`:candidate?`// An explicit owner-only staging activation candidate; defaults to disabled.
import {composeGateway} from "./gateway.mjs";
import {stagingActivation} from "./evaluation/supabase/staging-activation.mjs";
const runtime=stagingActivation((k: string)=>Deno.env.get(k),composeGateway);
Deno.serve(runtime.handler);
`:`// Intentionally disabled. No secret access or DB connection; cannot enable by configuration alone.
import {composeGateway} from "./gateway.mjs";
if(typeof composeGateway!=="function")throw Error("bundle incomplete");
Deno.serve(()=>new Response(JSON.stringify({error:"staging_disabled"}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}}));
`);
write("smoke.mjs",`import {composeGateway} from "./gateway.mjs";
const {handler,close}=composeGateway({projectUrl:"https://synthetic.supabase.co",${google?`login:"https://login.synthetic.invalid",origins:["https://synthetic.invalid"]`:`origin:"https://synthetic.invalid",allowedSubjects:["11111111-1111-4111-8111-111111111111"]`},password:"synthetic-only-password-not-for-real-use",ca:"-----BEGIN CERTIFICATE-----\\nsynthetic-only",providerFetch:()=>{throw Error("network forbidden")}});
try{
 const r=await handler(new Request("https://synthetic.supabase.co/invalid"));
 if(r.status!==404)throw Error("route guard missing");
 const q=await handler(new Request("https://synthetic.supabase.co/tec-staging-sync/v3/push"));
 if(q.status!==403)throw Error("origin guard missing");
 console.log("Bundle composed; disabled routes tested without network or credentials.");
}finally{await close();}
`);
console.log((google?"Google-candidate":candidate?"Activation-candidate":"Disabled")+" Edge bundle generated; not deployed. Uses the committed reviewed Deno lock.");
