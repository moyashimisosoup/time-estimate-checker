import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../worksets/model.mjs';
const timer={active:null,records:[]};
function make(){return W.createSet(W.empty(),{setId:'s',title:'反復作業',rows:[{title:'確認',estimateMinutes:10},{title:'確認',estimateMinutes:10},{title:'集計',estimateMinutes:5},{title:'未設定',estimateMinutes:null}],itemIds:['a','b','c','d'],now:1});}
const predict=(title,ms)=>title==='確認'?{scope:'task',n:5,p50:ms*1.5}:{scope:'all',n:20,p50:ms*2};
test('Q3 repeated tasks, same-title calibration and missing coverage are separate',()=>{
 const s=make(),before=JSON.stringify(s),p=W.forecastWorkset(s,timer,'s',predict);
 assert.deepEqual([p.corrected,p.manual,p.unknown,p.excluded,p.baselineMs,p.correctedMs,p.manualMs,p.scenarioMs],[2,1,1,0,1500000,1800000,300000,null]);
 assert.equal(JSON.stringify(s),before);
 assert.equal(p.rows[2].kind,'plan');
});
test('Q3 no complete total when held; valid full scenario is not a probability',()=>{
 const s=make();s.sets[0].items.pop();
 assert.equal(W.forecastWorkset(s,timer,'s',predict).scenarioMs,2100000);
 const held=W.setDeferred(s,timer,'s','b',true,2);
 const p=W.forecastWorkset(held,timer,'s',predict);assert.equal(p.excluded,1);assert.equal(p.scenarioMs,null);
 const sparse=W.forecastWorkset(s,timer,'s',()=>({scope:'task',n:4,p50:1}));assert.equal(sparse.corrected,0);
});
test('Q4 template has no status, record or internal IDs and restores only fresh plan',()=>{
 const s=W.setDeferred(make(),timer,'s','b',true,2);
 const json=W.templateWorkset(s,'s'),data=JSON.parse(json),p=W.parseAiWorkset(json);
 assert.equal(data.items[0].id,'t1');assert.equal(p.errors.length,0);assert.equal(p.unknown,1);
 assert.deepEqual(Object.keys(data.items[1]).sort(),['estimate_minutes','id','title']);
 const next=W.createSet(s,{setId:'fresh',title:p.title,rows:p.rows,itemIds:['e','f','g','h'],now:3});
 assert.equal(next.sets[0].items[1].deferred,true);assert.equal(next.sets[1].items[1].deferred,false);assert.equal(next.links.length,0);
});
