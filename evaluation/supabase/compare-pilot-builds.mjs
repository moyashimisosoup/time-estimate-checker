// Offline check that the Safari and Windows pilot folders are the same candidate.
// node evaluation/supabase/compare-pilot-builds.mjs <safari-dist> <windows-dist> <safari-origin>
// Never contacts a provider and never prints the publishable key or project address.
import {readFileSync,readdirSync,lstatSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,resolve,relative,sep} from "node:path";
import {fileURLToPath} from "node:url";
export const WINDOWS_ORIGIN="https://time-estimate-checker.local";
const CONFIG=["pilot-config.mjs","pilot-runtime.json"],KEYS=["frontendOrigin","projectUrl","publishableKey","baseUrl"];
const need=(x,m)=>{if(!x)throw Error(m);},sha=b=>createHash("sha256").update(b).digest("hex");
export function read(dir){
 const files=new Map(),walk=d=>{for(const n of readdirSync(d)){const p=join(d,n),s=lstatSync(p);need(!s.isSymbolicLink(),"link in build folder");if(s.isDirectory())walk(p);else files.set(relative(dir,p).split(sep).join("/"),readFileSync(p));}};walk(dir);
 need(files.has("MANIFEST.json"),"MANIFEST.json missing");const m=JSON.parse(files.get("MANIFEST.json"));
 need(m.kind==="tec-isolated-pilot"&&m.files&&typeof m.files==="object","not a pilot build");
 const listed=Object.keys(m.files).sort(),actual=[...files.keys()].filter(n=>n!=="MANIFEST.json").sort();
 need(JSON.stringify(listed)===JSON.stringify(actual),"file list differs from its manifest");
 for(const n of listed)need(sha(files.get(n))===m.files[n],"changed after build: "+n);
 for(const n of CONFIG)need(files.has(n),n+" missing");
 const text=files.get("pilot-runtime.json").toString("utf8"),config=JSON.parse(text);
 need(files.get("pilot-config.mjs").toString("utf8")==="export default "+JSON.stringify(config)+";\n","browser and host configuration differ");
 need(config===null||Object.keys(config).sort().join()===[...KEYS].sort().join(),"unexpected configuration fields");
 return {files,manifest:m,config,listed};
}
export const CONFIG_FILES=CONFIG;
export function comparePilotBuilds(safariDir,windowsDir,safariOrigin){
 const a=read(safariDir),b=read(windowsDir);
 need(a.manifest.sdk===b.manifest.sdk&&a.listed.join()===b.listed.join(),"different SDK or file list");
 for(const n of a.listed)if(!CONFIG.includes(n))need(a.manifest.files[n]===b.manifest.files[n],"different candidate: "+n);
 const enabled=a.config!==null;need(enabled===(b.config!==null),"only one side is enabled");
 if(enabled){
  need(b.config.frontendOrigin===WINDOWS_ORIGIN,"Windows origin mismatch");
  need(typeof safariOrigin==="string"&&a.config.frontendOrigin===safariOrigin&&safariOrigin!==WINDOWS_ORIGIN,"Safari origin mismatch");
  for(const k of KEYS.slice(1))need(a.config[k]===b.config[k],"different provider setting: "+k);
 }
 // One value for both devices' acceptance notes; excludes all configuration.
 const fingerprint=sha(JSON.stringify(a.listed.filter(n=>!CONFIG.includes(n)).map(n=>[n,a.manifest.files[n]])));
 return {enabled,fingerprint,files:a.listed.length,index:a.manifest.files["index.html"]};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{need(process.argv.length>=4,"usage: compare-pilot-builds.mjs <safari-dist> <windows-dist> <safari-origin>");console.log(JSON.stringify(comparePilotBuilds(process.argv[2],process.argv[3],process.argv[4]),null,2));}
 catch(e){console.error("NOT THE SAME CANDIDATE: "+e.message);process.exit(1);}
}
