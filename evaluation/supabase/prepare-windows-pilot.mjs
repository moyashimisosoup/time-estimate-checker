// Offline: put the private Windows configuration into the reviewed, disabled CI package.
// node evaluation/supabase/prepare-windows-pilot.mjs <package-folder> <windows-dist> <new-output-folder>
// Never contacts a provider, never changes its inputs, never prints the configuration.
import {readFileSync,existsSync,cpSync,copyFileSync,statSync} from "node:fs";
import {join,resolve,dirname,relative,isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {read,CONFIG_FILES,WINDOWS_ORIGIN} from "./compare-pilot-builds.mjs";
const need=(x,m)=>{if(!x)throw Error(m);},repo=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const within=(parent,child)=>{const r=relative(parent,child);return r===""||!r.startsWith("..")&&!isAbsolute(r);};
export const PILOT_PROFILE="TimeEstimateChecker-SyncPilot";
export function prepareWindowsPilot(packageDir,windowsDir,outDir){
 const pack=resolve(packageDir),out=resolve(outDir);
 need(!existsSync(out),"output folder already exists");
 need(!within(repo,out)&&!within(pack,out)&&!within(resolve(windowsDir),out),"output must be outside the repository and both inputs");
 for(const n of ["TimeEstimateChecker.exe","TimeEstimateChecker.dll"])need(existsSync(join(pack,n))&&statSync(join(pack,n)).isFile(),n+" missing");
 // The trial must not open the ordinary records. Older packages do not have the separate profile.
 need(readFileSync(join(pack,"TimeEstimateChecker.dll")).includes(Buffer.from(PILOT_PROFILE,"utf16le")),"package has no separate trial profile");
 const base=read(join(pack,"assets")),pilot=read(windowsDir);
 need(base.config===null,"package is not the disabled build");
 need(pilot.config!==null&&pilot.config.frontendOrigin===WINDOWS_ORIGIN,"not an enabled Windows build");
 need(base.manifest.sdk===pilot.manifest.sdk&&base.listed.join()===pilot.listed.join(),"different SDK or file list");
 for(const n of base.listed)if(!CONFIG_FILES.includes(n))need(base.manifest.files[n]===pilot.manifest.files[n],"different candidate: "+n);
 cpSync(pack,out,{recursive:true,errorOnExist:true,force:false});
 for(const n of [...CONFIG_FILES,"MANIFEST.json"])copyFileSync(join(windowsDir,n),join(out,"assets",n));
 const done=read(join(out,"assets"));need(JSON.stringify(done.config)===JSON.stringify(pilot.config),"copy failed");
 return {ready:true,profile:PILOT_PROFILE,files:done.listed.length,fingerprint:createHash("sha256").update(JSON.stringify(done.listed.filter(n=>!CONFIG_FILES.includes(n)).map(n=>[n,done.manifest.files[n]]))).digest("hex")};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{need(process.argv.length===5,"usage: prepare-windows-pilot.mjs <package-folder> <windows-dist> <new-output-folder>");console.log(JSON.stringify(prepareWindowsPilot(...process.argv.slice(2)),null,2));}
 catch(e){console.error("NOT PREPARED: "+e.message);process.exit(1);}
}
