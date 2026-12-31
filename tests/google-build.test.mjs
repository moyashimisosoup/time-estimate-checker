import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {desktopLogin} from "../sync/google-entry.mjs";
const script=fileURLToPath(new URL("../evaluation/google/build.mjs",import.meta.url)),policy=readFileSync(new URL("../desktop/CloudPilotPolicy.cs",import.meta.url),"utf8");
const good={login:"https://login.example.invalid",sync:"https://synthetic.supabase.co/functions/v1/tec-staging-sync/",returnTo:"https://app.example.invalid/tool/"};
test("one set of Web files; the Windows app may read every one; off without settings",()=>{
 const dir=mkdtempSync(join(tmpdir(),"tec-google-"));
 try{
  const run=(name,config)=>{const a=[script,join(dir,name)];if(config){writeFileSync(join(dir,name+".json"),JSON.stringify(config));a.push(join(dir,name+".json"));}execFileSync(process.execPath,a,{stdio:"pipe"});return join(dir,name);};
  const off=run("off"),on=run("on",good),list=d=>[...readdirSync(d).filter(n=>n!=="sync"),...readdirSync(join(d,"sync")).map(n=>"sync/"+n)].sort();
  assert.equal(readFileSync(join(off,"pilot-runtime.json"),"utf8"),"null\n");assert.equal(readFileSync(join(off,"google-config.mjs"),"utf8"),"export default null;\n");
  assert.deepEqual(list(off),list(on));assert.deepEqual(JSON.parse(readFileSync(join(on,"pilot-runtime.json"),"utf8")),good);
  assert.deepEqual(list(on).filter(n=>readFileSync(join(on,n),"utf8")!==readFileSync(join(off,n),"utf8")),["MANIFEST.json","google-config.mjs","pilot-runtime.json"]);
  const readable=policy.slice(policy.indexOf("LocalFiles=new"),policy.indexOf("};",policy.indexOf("LocalFiles=new")));
  for(const n of list(on).filter(n=>n.endsWith(".mjs")))assert.ok(readable.includes('"'+n+'"'),"Windows app cannot read "+n);
  assert.ok(!list(on).some(n=>/supabase|pilot-entry|gateway/.test(n)));
  for(const bad of [{...good,login:"https://login.example.invalid/"},{...good,sync:"https://sync.example.invalid/"},{...good,secret:"x"}]){assert.throws(()=>run("bad"+Math.random(),bad));}
  assert.throws(()=>run("off"));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("Windows sign-in: asks for a port, opens the browser, accepts one answer",async()=>{
 const sent=[],done=[];let hear;const bridge={postMessage:m=>sent.push(m),addEventListener:(_,f)=>{hear=f;},removeEventListener:()=>{hear=null;}};
 const login={start:async back=>good.login+"/login?"+new URLSearchParams({return_to:back}),finish:async a=>new URL(a).searchParams.get("code")==="ok"?{ok:true}:new URL(a).searchParams.get("code")==="offline"?Promise.reject(Error("offline")):null};
 const d=desktopLogin(bridge,login,r=>done.push(r));await d.start();assert.deepEqual(sent,["login:listen"]);
 for(const noise of ["layout:normal:1:running","login:port:80","login:port:12345x",{a:1}])await hear({data:noise});assert.equal(sent.length,1);
 await hear({data:"login:port:50123"});assert.equal(sent[1],"login:open:"+good.login+"/login?return_to=http%3A%2F%2F127.0.0.1%3A50123%2Flogin");
 for(const q of ["?code=ok&state=s","?code=offline&state=s","?x=1"])await hear({data:"login:back:"+q});await hear({data:"login:failed"});
 assert.deepEqual(done.map(r=>r.ok),[true,false,false,false]);d.dispose();assert.equal(hear,null);
});
