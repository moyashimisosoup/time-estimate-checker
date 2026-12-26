// Dependency-free Chromium/Edge driver for local review. Synthetic data only.
// All page traffic is answered from this repository; nothing reaches the network.
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const candidates=[process.env.TEC_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/google-chrome','/usr/bin/chromium'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

export async function launch(){
 const exe=candidates.find(p=>p&&existsSync(p));if(!exe)throw Error('Chromium browser unavailable');
 const profile=mkdtempSync(join(tmpdir(),'tec-review-'));
 const child=spawn(exe,['--headless=new','--remote-debugging-port=0','--no-first-run','--disable-background-networking','--disable-extensions',...(process.platform==='linux'?['--no-sandbox']:[]),'--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 // Edge hands over to another process: the spawned one exits at once and killing it
 // does nothing. Read the port file and always shut down through the protocol.
 let url;for(let i=0;i<400&&!url;i++){await sleep(100);try{const [port,path]=readFileSync(join(profile,'DevToolsActivePort'),'utf8').trim().split('\n');if(path)url='ws://127.0.0.1:'+port.trim()+path.trim();}catch{}}
 if(!url){child.kill();throw Error('browser start timeout, exit '+child.exitCode);}
 const ws=new WebSocket(url);await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no;});
 let seq=0;const waiting=new Map(),listeners=new Set();
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=waiting.get(m.id);waiting.delete(m.id);m.error?p.no(Error(m.error.message)):p.ok(m.result);}else for(const f of listeners)f(m);};
 const send=(method,params={},sessionId)=>new Promise((ok,no)=>{const id=++seq;waiting.set(id,{ok,no});ws.send(JSON.stringify({id,method,params,sessionId}));});
 // An orphaned browser would stay in memory, so close it on unexpected failure too.
 const crash=e=>{console.error(e);send('Browser.close').catch(()=>{});setTimeout(()=>process.exit(1),500);};
 process.once('uncaughtException',crash);process.once('unhandledRejection',crash);
 return {
  async page({width=390,height=844,scale=2,dark=false,reduced=false,touch=false,desktop=null,seed=null,origin,live=null}={}){
   const base=origin??(desktop?'https://time-estimate-checker.local':'https://tec-review.test');
   const {browserContextId}=await send('Target.createBrowserContext');
   const {targetId}=await send('Target.createTarget',{url:'about:blank',browserContextId});
   const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
   const s=(m,p)=>send(m,p,sessionId),errors=[];
   listeners.add(m=>{
    if(m.sessionId!==sessionId)return;
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);
    if(m.method==='Fetch.requestPaused'){
     const u=new URL(m.params.request.url),ok=u.origin===base&&u.pathname==='/index.html';
     s('Fetch.fulfillRequest',ok?{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'content-type',value:'text/html; charset=utf-8'}],body:readFileSync(process.env.TEC_HTML??join(root,'index.html')).toString('base64')}:{requestId:m.params.requestId,responseCode:404}).catch(()=>{});
    }
   });
   await s('Page.enable');await s('Runtime.enable');if(!live)await s('Fetch.enable',{patterns:[{urlPattern:'*'}]});
   await s('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:touch});
   if(touch)await s('Emulation.setTouchEmulationEnabled',{enabled:true});
   await s('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:dark?'dark':'light'},{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]});
   if(desktop)await s('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
     Object.defineProperty(window,'tecDesktopDual',{value:true});Object.defineProperty(window,'tecDesktopRole',{value:${JSON.stringify(desktop.role??'timer')}});
     let g=0;const ls=[];window.__posted=[];const w={addEventListener:(t,f)=>ls.push(f),postMessage:m=>{window.__posted.push(m);const p=/^phase:(\\w+)$/.exec(m);if(p)setTimeout(()=>{const mode=p[1]==='setup'||p[1]==='worksets'?'normal':${JSON.stringify(desktop.mode??'normal')};for(const f of ls)f({data:'layout:'+mode+':'+(++g)+':'+p[1]});},0);}};
     window.chrome=window.chrome||{};Object.defineProperty(window.chrome,'webview',{value:w,configurable:true});})()`});
   if(seed)await s('Page.addScriptToEvaluateOnNewDocument',{source:`if(!sessionStorage.__seeded){sessionStorage.__seeded=1;const d=${JSON.stringify(seed)};for(const k in d)localStorage.setItem(k,d[k]);}`});
   const evaluate=async expression=>{const r=await s('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value;};
   const load=async()=>{await s('Page.navigate',{url:base+'/index.html'});for(let i=0;i<200;i++){await sleep(25);try{if(await evaluate("location.pathname==='/index.html'&&document.readyState==='complete'"))return;}catch{}}throw Error('page load timeout');};
   if(live)await s('Page.navigate',{url:live});else await load();
   return {
    errors,eval:evaluate,reload:load,sleep,
    click:id=>evaluate(`document.getElementById(${JSON.stringify(id)}).click()`),
    key:async(key,opt={})=>{const p={key,code:opt.code??key,windowsVirtualKeyCode:opt.vk??({Enter:13,Tab:9,Escape:27,ArrowDown:40,ArrowUp:38,ArrowLeft:37,ArrowRight:39,' ':32}[key]??0),modifiers:opt.modifiers??0,...(key==='Enter'?{text:'\r'}:key===' '?{text:' '}:{})};await s('Input.dispatchKeyEvent',{type:'keyDown',...p});await s('Input.dispatchKeyEvent',{type:'keyUp',...p,text:undefined});},
    type:text=>s('Input.insertText',{text}),
    async shot(full=false){let clip;if(full){const m=await s('Page.getLayoutMetrics');clip={x:0,y:0,width,height:Math.min(16000,Math.ceil(m.cssContentSize.height)),scale:1};}const r=await s('Page.captureScreenshot',{format:'png',captureBeyondViewport:full,clip});return Buffer.from(r.data,'base64');},
    resize:(w,h)=>s('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:scale,mobile:touch}),
    close:()=>send('Target.closeTarget',{targetId})
   };
  },
  async close(){const gone=new Promise(r=>{ws.onclose=r;setTimeout(r,5000);});send('Browser.close').catch(()=>{});await gone;for(let i=0;i<20;i++){try{rmSync(profile,{recursive:true,force:true});break;}catch{await sleep(150);}}}
 };
}

// Deterministic synthetic history. Titles and values are fictional.
export function fixture(now,n=64){
 let seed=20261223;const rnd=()=>{seed=seed*1103515245+12345&0x7fffffff;return seed/0x7fffffff;};
 const kinds=[['資料の下書き',30,1.45],['メールの返信',10,1.1],['部屋の片づけ',15,.8],['読書ノート',45,1.25],['買い物リスト',5,1.3]],records=[];
 for(let i=0;i<n;i++){
  const [title,base,bias]=kinds[Math.floor(rnd()*kinds.length)],est=base*(rnd()<.25?2:1),drift=1-.25*i/n;
  const start=Math.floor(now-(n-i)*1.4*864e5-Math.floor(rnd()*9)*36e5),work=Math.max(1,Math.round(est*(1+(bias-1+.5*(rnd()-.35))*drift)))*6e4,pause=rnd()<.3?Math.round(rnd()*8+1)*6e4:0;
  const events=[{type:'start',at:start}];if(pause)events.push({type:'pause',at:start+work/2},{type:'resume',at:start+work/2+pause});events.push({type:'complete',at:start+work+pause});
  records.unshift({id:'fx-'+i,title,initialEstimateMs:est*6e4,estimateBasis:'elapsed',entryMode:'prospective',startAt:start,plannedEndAt:start+est*6e4,zone:'Asia/Tokyo',offset:-540,status:'completed',events,qualityFlags:[],endAt:start+work+pause,wall:work+pause,active:work,paused:pause});
 }
 // One stop-forgotten outlier, one unestimated and one retrospective record.
 const at=now-5*864e5,done=(o)=>({zone:'Asia/Tokyo',offset:-540,status:'completed',qualityFlags:[],...o});
 records.unshift(done({id:'fx-out',title:'資料の下書き',initialEstimateMs:18e5,estimateBasis:'elapsed',entryMode:'prospective',startAt:at,plannedEndAt:at+18e5,events:[{type:'start',at},{type:'complete',at:at+288e5}],endAt:at+288e5,wall:288e5,active:288e5,paused:0}));
 records.unshift(done({id:'fx-none',title:'散歩',initialEstimateMs:null,estimateBasis:'elapsed',entryMode:'no_estimate',startAt:at+4e7,plannedEndAt:null,events:[{type:'start',at:at+4e7},{type:'complete',at:at+42e6}],endAt:at+42e6,wall:2e6,active:2e6,paused:0}));
 records.unshift(done({id:'fx-retro',title:'打ち合わせ',initialEstimateMs:null,estimateBasis:'unknown',entryMode:'retrospective',startAt:at+5e7,plannedEndAt:null,events:[{type:'retrospective',at:at+6e7}],qualityFlags:['retrospective','unknown_active'],endAt:at+53e6,wall:3e6,active:null,paused:null}));
 return {'time-estimate-checker.v1':JSON.stringify({schema_version:1,active:null,records})};
}
