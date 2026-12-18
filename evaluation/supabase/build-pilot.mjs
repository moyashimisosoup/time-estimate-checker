// Assemble a disposable, self-contained pilot frontend from the reviewed SDK lock.
import {readFileSync,writeFileSync,existsSync,copyFileSync,mkdirSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {fixturePatch} from "../../sync/owner-pilot-fixture.mjs";
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,"../.."),out=join(here,"pilot-dist");
const ok=(x,m)=>{if(!x)throw Error(m);};
ok(!existsSync(out),"pilot-dist already exists; use a clean checkout");
const args=process.argv.slice(2);
const owner=args[0]==="--owner-fixture";if(owner)args.shift();
ok(args.length===0||args.length===2&&args[0]==="--private-config","invalid pilot build arguments");
let config=null;
if(args.length){
 const raw=readFileSync(resolve(args[1]),"utf8");
 ok(Buffer.byteLength(raw)<=8192,"pilot configuration too large");
 config=JSON.parse(raw);
 ok(config&&Object.keys(config).length===4&&["frontendOrigin","projectUrl","publishableKey","baseUrl"].every(k=>typeof config[k]==="string"),"invalid pilot config");
 const front=new URL(config.frontendOrigin);
 if(owner)ok(config.frontendOrigin==="https://time-estimate-checker-owner-pilot.local","owner pilot exact origin required");
 else ok(config.frontendOrigin!=="https://time-estimate-checker-owner-pilot.local","owner origin requires owner build");
 ok(front.protocol==="https:"&&front.origin===config.frontendOrigin&&!front.hostname.endsWith(".github.io")&&front.hostname!=="github.io"&&front.hostname!=="localhost","dedicated HTTPS frontend required");
 ok(/^https:\/\/[a-z0-9-]{1,63}\.supabase\.co$/.test(config.projectUrl)&&/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(config.publishableKey)&&config.baseUrl===config.projectUrl+"/functions/v1/tec-staging-sync/","exact provider and publishable key required");
}
const pkgDir=join(here,"node_modules/@supabase/supabase-js"),pkg=JSON.parse(readFileSync(join(pkgDir,"package.json"),"utf8"));
ok(pkg.version==="2.120.0","unexpected SDK version");
const umd=join(pkgDir,"dist/umd/supabase.js");ok(existsSync(umd),"SDK UMD missing");
mkdirSync(join(out,"sync"),{recursive:true});mkdirSync(join(out,"vendor"));
const modules=["account.mjs","archive.mjs","auth-panel.mjs","client.mjs","conflict-review.mjs","migration.mjs","outbox.mjs","owner-pilot-fixture.mjs","protocol.mjs","reflection.mjs","review-panel.mjs","revision-review.mjs","session-fence.mjs","supabase-auth.mjs","web-identity.mjs"];
for(const m of modules)copyFileSync(join(repo,"sync",m),join(out,"sync",m));
copyFileSync(umd,join(out,"vendor/supabase.js"));
copyFileSync(join(here,"pilot-entry.mjs"),join(out,"pilot-entry.mjs"));
writeFileSync(join(out,"pilot-config.mjs"),"export default "+JSON.stringify(config)+";\n");
writeFileSync(join(out,"pilot-runtime.json"),JSON.stringify(config)+"\n");
const html=readFileSync(join(repo,"index.html"),"utf8");
ok(html.includes("</body>"),"HTML closing body missing");
// Bind the desktop-only UI contract to the separate native origin in this bundle only.
const oldDesktop='location.origin==="https://time-estimate-checker.local"';
if(owner)ok(html.split(oldDesktop).length===2,"desktop origin boundary changed");
const page=owner?html.replace(oldDesktop,'location.origin==="https://time-estimate-checker-owner-pilot.local"'):html;
const patched=page.replace("</body>",'<script src="vendor/supabase.js"></script><script type="module" src="pilot-entry.mjs"></script></body>');
writeFileSync(join(out,"index.html"),patched);
// Preserve the license files supplied by each locked dependency. No public deployment.
const lock=JSON.parse(readFileSync(join(here,"package-lock.json"),"utf8")),notices=[];
for(const [path,info] of Object.entries(lock.packages)){
 if(!path)continue;
 const dir=join(here,path),names=readdirSync(dir).filter(n=>/^(license|licence|copying|notice)(\..*)?$/i.test(n));
 ok(names.length>0,"dependency license file unavailable: "+path);
 for(const n of names)notices.push(path+" "+info.version+" / "+n+"\n"+readFileSync(join(dir,n),"utf8"));
}
writeFileSync(join(out,"THIRD_PARTY_NOTICES.txt"),notices.join("\n\n"));
if(owner){
 writeFileSync(join(out,"owner-pilot-marker.json"),JSON.stringify({kind:"tec-owner-two-device-v1",syntheticOnly:true})+"\n");
 for(const v of ["A","B"])writeFileSync(join(out,"owner-fixture-"+v+".json"),JSON.stringify(fixturePatch(v),null,2)+"\n");
}
const files=["index.html","pilot-entry.mjs","pilot-config.mjs","pilot-runtime.json","vendor/supabase.js","THIRD_PARTY_NOTICES.txt",...modules.map(m=>"sync/"+m),...(owner?["owner-pilot-marker.json","owner-fixture-A.json","owner-fixture-B.json"]:[])];
writeFileSync(join(out,"MANIFEST.json"),JSON.stringify({kind:owner?"tec-owner-two-device-v1":"tec-isolated-pilot",sdk:pkg.version,files:Object.fromEntries(files.map(f=>[f,createHash("sha256").update(readFileSync(join(out,f))).digest("hex")]))},null,2)+"\n");
console.log(config===null?"Built disabled-by-default pilot frontend with local SDK and notices.":"Built an explicitly configured private pilot. Do not publish this artifact or configuration.");
