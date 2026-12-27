// Plan, measure, compare and reuse in the simulated Windows host. Synthetic data only.
// AI proposal -> correction -> import -> measurement -> comparison -> reuse. node tests/tools/worksets-loop.mjs
import {launch} from './browser.mjs';
const steps=async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m);},sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(f,m)=>{for(let i=0;i<150;i++){if(f())return;await sleep(30);}throw Error('timeout '+m);};
 const w=window,d=document,$=id=>d.getElementById(id),key="time-estimate-checker.v1",set=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new w.Event("input",{bubbles:true}));};
 const state=()=>JSON.parse(w.localStorage.getItem(key)??'{"active":null,"records":[]}');
 w.openWorksets();await wait(()=>$("ws-new"),"worksets");
 $("ws-new").click();$("ws-mode-json").click();
 const f="```";set("ws-json","案です。\n\n"+f+"json\n"+JSON.stringify({kind:"tec.work-set",schema_version:1,title:"架空の計画",items:[{id:"a",title:"準備",estimate_minutes:5},{id:"b",title:"本番",estimate_minutes:null}]})+"\n"+f);
 $("ws-preview").click();assert($("worksetsPanel").textContent.includes("実測ではありません"),"proposal is labelled");
 set("ws-preview-minutes-1","1時間30分");assert($("ws-preview-summary").textContent.includes("95分"),"readable duration accepted");
 $("ws-confirm").click();await wait(()=>$("ws-items"),"created");assert(state().active===null,"importing never starts a timer");assert(!$("ws-compare")&&!$("ws-template-measured"),"no comparison before measuring");
 $("ws-items").querySelector("[data-act=select]").click();await wait(()=>!$("setup").hidden,"selected");assert(state().active===null&&$("title").value==="準備","selection only fills the start form");
 $("form").requestSubmit();await w.writerIdle();await wait(()=>!$("running").hidden,"started");await sleep(60);$("finish").click();await w.writerIdle();
 assert(state().records.length===1&&state().records[0].initialEstimateMs===300000,"measured with the reviewed estimate");
 assert($("again")&&!$("result").hidden,"result first");$("again").click();
 await wait(()=>$("ws-new")||$("ws-items"),"set reopened");if(!$("ws-items")){d.querySelector("[data-set]").click();await wait(()=>$("ws-items"),"set");}
 assert($("ws-compare").textContent.includes("計画 5分")&&$("ws-items").querySelector("[data-actual]").textContent.includes("実績"),"plan and measurement are separate");
 $("ws-template").open=true;$("ws-template-measured").click();assert($("ws-preview-minutes-0").value==="1"&&$("ws-preview-minutes-1").value==="90","measured minutes offered for review");
 assert(state().active===null&&state().records.length===1,"reuse does not measure");assert(d.documentElement.scrollWidth<=innerWidth+1,"no overflow");
};
const b=await launch();let failed=true;
try{
 const p=await b.page({width:480,height:560,scale:2,desktop:{role:'timer',mode:'normal'}});
 await p.eval('('+steps+')()');if(p.errors.length)throw Error(p.errors.join('\n'));
 if(process.argv[2]){const {writeFileSync}=await import('node:fs');writeFileSync(process.argv[2]+'/win-worksets-reuse.png',await p.shot());await p.eval("document.querySelector('.ws-head button').click();document.querySelector('[data-set]').click()");await p.sleep(200);writeFileSync(process.argv[2]+'/win-worksets-compare.png',await p.shot());}
 failed=false;console.log('PASS worksets loop');
}catch(e){console.error(e.message);}finally{await b.close();}
process.exit(failed?1:0);
