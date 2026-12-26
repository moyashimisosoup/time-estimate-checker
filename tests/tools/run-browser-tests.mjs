// Same browser pages as CI (tests/outbox_browser.py), one browser, isolated contexts, three at a time.
// node tests/tools/run-browser-tests.mjs [page ...]
import {createServer} from 'node:http';import {readFileSync} from 'node:fs';import {extname,join,normalize} from 'node:path';import {launch,root} from './browser.mjs';
const all=['outbox','analysis','explore','app','sync-review','live-sync','signed-session','auth-ui','worksets-view'],pages=process.argv.length>2?process.argv.slice(2):all;
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
const b=await launch();let failed=0;
async function run(name){
 let done;const result=new Promise(r=>done=r),t=setTimeout(()=>done('timeout'),45000),began=Date.now();
 // A separate port gives every page its own storage and lock scope.
 const server=createServer((q,r)=>{
  if(q.method==='POST'&&q.url==='/__result'){let s='';q.on('data',d=>s+=d);q.on('end',()=>{r.writeHead(204).end();done(s);});return;}
  try{const p=normalize(decodeURIComponent(new URL(q.url,'http://x').pathname)).replace(/^[\\/]+/,'');if(p.startsWith('..'))throw 0;const data=readFileSync(join(root,p));r.writeHead(200,{'content-type':types[extname(p)]??'application/octet-stream'}).end(data);}catch{r.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const page=await b.page({width:1100,height:900,scale:1,live:'http://127.0.0.1:'+server.address().port+'/tests/'+name+'-browser.html'});
 const message=await result;clearTimeout(t);
 if(message!=='PASS')failed++;
 console.log((message==='PASS'?'ok   ':'FAIL ')+name+' '+((Date.now()-began)/1000).toFixed(1)+'s'+(message==='PASS'?'':' '+message.slice(0,600)+' '+page.errors.join(' ').slice(0,400)));
 await page.close();server.closeAllConnections();server.close();
}
try{const queue=[...pages];await Promise.all([0,1,2].map(async()=>{while(queue.length)await run(queue.shift());}));}finally{await b.close();}
process.exit(failed?1:0);
