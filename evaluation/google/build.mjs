// Assemble the Web files used by both the page and the Windows app. No SDK, no network, no publishing.
// node build.mjs <new directory> [settings.json]   Without settings sync stays off: no button, no request.
import {readFileSync,writeFileSync,existsSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {checkSyncConfig} from "../../sync/google-entry.mjs";
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,"../..");
const ok=(x,m)=>{if(!x)throw Error(m);};
const args=process.argv.slice(2);ok(args.length===1||args.length===2,"supply a new directory, optionally a settings file");
const out=resolve(args[0]);ok(!existsSync(out),"new directory required");
let config=null;
if(args[1]){
 const raw=readFileSync(resolve(args[1]),"utf8");ok(Buffer.byteLength(raw)<=8192,"settings too large");
 config=checkSyncConfig(JSON.parse(raw));
 ok(/^https:\/\/(?:[a-z0-9-]{1,63}\.){1,4}[a-z]{2,24}$/.test(config.login)&&/^https:\/\/[a-z0-9-]{1,63}\.supabase\.co\/functions\/v1\/tec-staging-sync\/$/.test(config.sync),"exact login and sync servers required");
}
const text=p=>readFileSync(p,"utf8").replace(/\r\n/g,"\n"),files=new Map();
const html=text(join(repo,"index.html"));ok(html.split("</body>").length===2,"HTML closing body");
files.set("index.html",html.replace("</body>",'<script type="module" src="google-start.mjs"></script></body>'));
files.set("google-start.mjs",text(join(here,"google-start.mjs")));
files.set("google-config.mjs","export default "+JSON.stringify(config)+";\n");
files.set("pilot-runtime.json",JSON.stringify(config)+"\n");// Read by the Windows app to open exactly these addresses.
const add=name=>{
 if(files.has("sync/"+name))return;
 const source=text(join(repo,"sync",name));files.set("sync/"+name,source);
 for(const m of source.matchAll(/\bfrom\s+["']([^"']+)["']/g)){ok(/^\.\/[a-z0-9-]+\.mjs$/.test(m[1]),"unexpected import: "+m[1]);add(m[1].slice(2));}
};
add("google-entry.mjs");
mkdirSync(join(out,"sync"),{recursive:true});
for(const [name,content] of files)writeFileSync(join(out,name),content);
writeFileSync(join(out,"MANIFEST.json"),JSON.stringify({kind:"tec-google-sync",enabled:config!==null,files:Object.fromEntries([...files].map(([n,c])=>[n,createHash("sha256").update(c).digest("hex")]))},null,2)+"\n");
console.log(config===null?"Built with sync off.":"Built with sync settings. Publishing needs its own approval.");
