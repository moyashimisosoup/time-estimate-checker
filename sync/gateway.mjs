// Server-only boundary. verifyIdentity must be implemented with a real identity provider
// before deployment. It receives credentials, never a client-supplied owner ID.
import {makeOperation,canonical} from "./protocol.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const require=(ok,msg)=>{if(!ok)throw new Error(msg);};
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
function exact(x,keys){return object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
export function gateway({verifyIdentity,validateRecord,store,wireVersion=2}){
  require([2,3].includes(wireVersion),"invalid wire version");
  require(typeof verifyIdentity==="function"&&typeof validateRecord==="function"&&typeof store?.push==="function"&&typeof store?.pull==="function","missing adapter");
  async function owner(credentials){
    const identity=await verifyIdentity(credentials);
    require(uuid(identity?.subject),"unauthenticated");
    return identity.subject.toLowerCase();
  }
  return {
    async push(credentials,input){
      const scope=await owner(credentials);
      require(exact(input,["protocol","deviceId","opId","baseRevision","recordId","hash","record"]),"invalid operation shape");
      const raw=canonical(input);require(new TextEncoder().encode(raw).length<=900000,"operation too large");
      const request=JSON.parse(raw);
      const op=await makeOperation(request,validateRecord);
      require(request.protocol===wireVersion&&request.recordId===op.recordId&&request.hash===op.hash,"invalid operation integrity");
      return store.push(scope,op);
    },
    async pull(credentials,input){
      const scope=await owner(credentials);
      require(exact(input,["cursor","limit"])&&integer(input.cursor)&&Number.isInteger(input.limit)&&input.limit>=1&&input.limit<=500,"invalid page");
      return store.pull(scope,input.cursor,input.limit);
    }
  };
}
// Driver adapter requires an already restricted, trusted server connection.
// No client credentials or database URLs are stored here. Never expose this adapter to the browser.
export function postgresStore(query,{archive=false}={}){
  const schema=archive?"tec_archive":"tec_sync";
  require(typeof query==="function","query adapter required");
  async function run(sql,params){
    const result=await query(sql,params);
    require(result?.rows?.length===1&&object(result.rows[0].result),"invalid database result");
    return result.rows[0].result;
  }
  return {
    push:(owner,op)=>run(`select ${schema}.push($1::uuid,$2::jsonb) as result`,[owner,JSON.stringify(op)]),
    pull:(owner,cursor,limit)=>run(`select ${schema}.pull($1::uuid,$2::bigint,$3::integer) as result`,[owner,cursor,limit])
  };
}
