import {test} from "node:test";
import assert from "node:assert/strict";
import {browserSessionFence} from "../sync/session-fence.mjs";
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
test("opaque revocation fence invalidates old markers and fails closed on unavailable storage",()=>{
 let value=null,failed=false;
 const storage={getItem(){if(failed)throw Error("denied");return value;},setItem(k,v){if(failed)throw Error("denied");value=v;}};
 const a=browserSessionFence({storage,newMarker:()=>A}),b=browserSessionFence({storage,newMarker:()=>B});
 assert.equal(a.isCurrent(null),false);
 const first=a.rotate();assert.equal(first,A);assert.equal(a.isCurrent(first),true);
 const second=b.rotate();assert.equal(a.isCurrent(first),false);assert.equal(b.isCurrent(second),true);
 failed=true;assert.equal(b.isCurrent(second),false);assert.throws(()=>a.rotate(),/denied/);
});
test("rotation must read back its own marker",()=>{
 const storage={getItem:()=>B,setItem(){}};
 const f=browserSessionFence({storage,newMarker:()=>A});
 assert.throws(()=>f.rotate(),/changed/);
});
