// Evaluation controller for existing record-only protocol v2.
// The injected verifier must authenticate the exact credential against the configured
// issuer/audience. This is NOT an OAuth provider or a local token decoder.
import {hash,stage} from "./protocol.mjs";
import {prepareConflictReview,commitConflictReview,readConflictRecovery,prepareServerAdoption,confirmServerAdoption} from "./conflict-review.mjs";
import {prepareRevisionReview,commitRevisionReview} from "./revision-review.mjs";
import {transport,syncOnce} from "./client.mjs";
import {prepareMigration,commitMigration} from "./migration.mjs";
import {prepareReflection,commitReflection,readReflection} from "./reflection.mjs";
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validId=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
export async function accountKey({issuer,audience,subject}){
 require(typeof issuer==="string"&&issuer.startsWith("https://")&&typeof audience==="string"&&audience.length>0&&uuid(subject),"invalid identity namespace");
 return "account_"+await hash([issuer,audience,subject.toLowerCase()]);
}
export function accountController({issuer,audience,verifyIdentity,outbox,baseUrl,fetcher,allowLoopback=false,deviceId=()=>crypto.randomUUID(),validate,wireVersion=2,archiveAdapter=null,sessionFence=null,requireExpiry=false,now=()=>Date.now()/1000}){
 require(typeof verifyIdentity==="function"&&typeof validate==="function"&&typeof outbox?.read==="function"&&typeof outbox?.compareAndSet==="function","missing adapter");
 require([2,3].includes(wireVersion),"invalid wire version");
 require(sessionFence===null||typeof sessionFence?.rotate==="function"&&typeof sessionFence?.isCurrent==="function","invalid session fence");
 require(typeof requireExpiry==="boolean"&&typeof now==="function","invalid session expiry configuration");
 let generation=0,current=null,currentEpoch=null,currentExpiry=null;
 const validExpiry=e=>e===null?!requireExpiry:Number.isSafeInteger(e)&&Number.isFinite(now())&&now()<e;
 function clearLocal(){generation++;current=null;currentEpoch=null;currentExpiry=null;}
 function signOut(){clearLocal();if(sessionFence)sessionFence.rotate();}
 async function signIn(credential){
  clearLocal();const gen=generation,epoch=sessionFence?sessionFence.rotate():null;
  let expiresAt=null,authenticated=false;
  const live=()=>{require(gen===generation&&(!sessionFence||sessionFence.isCurrent(epoch)),"account session changed");if(authenticated)require(validExpiry(expiresAt),"account session expired");};
  require(typeof credential==="string"&&credential.length>0&&credential.length<=8192,"invalid credential");
  const identity=await verifyIdentity(credential);live();
  require(uuid(identity?.subject),"unauthenticated");
  expiresAt=identity.expiresAt??null;authenticated=true;live();
  const namespace=await accountKey({issuer,audience,subject:identity.subject});
  const key=wireVersion===2?namespace:"archive_"+await hash([namespace,new URL(baseUrl).href,3]);live();
  let saved=await outbox.read(key);live();
  if(!saved){
   const id=deviceId();require(validId(id),"invalid device ID");
   const snapshot={protocol:2,deviceId:id,cursor:0,pending:[],acknowledged:[],conflicts:[]};
   live();await outbox.compareAndSet(key,0,snapshot);live();
   saved=await outbox.read(key);live();
  }
  require(saved?.snapshot?.protocol===2,"invalid account snapshot");
  const api=transport({baseUrl,token:async()=>credential,fetcher,allowLoopback,wireVersion});
  // Bound to exactly one authenticated subject and one credential. No arbitrary key
  // or API can be supplied by callers. On switch, all subsequent operations reject.
  const scoped={
   async read(k){live();require(k===key,"wrong account");const r=await outbox.read(key);live();return r;},
   async compareAndSet(k,v,s){live();require(k===key,"wrong account");const r=await outbox.compareAndSet(key,v,s);live();return r;}
  };
  const guarded={
   async push(op){live();const r=await api.push(op);live();return r;},
   async pull(cursor,limit){live();const r=await api.pull(cursor,limit);live();return r;}
  };
  let prepared=null,reflectionPreview=null,revisionPreview=null,conflictPreview=null,adoptionPreview=null;
  const session={
   key,
   // Automatic sync decides from these. base holds, per record, the last version that this device and the server agreed on.
   async view(){const {snapshot:s}=await scoped.read(key);live();return structuredClone({acknowledged:s.acknowledged,pending:s.pending.map(p=>p.recordId),conflicts:s.conflicts.map(c=>c.recordId),base:s.base??{}});},
   async remember(base){
    require(base&&typeof base==="object"&&Object.entries(base).every(([k,v])=>validId(k)&&/^[0-9a-f]{64}$/.test(v)),"invalid base versions");
    const saved=await scoped.read(key);require(await scoped.compareAndSet(key,saved.version,{...saved.snapshot,base}),"snapshot changed; retry");live();
   },
   async status(){const {snapshot}=await scoped.read(key);live();return {pending:snapshot.pending.length,conflicts:snapshot.conflicts.length,acknowledged:snapshot.acknowledged.length,cursor:snapshot.cursor};},
   async enqueue(record,opId){const saved=await scoped.read(key);const next=await stage(saved.snapshot,record,opId,validate);live();require(await scoped.compareAndSet(key,saved.version,next),"snapshot changed; retry");live();},
   async previewMigration(source){
    live();require(wireVersion===3&&archiveAdapter,"archive migration unavailable");
    const saved=await scoped.read(key);const p=await prepareMigration({source,saved,key,adapter:archiveAdapter});live();prepared=p;return structuredClone(p.summary);
   },
   async confirmMigration(source,confirmation){
    live();require(wireVersion===3&&archiveAdapter&&prepared,"migration preview required");
    const p=prepared;prepared=null;
    const saved=await scoped.read(key);const r=await commitMigration({source,saved,key,adapter:archiveAdapter,prepared:p,confirmation,outbox:scoped});live();return r;
   },
   async previewRevisions(source){
    live();require(wireVersion===3&&archiveAdapter,"revision review unavailable");
    const saved=await scoped.read(key);const p=await prepareRevisionReview({source,saved,key,adapter:archiveAdapter});live();revisionPreview=p;return structuredClone(p.summary);
   },
   async confirmRevisions(source,confirmation,selected){
    live();require(wireVersion===3&&archiveAdapter&&revisionPreview,"revision preview required");
    const p=revisionPreview;revisionPreview=null;
    const saved=await scoped.read(key);const r=await commitRevisionReview({source,saved,key,adapter:archiveAdapter,prepared:p,confirmation,selected,outbox:scoped});live();return r;
   },
   async previewConflicts(source){
    live();require(wireVersion===3&&archiveAdapter,"conflict review unavailable");
    const saved=await scoped.read(key),p=await prepareConflictReview({source,saved,key,adapter:archiveAdapter});live();conflictPreview=p;return structuredClone(p.summary);
   },
   async confirmConflict(source,confirmation,recordId,choice){
    live();require(wireVersion===3&&archiveAdapter&&conflictPreview,"conflict preview required");
    const p=conflictPreview;conflictPreview=null;
    const saved=await scoped.read(key),r=await commitConflictReview({source,saved,key,adapter:archiveAdapter,prepared:p,confirmation,recordId,choice,outbox:scoped});live();return r;
   },
   async previewServerAdoption(source){
    live();require(wireVersion===3&&archiveAdapter,"server adoption unavailable");
    const saved=await scoped.read(key),p=await prepareServerAdoption({source,saved,key,adapter:archiveAdapter});live();adoptionPreview=p;return structuredClone(p.summary);
   },
   async confirmServerAdoption(source,confirmation,recordId){
    live();require(wireVersion===3&&archiveAdapter&&adoptionPreview,"adoption preview required");
    const p=adoptionPreview;adoptionPreview=null;
    const saved=await scoped.read(key),r=await confirmServerAdoption({source,saved,key,adapter:archiveAdapter,prepared:p,confirmation,recordId});
    const latest=await scoped.read(key);live();require(latest.version===saved.version,"snapshot changed; preview again");return r;
   },
   async conflictRecovery(){
    live();require(wireVersion===3&&archiveAdapter,"conflict recovery unavailable");
    const saved=await scoped.read(key),r=await readConflictRecovery(saved);live();return r;
   },
   async previewReflection(source){
    live();require(wireVersion===3&&archiveAdapter,"archive reflection unavailable");
    const saved=await scoped.read(key);const p=await prepareReflection({saved,key,adapter:archiveAdapter,source});live();reflectionPreview=p;return structuredClone(p.summary);
   },
   async confirmReflection(source,confirmation){
    live();require(wireVersion===3&&archiveAdapter&&reflectionPreview,"reflection preview required");
    const p=reflectionPreview;reflectionPreview=null;
    const saved=await scoped.read(key);const r=await commitReflection({saved,key,adapter:archiveAdapter,source,prepared:p,confirmation,outbox:scoped});live();return r;
   },
   async reflectedArchive(){
    live();require(wireVersion===3&&archiveAdapter,"archive reflection unavailable");
    const r=await readReflection(await scoped.read(key));live();return r;
   },
   // Explicit export of a reviewed receipt only; never write to live timer storage.
   async exportReflectedPatch(){
    live();require(wireVersion===3&&archiveAdapter,"archive reflection unavailable");
    const saved=await scoped.read(key),r=await readReflection(saved);
    require(r,"reflection review required");
    const fresh=await prepareReflection({saved,key,adapter:archiveAdapter});
    require(fresh.receipt.patchHash===r.receipt.patchHash,"received records changed; preview again");
    const latest=await scoped.read(key);live();
    require(latest.version===saved.version,"snapshot changed; preview again");
    return structuredClone(fresh.patch);
   },
   async sync(options={}){live();const r=await syncOnce({outbox:scoped,key,api:guarded,validate,maxPush:options.maxPush,pageSize:options.pageSize});live();return r;}
  };
  live();current=session;currentEpoch=epoch;currentExpiry=expiresAt;return session;
 }
 return {signIn,signOut,current:()=>{if(current&&(!validExpiry(currentExpiry)||sessionFence&&!sessionFence.isCurrent(currentEpoch)))clearLocal();return current;}};
}
