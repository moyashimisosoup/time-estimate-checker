// Evaluation HTTP boundary. Bind to loopback in tests; deployment needs TLS,
// provider key rotation, rate limits, authentication lifecycle and operations review.
import {createServer} from "node:http";
import {gateway} from "./gateway.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const LIMIT=950000;
class HttpError extends Error{constructor(status){super("request rejected");this.status=status;}}
async function body(req){
  if(req.headers["content-encoding"]&&req.headers["content-encoding"]!=="identity")throw new HttpError(415);
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers["content-type"]||""))throw new HttpError(415);
  const len=req.headers["content-length"];if(len!==undefined&&(!/^\d+$/.test(len)||Number(len)>LIMIT))throw new HttpError(413);
  const chunks=[];let n=0;
  for await(const chunk of req){n+=chunk.length;if(n>LIMIT){throw new HttpError(413);}chunks.push(chunk);}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));}catch{throw new HttpError(400);}
}
export function syncServer({verifyIdentity,validateRecord,store,allowedOrigins=[]}){
  if(typeof verifyIdentity!=="function"||typeof validateRecord!=="function"||typeof store?.push!=="function"||typeof store?.pull!=="function"||
     !Array.isArray(allowedOrigins)||allowedOrigins.some(o=>typeof o!=="string"||o==="*"||o==="null"))throw new Error("invalid server configuration");
  const origins=new Set(allowedOrigins);
  // No exception message, record, or token is returned or logged.
  const guarded={};for(const k of ["push","pull"])guarded[k]=async(...args)=>{try{return await store[k](...args);}catch{throw new HttpError(503);}};
  return createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{
    res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Vary","Origin");
    const reply=(status,obj)=>{if(res.destroyed||res.writableEnded)return;res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(obj));};
    try{
      if(req.headers.origin!==undefined){if(!origins.has(req.headers.origin))throw new HttpError(403);res.setHeader("Access-Control-Allow-Origin",req.headers.origin);}
      const path=req.url,route=path==="/v2/push"?"push":path==="/v2/pull"?"pull":null;
      if(!route)throw new HttpError(404);
      if(req.method==="OPTIONS"&&req.headers.origin){
        if(req.headers["access-control-request-method"]!=="POST")throw new HttpError(405);
        const hs=(req.headers["access-control-request-headers"]||"").toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
        if(hs.some(h=>!["authorization","content-type"].includes(h)))throw new HttpError(403);
        res.writeHead(204,{"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"authorization, content-type"});res.end();return;
      }
      if(req.method!=="POST")throw new HttpError(405);
      const auth=/^Bearer ([A-Za-z0-9_.-]{1,8192})$/.exec(req.headers.authorization||"");
      if(!auth)throw new HttpError(401);
      let identity;try{identity=await verifyIdentity(auth[1]);}catch{throw new HttpError(401);}
      if(!uuid(identity?.subject))throw new HttpError(401);
      const input=await body(req),g=gateway({verifyIdentity:async()=>identity,validateRecord,store:guarded});
      let result;try{result=await g[route](null,input);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400);}
      reply(200,result);
    }catch(e){const status=e instanceof HttpError?e.status:500;if(status===401)res.setHeader("WWW-Authenticate","Bearer");reply(status,{error:({400:"invalid_request",401:"unauthenticated",403:"forbidden",404:"not_found",405:"method_not_allowed",413:"too_large",415:"unsupported_media",503:"retry_later"})[status]||"server_error"});}
  });
}
