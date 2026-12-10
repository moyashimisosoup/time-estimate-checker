// Experimental sidecar. Never reads or writes the live v1 localStorage key.
// Snapshot transitions are calculated outside the IDB transaction; CAS saves atomically.
const clone=x=>JSON.parse(JSON.stringify(x));
const require=(ok,msg)=>{if(!ok)throw new Error(msg);};
const keyValid=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
export function openOutbox(factory=globalThis.indexedDB,name="tec-sync-evaluation-v2"){
  return new Promise((resolve,reject)=>{
    const request=factory.open(name,1);
    request.onupgradeneeded=()=>request.result.createObjectStore("snapshots");
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error("outbox upgrade blocked"));
    request.onsuccess=()=>{
      const db=request.result;db.onversionchange=()=>db.close();
      resolve({
        close:()=>db.close(),
        read(key){
          require(keyValid(key),"invalid key");
          return new Promise((resolve,reject)=>{
            const tx=db.transaction("snapshots","readonly"),req=tx.objectStore("snapshots").get(key);
            tx.oncomplete=()=>resolve(req.result?clone(req.result):null);
            tx.onabort=()=>reject(tx.error||new Error("read aborted"));
          });
        },
        compareAndSet(key,expected,snapshot){
          require(keyValid(key)&&Number.isSafeInteger(expected)&&expected>=0&&expected<Number.MAX_SAFE_INTEGER,"invalid version");
          require(snapshot?.protocol===2&&keyValid(snapshot.deviceId)&&Number.isSafeInteger(snapshot.cursor)&&snapshot.cursor>=0&&["pending","acknowledged","conflicts"].every(k=>Array.isArray(snapshot[k])),"invalid snapshot");
          const next=clone(snapshot);
          return new Promise((resolve,reject)=>{
            const tx=db.transaction("snapshots","readwrite",{durability:"strict"}),store=tx.objectStore("snapshots"),req=store.get(key);
            let saved=false;
            req.onsuccess=()=>{
              const current=req.result;
              if((current?.version??0)!==expected)return;
              if(current&&current.snapshot.deviceId!==next.deviceId){tx.abort();return;}
              store.put({version:expected+1,snapshot:next},key);saved=true;
            };
            tx.oncomplete=()=>resolve(saved);
            tx.onabort=()=>reject(tx.error||new Error("save aborted"));
          });
        }
      });
    };
  });
}
