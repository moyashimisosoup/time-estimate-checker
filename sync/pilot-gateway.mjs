// Server-only composition for a small explicitly provisioned staging pilot.
// Does not create resources, listen on a socket, or load a DB driver/credentials.
import {rotatingIdentityVerifier} from "./web-identity.mjs";
import {archiveFetch} from "./archive-wire.mjs";
import {postgresStore} from "./gateway.mjs";
import {ownerFixtureStore} from "./owner-pilot-store.mjs";
const ok=(v,m)=>{if(!v)throw Error(m);};
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function pilotGateway({projectUrl,origin,origins,allowedSubjects,query,core,ownerFixtureOnly=false,providerFetch=globalThis.fetch,now=()=>Date.now()/1000}){
 const project=new URL(projectUrl);
 const frontOrigins=origins===undefined?[origin]:origins;
 ok(project.protocol==="https:"&&/^[a-z0-9-]+\.supabase\.co$/.test(project.hostname)&&project.href===project.origin+"/"&&!project.port&&!project.username&&!project.password,"invalid provider");
 ok((origins===undefined||origin===undefined)&&Array.isArray(frontOrigins)&&frontOrigins.length>=1&&frontOrigins.length<=2&&new Set(frontOrigins).size===frontOrigins.length,"exact pilot origins required");
 for(const value of frontOrigins){const front=new URL(value);ok(front.protocol==="https:"&&value===front.origin&&!front.username&&!front.password&&front.origin!==project.origin,"exact dedicated frontend origin required");}
 ok(Array.isArray(allowedSubjects)&&allowedSubjects.length>=1&&allowedSubjects.length<=10&&allowedSubjects.every(uuid)&&new Set(allowedSubjects.map(x=>x.toLowerCase())).size===allowedSubjects.length,"explicit pilot subjects required");
 ok(typeof query==="function"&&typeof providerFetch==="function"&&typeof now==="function","server adapters required");
 const allow=new Set(allowedSubjects.map(x=>x.toLowerCase())),issuer=project.origin+"/auth/v1";
 const verify=rotatingIdentityVerifier({issuer,audience:"authenticated",jwksUrl:issuer+"/.well-known/jwks.json",fetcher:providerFetch,leeway:0,now});
 const rawStore=postgresStore(query,{archive:true});
 const store=ownerFixtureOnly?ownerFixtureStore(rawStore):rawStore;
 // Cap page count as well as the per-operation byte limit; the client can request more
 // pages using the returned cursor. At most 8 operations of <= 900KB per response.
 const archiveStore={push:(id,op)=>store.push(id,op),pull:(id,cursor,limit)=>store.pull(id,cursor,Math.min(limit,8))};
 const handler=archiveFetch({core,archiveStore,allowedOrigins:frontOrigins,verifyIdentity:async token=>{
  const identity=await verify(token);return identity&&allow.has(identity.subject)?identity:null;
 }});
 return async request=>{
  // CORS is not authorization. Require the pilot frontend origin as an additional
  // accidental-use guard; every request still verifies the signed allowlisted subject.
  if(!frontOrigins.includes(request.headers.get("origin")))return new Response(JSON.stringify({error:"forbidden"}),{status:403,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"}});
  return handler(request);
 };
}
