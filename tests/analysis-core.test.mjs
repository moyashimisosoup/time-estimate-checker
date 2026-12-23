import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const c=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+';makeCore()');
const T=Date.UTC(2026,10,2,0),HOUR=3600000,plain=v=>JSON.parse(JSON.stringify(v));
let id=0;const rec=(minutes,actual,at=T+(id*HOUR*7),title='架空')=>c.transition(c.start('r'+(id++),title,minutes*60000,at,'Asia/Tokyo',-540),'complete',at+actual*60000);

test('coverage accounts for every completed record exactly once',()=>{
 const none=c.transition(c.start('n','散歩',null,T,'Asia/Tokyo',-540),'complete',T+60000),retro=c.retrospective('t','会議',T,T+60000,'Asia/Tokyo',-540,T+99999);
 const rows=[rec(10,12),{...rec(10,12),analysisExcluded:true},none,retro,{...rec(10,12),wall:NaN},c.start('live','計測中',60000,T,'Asia/Tokyo',-540)],v=plain(c.coverage(rows));
 assert.deepEqual(v,{total:5,used:1,noEstimate:1,retrospective:1,manual:1,invalid:1});
});
test('outliers are flagged for review, never removed, and need enough records',()=>{
 const rows=Array.from({length:12},(_,i)=>rec(30,33+i));assert.equal(c.outliers(rows).length,0);
 const far=rec(30,480);assert.deepEqual(plain(c.outliers([...rows,far]).map(r=>r.id)),[far.id]);
 assert.equal(c.outliers([...rows.slice(0,4),far]).length,0);assert.equal(c.stats([...rows,far]).n,13);
});
test('automatic axis fits the bulk and reports everything outside; full range hides nothing',()=>{
 const rows=[...Array.from({length:20},(_,i)=>rec(10+i,12+i)),rec(30,480)];
 const auto=c.scatterClusters(rows,'auto'),all=c.scatterClusters(rows,'all'),count=v=>v.marks.reduce((n,m)=>n+m.records.length,0);
 assert.ok(auto.axis.limit<=60,String(auto.axis.limit));assert.equal(auto.outside.length,1);assert.equal(count(auto)+auto.outside.length,21);
 assert.ok(all.axis.limit>=480);assert.equal(all.outside.length,0);assert.equal(count(all),21);
});
test('records at one position share a mark and keep their details',()=>{
 const rows=[rec(30,45),rec(30,45),rec(30,45),rec(30,20)],v=c.scatterClusters(rows,'all');
 assert.deepEqual(plain(v.marks.map(m=>[m.late,m.records.length]).sort()),[[false,1],[true,3]]);
});
test('axis steps are round, bounded and cover the maximum',()=>{
 for(const kind of ['minutes','ratio'])for(const max of [.05,.9,1,7,61,480,10080,1e6,0,NaN]){const a=c.axisFor(max,kind);assert.ok(a.ticks.length>=2&&a.ticks.length<=8,kind+max+' '+a.ticks.length);assert.ok(a.limit>=(max>0?max:0)-1e-9);assert.equal(a.ticks[0],0);}
 assert.equal(c.axisFor(90).limit,90);assert.equal(c.axisFor(130).limit,150);
});
test('rolling median uses only that record and earlier ones',()=>{
 const rows=Array.from({length:14},(_,i)=>rec(10,10+i,T+i*HOUR*24)),v=c.rolling(rows);
 assert.equal(v.length,10);assert.equal(v[0].n,5);assert.equal(v.at(-1).n,10);
 const cut=c.rolling(rows.slice(0,9));assert.deepEqual(plain(v.slice(0,5)),plain(cut),'later records never change earlier points');
});
test('time groups are chronological and match the record filter',()=>{
 const rows=[rec(10,12,T+6*HOUR*24),rec(20,20,T),rec(90,60,T+HOUR*24)];
 assert.deepEqual(plain(c.groupStats(rows,'week').map(g=>g.name)),['月曜日','火曜日','日曜日']);
 for(const kind of ['task','week','hour','length'])for(const g of c.groupStats(rows,kind))assert.equal(rows.filter(r=>c.groupName(r,kind)===g.name).length,g.n);
});
test('cautious correction moves gradually from no correction toward history',()=>{
 assert.equal(c.cautiousRatio([],'x'),1);
 const few=c.cautiousRatio([rec(10,20,T,'x')],'x'),many=c.cautiousRatio(Array.from({length:60},()=>rec(10,20,T,'x')),'x');
 assert.ok(few>1&&few<1.4,String(few));assert.ok(many>1.8&&many<=2,String(many));
});
test('backtest compares the cautious candidate without seeing the future',()=>{
 const rows=Array.from({length:30},(_,i)=>rec(10,15,T+i*HOUR*24)),v=c.backtest(rows);assert.ok(v.n>0&&v.cautiousMAE<v.baseMAE);
 const changed=rows.map((r,i)=>i===29?{...r,wall:r.wall*9,endAt:r.startAt+r.wall*9}:r),w=c.backtest(changed);
 // Changing only the last record changes only its own error: n is stable and earlier predictions are unaffected.
 assert.equal(w.n,v.n);const delta=rows[29].wall*8;assert.ok(Math.abs((w.cautiousMAE-v.cautiousMAE)*v.n-delta)<1);
});
