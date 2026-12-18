// Only the isolated two-device acceptance candidate uses this wrapper.
// No unrelated records may be sent, returned, or overwritten.
import {isOwnerFixture} from "./owner-pilot-fixture.mjs";
import {hash} from "./protocol.mjs";
const need=x=>{if(!x)throw Error("owner fixture scope rejected");};
async function validEntry(e){
 need(e&&e.revision===1&&e.cursor===1&&e.recordId===e.record?.id&&isOwnerFixture(e.record)&&e.hash===await hash(e.record));
 return e;
}
export function ownerFixtureStore(store){
 async function pull(id,cursor,limit){
  need(cursor===0||cursor===1);
  const p=await store.pull(id,cursor,Math.min(limit,8));
  need(p&&Array.isArray(p.changes)&&p.changes.length<=1&&p.cursor===cursor+p.changes.length&&p.hasMore===false);
  if(p.changes.length)await validEntry(p.changes[0]);
  return p;
 }
 async function push(id,op){
  need(op?.baseRevision===0&&op.recordId===op.record?.id&&isOwnerFixture(op.record));
  // Scope must start empty or already contain precisely the fixed synthetic fixture.
  // The DB CAS is still the authoritative atomic write boundary for competing devices.
  await pull(id,0,8);
  const r=await store.push(id,op);
  need(r&&["applied","identical","conflict"].includes(r.status));
  await validEntry(r.entry);
  return r;
 }
 return {push,pull};
}
