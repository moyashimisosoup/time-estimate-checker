// Owner-only acceptance: two distinct immutable synthetic record IDs, no unrelated data.
import {isOwnerFixture} from "./owner-pilot-fixture.mjs";
import {hash} from "./protocol.mjs";
const need=x=>{if(!x)throw Error("owner fixture scope rejected");};
async function validEntry(e){
 need(e&&e.revision===1&&[1,2].includes(e.cursor)&&e.recordId===e.record?.id&&isOwnerFixture(e.record)&&e.hash===await hash(e.record));
 return e;
}
export function ownerFixtureStore(store){
 async function pull(id,cursor,limit){
  need([0,1,2].includes(cursor)&&Number.isSafeInteger(limit)&&limit>=1);
  // Check the complete two-record scope even on incremental/repeat pulls.
  const p=await store.pull(id,0,8);
  need(p&&Array.isArray(p.changes)&&p.changes.length<=2&&p.cursor===p.changes.length&&p.hasMore===false&&cursor<=p.cursor);
  need(new Set(p.changes.map(e=>e.recordId)).size===p.changes.length);
  for(let i=0;i<p.changes.length;i++){await validEntry(p.changes[i]);need(p.changes[i].cursor===i+1);}
  const changes=p.changes.slice(cursor,cursor+limit),next=cursor+changes.length;
  return {changes,cursor:next,hasMore:next<p.cursor};
 }
 async function push(id,op){
  need(op?.baseRevision===0&&op.recordId===op.record?.id&&isOwnerFixture(op.record));
  await pull(id,0,8);
  const r=await store.push(id,op);
  need(r&&["applied","identical","conflict"].includes(r.status));
  await validEntry(r.entry);
  return r;
 }
 return {push,pull};
}
