// Separate v3 evaluation route. Internal CAS engine remains protocol 2.
// Never use the same store for record-only and archive wire routes.
import {syncFetch} from "./fetch.mjs";
import {archiveAdapter} from "./archive.mjs";
import {ReferenceStore,canonical} from "./protocol.mjs";
export const allowArchiveUpdate=(before,after)=>before.trial===null||canonical(before.trial)===canonical(after.trial);
export function archiveReferenceStore(core){
 return new ReferenceStore(archiveAdapter(core).validate,{allowUpdate:allowArchiveUpdate});
}
export function archiveFetch({core,verifyIdentity,archiveStore,allowedOrigins=[]}){
 return syncFetch({verifyIdentity,validateRecord:archiveAdapter(core).validate,store:archiveStore,allowedOrigins,wireVersion:3});
}
