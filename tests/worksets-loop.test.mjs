import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../worksets/model.mjs';
const rec=(id,startAt,est,wall)=>({id,startAt,initialEstimateMs:est,status:'completed',wall});
function measured(){
 let s=W.createSet(W.empty(),{setId:'s',title:'架空の計画',rows:[{title:'準備',estimateMinutes:10},{title:'本番',estimateMinutes:30},{title:'片づけ',estimateMinutes:null},{title:'残り',estimateMinutes:5}],itemIds:['a','b','c','d'],now:1});
 const timer={schema_version:1,active:null,records:[]};
 for(const [i,itemId,est,wall] of [[1,'a',10*6e4,15*6e4],[2,'b',40*6e4,30*6e4],[3,'c',null,20000]]){
  s=W.prepare(s,timer,{setId:'s',itemId,recordId:'r'+i,operationId:'o'+i,startedAt:i,adoptedEstimateMs:est,expectedRevision:s.revision});
  timer.records.push(rec('r'+i,i,est,wall));s=W.recover(s,timer).state;
 }
 return {s,timer};
}
test('minutes accept the ways people write a duration and reject the rest',()=>{
 for(const [x,n] of [['90',90],['９０分',90],['1時間',60],['1時間30分',90],['１時間半',90],['1.5時間',90],[' 2 時間 5 分 ',125],['168時間',10080]])assert.equal(W.readMinutes(x),n,x);
 for(const x of ['','0','0分','10081','169時間','1時間30','1.5時間10分','1.33時間','約30分','30秒','-5','1:30','１e3'])assert.equal(W.readMinutes(x),null,x);
 assert.deepEqual(W.parsePaste('企画\t1時間30分\n確認\t').rows.map(r=>r.estimateMinutes),[90,null]);
 assert.equal(W.parsePaste('企画\tすぐ').errors.length,1);
});
test('a fenced chat answer is read, ambiguous or malformed answers are not',()=>{
 const json='{"kind":"tec.work-set","schema_version":1,"title":"案","items":[{"id":"a","title":"準備","estimate_minutes":5}]}',f='```';
 for(const x of [json,f+'json\n'+json+'\n'+f,'作成しました。\r\n\r\n'+f+'json\r\n'+json+'\r\n'+f+'\r\nご確認ください。'])assert.equal(W.parseAiWorkset(x).rows[0].estimateMinutes,5);
 for(const x of [f+'json\n'+json+'\n'+f+'\n'+f+'json\n'+json+'\n'+f,'前置き '+json,f+'json\n'+json])assert.throws(()=>W.parseAiWorkset(x),/JSON/);
});
test('comparison keeps plan, starting estimate and measurement apart',()=>{
 const {s,timer}=measured(),before=JSON.stringify([s,timer]),c=W.compareWorkset(s,timer,'s');
 assert.deepEqual([c.n,c.planMs,c.actualMs,c.withoutPlan],[2,40*6e4,45*6e4,1]);
 assert.deepEqual(c.rows[1],{id:'b',title:'本番',planMs:30*6e4,adoptedMs:40*6e4,actualMs:30*6e4});
 assert.equal(c.rows.some(r=>r.id==='d'),false);
 assert.equal(JSON.stringify([s,timer]),before);
});
test('reuse carries measured minutes only when asked, never identifiers',()=>{
 const {s,timer}=measured(),plan=JSON.parse(W.templateWorkset(s,'s')),next=JSON.parse(W.templateWorkset(s,'s',timer));
 assert.deepEqual(plan.items.map(i=>i.estimate_minutes),[10,30,null,5]);
 assert.deepEqual(next.items.map(i=>i.estimate_minutes),[15,30,1,5]);
 assert.equal(W.parseAiWorkset(JSON.stringify(next)).errors.length,0);
 assert.doesNotMatch(JSON.stringify(next),/"r1"|"a"|"o1"/);
});
