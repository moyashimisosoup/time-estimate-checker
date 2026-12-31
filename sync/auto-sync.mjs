// Runs the reviewed sync steps in order, without asking, wherever nothing can be lost.
// It asks in two cases only: before the first upload to an account, and when two devices
// corrected the same record without knowing of each other.
import {canonical,hash} from "./protocol.mjs";
import {descendant} from "./revision-review.mjs";
import {accountController} from "./account.mjs";
import {LoginRequired} from "./google-login.mjs";
const KEY="time-estimate-checker.sync.v1";
const same=(a,b)=>canonical(a)===canonical(b);
export const SYNC_MEMORY=KEY;
export function autoSync({login,issuer,audience,baseUrl,verifyIdentity,adapter,outbox,app,storage,fetcher=(...a)=>fetch(...a),online=()=>true,now=()=>Date.now(),lock=(n,f)=>navigator.locks.request(n,f),later=(f,ms)=>setTimeout(f,ms),cancel=t=>clearTimeout(t)}){
 let state={phase:"off",busy:false},running=null,again=false,writing=false,timer=null,delay=60000,heldDelay=15000,offline=false,signed=null,asked=null,disposed=false;
 const listeners=new Set();
 const set=next=>{state={...next,busy:next.busy??false};if(!disposed)for(const f of listeners)f(state);};
 // Which account this device agreed to sync with, and when it last did. No credential and nothing personal.
 const memory=()=>{try{const m=JSON.parse(storage.getItem(KEY));return typeof m?.key==="string"?m:null;}catch{return null;}};
 const controller=accountController({issuer,audience,verifyIdentity,outbox,baseUrl,validate:adapter.validate,wireVersion:3,archiveAdapter:adapter,requireExpiry:true,now:()=>now()/1000,
  async fetcher(url,init){
   if(!login.current(init.headers.Authorization.slice(7)))throw Error("login changed");
   let r;try{r=await fetcher(url,init);}catch(e){offline=true;throw e;}
   if(r.status>=500||r.status===429||r.status===408)offline=true;
   return r;
  }});
 const localUnits=source=>new Map(adapter.preview(source).units.map(u=>[u.id,u]));
 async function open(){
  let token;try{token=await login.token();}catch(e){if(!(e instanceof LoginRequired))offline=true;throw e;}
  if(token!==signed||!controller.current()){signed=null;await controller.signIn(token);signed=token;}
  const session=controller.current();
  const check=()=>{if(disposed||!login.current(token)||controller.current()!==session)throw Error("login changed");};
  check();return {session,check};
 }
 async function pull(session){let r;do r=await session.sync({maxPush:0,pageSize:20});while(r.hasMore);}
 async function write(fn){writing=true;try{return await fn();}finally{writing=false;}}
 // Did another device make the server version knowing the one kept here?
 const known=async(mine,theirs,base)=>base[mine.id]===await hash(mine)||descendant(mine.record,theirs.record);
 async function receive(session,check){
  const v=await session.view(),remote=new Map(v.acknowledged.map(e=>[e.recordId,e.record])),busy=new Set([...v.pending,...v.conflicts]);
  let source=app.readSource(),n=0,held=false;
  for(const [id,mine] of localUnits(source)){
   const theirs=remote.get(id);
   if(!theirs||busy.has(id)||same(mine,theirs)||descendant(theirs.record,mine.record)||!await known(mine,theirs,v.base))continue;
   if(!app.canWrite()){held=true;continue;}
   await write(()=>app.applyServerVersion({recordId:id,before:mine,after:theirs},source,check));source=app.readSource();n++;
  }
  const plan=adapter.merge(source,[...remote.values()]),ids=new Set([...plan.add.map(r=>r.id),...plan.trialAdd.map(t=>t.recordId)]);
  if(ids.size&&!app.canWrite())held=true;
  else if(ids.size){
   const units=[...ids].map(id=>remote.get(id)),patch={schema_version:1,active:null,records:units.map(u=>u.record),predictionTrials:units.flatMap(u=>u.trial?[u.trial]:[])};
   const p=app.previewImport(patch);await write(()=>app.applyImport(patch,p.expected,check));n+=ids.size;
  }
  return {n,held};
 }
 async function stageLocal(session){
  const source=app.readSource();let n=0;
  const m=await session.previewMigration(source);
  if(m.queued)n+=(await session.confirmMigration(source,m.confirmation)).queued;
  const r=await session.previewRevisions(source);
  if(r.candidates.length)n+=(await session.confirmRevisions(source,r.confirmation,r.candidates.map(c=>c.recordId))).queued;
  return n;
 }
 // Settles what has only one sensible answer. Returns what only the user can answer.
 async function conflicts(session,check){
  let n=0,held=false;
  for(;;){
   const source=app.readSource(),mine=localUnits(source),v=await session.view(),remote=new Map(v.acknowledged.map(e=>[e.recordId,e.record])),refused=new Set(v.conflicts);
   const p=await session.previewConflicts(source),ask=[];let done=false;
   for(const c of p.candidates){
    const a=mine.get(c.recordId),b=remote.get(c.recordId);let choice=null;
    if(b&&(!a||same(a,b)||await known(a,b,v.base)))choice="server";
    else if(b&&c.canLocal&&descendant(b.record,a.record))choice="local";
    if(!choice){ask.push(c);continue;}
    if(!refused.has(c.recordId)){held=true;continue;}// waits only for an open edit form
    await session.confirmConflict(source,p.confirmation,c.recordId,choice);n++;done=true;break;
   }
   if(done)continue;
   const q=await session.previewServerAdoption(source);
   if(q.candidates.length){
    if(!app.canWrite())held=true;
    else{const item=await session.confirmServerAdoption(source,q.confirmation,q.candidates[0].recordId);await write(()=>app.applyServerVersion(item,source,check));n++;continue;}
   }
   return {n,held,ask,more:p.remaining};
  }
 }
 async function push(session){
  let r=null;while((await session.status()).pending)r=await session.sync({maxPush:20,pageSize:20});
  if(r?.hasMore)await pull(session);
 }
 async function settle({session,check}){
  let held=false,result;
  for(let round=0;;round++){
   if(round>=20)throw Error("sync did not settle");
   const got=await receive(session,check),sent=await stageLocal(session);await push(session);
   result=await conflicts(session,check);held=got.held||result.held;
   if(!got.n&&!sent&&!result.n)break;
  }
  const v=await session.view(),mine=localUnits(app.readSource()),base={...v.base};
  for(const e of v.acknowledged){const a=mine.get(e.recordId);if(a&&same(a,e.record))base[e.recordId]=e.hash;}
  if(!same(base,v.base))await session.remember(base);
  check();const at=now();storage.setItem(KEY,JSON.stringify({key:session.key,at,count:v.acknowledged.length,left:result.ask.length+result.more}));
  if(held){schedule(heldDelay);heldDelay=Math.min(heldDelay*2,900000);}else heldDelay=15000;
  if(result.ask.length)set({phase:"conflict",item:result.ask[0],left:result.ask.length+result.more});
  else set({phase:"ok",count:v.acknowledged.length,at});
 }
 async function waiting(){
  const m=memory();if(!m)return 0;
  try{const saved=await outbox.read(m.key),sent=new Map((saved?.snapshot.acknowledged??[]).map(e=>[e.recordId,e.record]));
   return [...localUnits(app.readSource()).values()].filter(u=>!sent.has(u.id)||!same(u,sent.get(u.id))).length;}catch{return 0;}
 }
 function schedule(ms){cancel(timer);timer=later(()=>{timer=null;void trigger();},ms);}
 async function rest(){
  if(login.loggedIn())return false;
  controller.signOut();signed=null;asked=null;
  set(memory()?{phase:"login"}:{phase:"off"});return true;
 }
 async function once(work,retry=true){
  if(await rest())return;
  offline=false;set({...state,busy:true});
  try{
   await lock("tec-auto-sync",async()=>{
    const s=await open();
    if(work)await work(s);
    await pull(s.session);
    if(memory()?.key!==s.session.key){
     const local=localUnits(app.readSource()),{acknowledged}=await s.session.view(),remote=new Set(acknowledged.map(e=>e.recordId));
     s.check();asked=s.session.key;
     set({phase:"confirm",local:local.size,remote:remote.size,total:new Set([...local.keys(),...remote]).size});return;
    }
    await settle(s);
   });
   delay=60000;
  }catch(e){
   if(await rest())return;
   if(offline||!online()){set({phase:"wait",waiting:await waiting()});schedule(delay);delay=Math.min(delay*2,900000);}
   // The other tab, a new login or a record saved meanwhile. One fresh look settles these.
   else if(retry)await once(null,false);
   else set({phase:"error"});
  }
 }
 function trigger(work=null){
  if(disposed)return Promise.resolve();
  if(running){if(work)return running.then(()=>trigger(work));again=true;return running;}
  cancel(timer);timer=null;
  running=(async()=>{await once(work);while(again&&!disposed){again=false;await once(null);}})().finally(()=>{running=null;});
  return running;
 }
 return {
  state:()=>state,subscribe(f){listeners.add(f);f(state);return()=>listeners.delete(f);},
  sync:()=>trigger(),
  // A record was finished or corrected here. Writes made by the sync itself do not count.
  recordsChanged(){if(!writing&&memory())void trigger();},
  returned(){const m=memory();if(m&&(state.phase!=="ok"||now()-m.at>300000))void trigger();},
  // Another window of this device finished a sync: show its result, and look again only when
  // the two disagree about an open question.
  noticed(){
   const m=memory();if(!m?.at||running||!login.loggedIn())return;
   if((m.left>0)!==(state.phase==="conflict"))void trigger();
   else if(state.phase!=="conflict"&&!(state.phase==="ok"&&state.at>=m.at)){cancel(timer);timer=null;set({phase:"ok",count:m.count,at:m.at});}
  },
  loginChanged(){if(login.loggedIn()!==!["off","login"].includes(state.phase)||state.phase==="login"&&!memory())void trigger();},
  async begin(){if(state.phase!=="confirm"||!asked)return;storage.setItem(KEY,JSON.stringify({key:asked,at:0}));asked=null;await trigger();},
  choose:(recordId,choice)=>trigger(async({session})=>{
   const source=app.readSource(),p=await session.previewConflicts(source);
   await session.confirmConflict(source,p.confirmation,recordId,choice);
  }),
  async logout(){storage.removeItem(KEY);const ended=login.logout();controller.signOut();signed=null;asked=null;cancel(timer);set({phase:"off"});await ended;},
  dispose(){disposed=true;cancel(timer);listeners.clear();}
 };
}
