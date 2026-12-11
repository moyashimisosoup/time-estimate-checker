// Runtime-neutral Fetch API evaluation boundary. No deployed Worker or provider.
// Inject verified identity, strict record validation and durable storage separately.
import {gateway} from "./gateway.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const LIMIT=950000;
class HttpError extends Error{constructor(status){super("request rejected");this.status=status;}}
const reject=s=>{throw new HttpError(s);};
async function body(req){
  const encoding=req.headers.get("content-encoding");
  if(encoding&&encoding!=="identity")reject(415);
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))reject(415);
  const len=req.headers.get("content-length");
  if(len!==null&&(!/^\d+$/.test(len)||Number(len)>LIMIT))reject(413);
  if(!req.body)reject(400);
  const reader=req.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>LIMIT){void reader.cancel().catch(()=>{});reject(413);}
      chunks.push(value);
    }
  }catch(e){if(e instanceof HttpError)throw e;reject(400);}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let pos=0;
  for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{reject(400);}
}
export function syncFetch({verifyIdentity,validateRecord,store,allowedOrigins=[],wireVersion=2}){
  if(![2,3].includes(wireVersion))throw Error("invalid wire version");
  if(typeof verifyIdentity!=="function"||typeof validateRecord!=="function"||typeof store?.push!=="function"||typeof store?.pull!=="function"||
     !Array.isArray(allowedOrigins)||allowedOrigins.some(o=>typeof o!=="string"||o==="*"||o==="null"))throw Error("invalid server configuration");
  const origins=new Set(allowedOrigins),guarded={};
  for(const k of ["push","pull"])guarded[k]=async(...args)=>{try{return await store[k](...args);}catch{reject(503);}};
  return async request=>{
    const headers=new Headers({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"});
    const reply=(status,obj)=>{headers.set("Content-Type","application/json; charset=utf-8");return new Response(JSON.stringify(obj),{status,headers});};
    try{
      const origin=request.headers.get("origin");
      if(origin!==null){if(!origins.has(origin))reject(403);headers.set("Access-Control-Allow-Origin",origin);}
      const url=new URL(request.url),path=url.pathname;
      const route=!url.search&&(path===`/v${wireVersion}/push`?"push":path===`/v${wireVersion}/pull`?"pull":null);
      if(!route)reject(404);
      let total=0;for(const [key,value] of request.headers){total+=new TextEncoder().encode(key+value).length+4;if(total>16384)reject(431);}
      if(request.method==="OPTIONS"&&origin){
        if(request.headers.get("access-control-request-method")!=="POST")reject(405);
        const hs=(request.headers.get("access-control-request-headers")||"").toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
        if(hs.some(h=>!["authorization","content-type"].includes(h)))reject(403);
        headers.set("Access-Control-Allow-Methods","POST");headers.set("Access-Control-Allow-Headers","authorization, content-type");
        return new Response(null,{status:204,headers});
      }
      if(request.method!=="POST")reject(405);
      const auth=/^Bearer ([A-Za-z0-9_.-]{1,8192})$/.exec(request.headers.get("authorization")||"");
      if(!auth)reject(401);
      let identity;try{identity=await verifyIdentity(auth[1]);}catch{reject(401);}
      if(!uuid(identity?.subject))reject(401);
      const input=await body(request),g=gateway({verifyIdentity:async()=>identity,validateRecord,store:guarded,wireVersion});
      let result;try{result=await g[route](null,input);}catch(e){if(e instanceof HttpError)throw e;reject(400);}
      return reply(200,result);
    }catch(e){
      const status=e instanceof HttpError?e.status:500;
      if(status===401)headers.set("WWW-Authenticate","Bearer");
      return reply(status,{error:({400:"invalid_request",401:"unauthenticated",403:"forbidden",404:"not_found",405:"method_not_allowed",413:"too_large",415:"unsupported_media",431:"headers_too_large",503:"retry_later"})[status]||"server_error"});
    }
  };
}
