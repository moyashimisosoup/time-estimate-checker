import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as W from '../worksets/model.mjs';
const blank=()=>({schema_version:1,active:null,records:[],predictionTrials:[]});
function fixture(){
 const s=W.createSet(W.empty(),{setId:'set',title:'fixture',rows:[{title:'a',estimateMinutes:5}],itemIds:['item'],now:100});
 const p=W.prepare(s,blank(),{setId:'set',itemId:'item',recordId:'rec',operationId:'op',startedAt:200,adoptedEstimateMs:300000,expectedRevision:s.revision});
 const t={...blank(),records:[{id:'rec',startAt:200,initialEstimateMs:300000,status:'completed'}]};
 return {p,t,s:W.recover(p,t).state};
}
test('local bundle retains timer and sidecar without changing either',()=>{const {s,t}=fixture(),before=JSON.stringify(t),b=W.makeBackup(s,t);assert.equal(b.kind,'tec.worksets.local-backup');assert.equal(W.checkLinks(s,t,{finishedOnly:true}),true);assert.deepEqual(W.restoreSidecar(JSON.parse(JSON.stringify(b)),null,t),s);assert.equal(JSON.stringify(t),before);});
test('restore refuses overwrite and mismatched or absent record',()=>{const {s,t}=fixture(),b=W.makeBackup(s,t);assert.throws(()=>W.restoreSidecar(b,JSON.stringify(s),t));assert.throws(()=>W.restoreSidecar(b,null,blank()));assert.throws(()=>W.restoreSidecar(b,null,{...t,records:[{...t.records[0],startAt:201}]}));assert.throws(()=>W.restoreSidecar({...b,kind:'other'},null,t));});
test('unresolved reservation can be archived but never approved for update/restore',()=>{const {p,t}=fixture(),b=W.makeBackup(p,t);assert.throws(()=>W.checkLinks(p,t,{finishedOnly:true}));assert.throws(()=>W.restoreSidecar(b,null,t));});
test('running link is valid for live archive but not finished update',()=>{const {s,t}=fixture(),r={...t.records[0],status:'paused'},active={...blank(),active:r};assert.equal(W.checkLinks(s,active),true);assert.throws(()=>W.checkLinks(s,active,{finishedOnly:true}));assert.throws(()=>W.restoreSidecar(W.makeBackup(s,active),null,t));});
