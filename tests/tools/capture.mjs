// node tests/tools/capture.mjs <output directory>   (TEC_HTML=other index.html for a before image)
import {mkdirSync,writeFileSync} from 'node:fs';import {join,resolve} from 'node:path';import {launch,fixture} from './browser.mjs';
const out=resolve(process.argv[2]??'capture');mkdirSync(out,{recursive:true});
const b=await launch(),seed=fixture(Date.now());let bad=0;
async function scene(name,opt,run,full){const p=await b.page(opt);try{await run?.(p);await p.sleep(1500);writeFileSync(join(out,name+'.png'),await p.shot(full));}catch(e){bad++;console.error(name,e.message);}if(p.errors.length){bad++;console.error(name,p.errors);}await p.close();}
const start=(title,min)=>async p=>{await p.eval(`(()=>{const d=document;d.getElementById('title').value=${JSON.stringify(title)};const v=d.getElementById('directValue');if(directEntry){v.value='${min}';v.dispatchEvent(new Event('input',{bubbles:true}));}else selection={kind:'duration',value:${min}};d.getElementById('form').requestSubmit();})()`);await p.eval('writerIdle()');};
const age=ms=>p=>p.eval(`(()=>{const s=JSON.parse(localStorage.getItem(key));s.active.startAt-=${ms};s.active.plannedEndAt-=${ms};s.active.events.forEach(e=>e.at-=${ms});localStorage.setItem(key,JSON.stringify(s));raw=localStorage.getItem(key);state=s;render();})()`);
const finish=async p=>{await p.click('finish');await p.eval('writerIdle()');};
const mobile={width:390,height:844,touch:true};
await Promise.all([
 scene('web-start',{...mobile}),
 scene('web-over',{...mobile},async p=>{await start('資料の下書き',30)(p);await age(45*6e4)(p);}),
 scene('web-result',{...mobile},async p=>{await start('資料の下書き',30)(p);await age(45*6e4)(p);await finish(p);}),
 scene('web-analysis',{...mobile,seed},p=>p.click('historyToggle'),true),
]);
await Promise.all([
 scene('web-analysis-dark',{...mobile,dark:true,seed},p=>p.click('historyToggle'),true),
 scene('web-analysis-wide',{width:1100,height:900,scale:1,seed},p=>p.click('historyToggle'),true),
 scene('web-analysis-320',{...mobile,width:320,seed},p=>p.click('historyToggle'),true),
]);
const win=(mode,w,h)=>({width:w,height:h,desktop:{mode}});
await Promise.all([
 scene('win-start',{...win('normal',350,258),seed}),
 scene('win-normal',win('normal',350,282),async p=>{await start('資料の下書き',30)(p);await age(12*6e4)(p);}),
 scene('win-mini',win('mini',280,184),async p=>{await start('資料の下書き',30)(p);await age(45*6e4)(p);}),
 scene('win-micro',win('micro',190,96),async p=>{await start('資料の下書き',30)(p);await age(45*6e4)(p);}),
 scene('win-micro-result',win('micro',190,96),async p=>{await start('資料の下書き',30)(p);await age(45*6e4)(p);await finish(p);}),
 scene('win-result',win('normal',350,282),async p=>{await start('資料の下書き',30)(p);await age(45*6e4)(p);await finish(p);}),
]);
await b.close();console.log(bad?'FAIL '+bad:'captured '+out);process.exit(bad?1:0);
