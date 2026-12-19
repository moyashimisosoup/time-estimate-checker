// Optional evaluation adapter: only an opaque random revocation marker, no credentials.
export function browserSessionFence({storage,eventTarget=null,key="time-estimate-checker.sync-session-fence.v1",newMarker=()=>crypto.randomUUID()}){
 if(typeof storage?.getItem!=="function"||typeof storage?.setItem!=="function"||typeof key!=="string"||!key)throw Error("session fence storage required");
 const valid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const read=()=>storage.getItem(key);
 function isCurrent(marker){try{return valid(marker)&&read()===marker;}catch{return false;}}
 function rotate(){
  const next=newMarker();
  if(!valid(next)||next===read())throw Error("cannot rotate session fence");
  storage.setItem(key,next);
  if(!isCurrent(next))throw Error("session fence changed");
  return next;
 }
 // Storage events are UI hints only; every session operation checks the marker itself.
 function subscribe(onChange){
  if(typeof onChange!=="function"||!eventTarget?.addEventListener||!eventTarget?.removeEventListener)throw Error("session fence event target required");
  const listen=e=>{if(e.key===key||e.key===null)onChange();};
  eventTarget.addEventListener("storage",listen);
  return ()=>eventTarget.removeEventListener("storage",listen);
 }
 return {rotate,isCurrent,subscribe};
}
