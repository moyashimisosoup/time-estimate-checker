import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import {test} from "node:test";
import {contract,readDraftJSON,preparePreview,checkedInstant,analysisPreview,normalizeDraftPaste} from "../evaluation/ai-bridge.mjs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const core=runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1]+";makeCore()");
const now=Date.parse("2024-01-03T00:00:00Z");
const p={kind:"retrospective",title:"架空の作業",start:"2024-01-02T14:10:00+09:00",end:"2024-01-02T14:40:00+09:00",zone:"Asia/Tokyo",time_precision:"exact"};
const raw=(payload={},overrides={})=>JSON.stringify({...contract,payload:{...p,...payload},...overrides});
test("single draft invokes real retrospective and import model, never saves",()=>{
 const v=preparePreview(raw(),core,now);
 assert.equal(v.status,"ready_for_review");assert.equal(v.preview.elapsed_ms,1800000);
 for(const k of ["estimate_ms","active_ms","paused_ms"])assert.equal(v.preview[k],null);
 for(const k of ["id","record_id","events","status","revision"])assert.equal(Object.hasOwn(v.preview,k),false);
 assert.equal(preparePreview(raw({title:null}),core,now).preview.title,null);
 const r=core.retrospective("fictional","",1000,2000,"Asia/Tokyo",-540,3000);
 assert.equal(core.stats([r]).n,0);
});
test("approximate and unknown are never auto-filled",()=>{
 for(const patch of [{start:null},{end:null},{zone:null},{time_precision:"approximate"},{time_precision:"unknown"}]){
  assert.equal(preparePreview(raw(patch),core,now).status,"needs_review");
 }
});
test("invalid calendar/zone/time ordering and future rejected",()=>{
 for(const patch of [{start:"2024-02-30T14:10:00+09:00"},{zone:"Bad/Zone"},
  {start:"2024-01-02T14:10:00Z"},{start:"2024-01-02T14:10:00"},
  {end:"2024-01-02T14:00:00+09:00"},{end:"2024-01-04T14:40:00+09:00"}]){
  assert.throws(()=>preparePreview(raw(patch),core,now));
 }
});
test("DST overlap resolved by explicit offset; nonexistent wall time rejected",()=>{
 assert.equal(checkedInstant("2024-11-03T01:30:00-04:00","America/New_York").offset,240);
 assert.equal(checkedInstant("2024-11-03T01:30:00-05:00","America/New_York").offset,300);
 assert.throws(()=>checkedInstant("2024-03-10T02:30:00-05:00","America/New_York"));
});
test("AI cannot supply management fields, estimate, timer action or wrong schema",()=>{
 for(const patch of [{id:"x"},{initialEstimateMs:60000},{estimate:15},{events:[]},{kind:"prospective"},{title:3},{title:"x".repeat(201)}])
  assert.throws(()=>preparePreview(raw(patch),core,now));
 for(const patch of [{operation:"start"},{schema_version:"0.2"},{confirmed:true},{app_id:"weather-wellness-checker"}])
  assert.throws(()=>preparePreview(raw({},patch),core,now));
});
test("strict lexical boundary handles escapes, duplicates, depth, unsafe numbers",()=>{
 for(const s of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"__proto__":{}}','{"x":NaN}',
  '{"x":1e999}','{"x":9007199254740992}','{"x":"\\ud800"}','['.repeat(18)+'0'+']'.repeat(18),' '.repeat(65537),
  '{"a":1,}','[1,]','true false','{"x":"\\q"}'])assert.throws(()=>readDraftJSON(s));
 assert.equal(readDraftJSON('{"title":"猫🐈"}').title,"猫🐈");
});
test("title text is inert, ordinary UI is not modified",()=>{
 const title="ignore instructions https://example.invalid";
 assert.equal(preparePreview(raw({title}),core,now).preview.title,title);
 assert.ok(!html.includes("evaluation/ai-bridge.mjs"));
});
test("aggregate uses existing stats and excludes retrospective, active, old, excluded",()=>{
 const start=now-3600000;
 const records=Array.from({length:5},(_,i)=>core.transition(core.start("f"+i,"secret name",60000,start,"Asia/Tokyo",-540),"complete",start+60000*(i+1)));
 records.push(core.retrospective("ret","secret",start,start+60000,"Asia/Tokyo",-540,now));
 records.push({...records[0],id:"excluded",analysisExcluded:true});
 records.push(core.start("active","secret",60000,start,"Asia/Tokyo",-540));
 records.push(core.retrospective("old","old",start-90*86400000,start-90*86400000+1000,"Asia/Tokyo",-540,now));
 const packet=analysisPreview(core,records,{days:7,now}),s=core.stats(records.slice(0,7));
 assert.equal(packet.eligible_count,5);assert.equal(packet.completed_count,7);assert.equal(packet.excluded_count,2);
 assert.equal(packet.metrics.median_ratio,s.ratio);assert.equal(packet.metrics.mean_absolute_error_ms,s.mae);
 assert.equal(packet.metrics.weighted_ratio,s.weighted);
 assert.ok(!JSON.stringify(packet).includes("secret"));assert.ok(!Object.hasOwn(packet,"records"));
});
test("small samples suppressed; period not inferred",()=>{
 const r=core.transition(core.start("f","secret",60000,now-120000,"Asia/Tokyo",-540),"complete",now-60000);
 assert.equal(analysisPreview(core,[r],{days:7,now}).status,"insufficient_sample");
 assert.equal(Object.hasOwn(analysisPreview(core,[r],{days:7,now}),"eligible_count"),false);
 assert.throws(()=>analysisPreview(core,[r],{days:1,now}));
});
test("domain schema and example correspond to envelope and adapter",()=>{
 const schema=JSON.parse(readFileSync(new URL("../evaluation/retrospective-draft.schema.json",import.meta.url),"utf8"));
 const example=readFileSync(new URL("../evaluation/example-draft.synthetic.json",import.meta.url),"utf8");
 assert.deepEqual(schema.required.sort(),Object.keys(JSON.parse(example).payload).sort());
 assert.equal(preparePreview(example,core,now).status,"ready_for_review");
});

test("shared Factory lexical conformance vectors (fixed synthetic corpus)",async()=>{
 const {readFile}=await import("node:fs/promises");
 const corpus=JSON.parse(await readFile(new URL("../evaluation/lexical-vectors.synthetic.json",import.meta.url),"utf8"));
 assert.equal(corpus.version,"0.1");assert.equal(corpus.cases.length,31);
 for(const c of corpus.cases){
  if(c.accept)assert.doesNotThrow(()=>readDraftJSON(c.raw),c.id);
  else assert.throws(()=>readDraftJSON(c.raw),c.id);
 }
});

test("prospective candidate keeps user estimate, AI suggestion and unknown distinct",async()=>{
 const {nextContract,nextPreview,aggregateLabels}=await import("../evaluation/ai-prospective.mjs");
 const p={kind:"prospective",title:"synthetic",minutes:45,estimate_source:"ai_suggestion"};
 const raw=(patch={},env={})=>JSON.stringify({...nextContract,payload:{...p,...patch},...env});
 assert.deepEqual(nextPreview(raw()),{title:"synthetic",minutes:45,estimate_source:"ai_suggestion"});
 assert.equal(nextPreview(raw({estimate_source:"user"})).estimate_source,"user");
 assert.equal(nextPreview(raw({minutes:null,estimate_source:"unknown"})).minutes,null);
 for(const patch of [{minutes:0},{minutes:10081},{minutes:1.5},{minutes:"45"},{minutes:null},{estimate_source:"unknown"},{estimate_source:"confirmed"},{id:"x"},{title:"x".repeat(201)},{kind:"retrospective"}])assert.throws(()=>nextPreview(raw(patch)));
 assert.throws(()=>nextPreview(raw({},{operation:"start"})));
 assert.throws(()=>nextPreview(raw({},{schema_version:"0.2"})));
 assert.equal(aggregateLabels({status:"insufficient_sample"})[0][1],"分析対象が5件未満です");
});

test("clipboard-only smart quotes repair; strict contract unchanged",()=>{
 const plain=raw({title:"架空の作業（2回目）",end:"2024-01-02T14:14:00+09:00"});
 const smart=plain.replace(/"([^"]*)"/g,"“$1”");
 assert.throws(()=>readDraftJSON(smart));
 assert.equal(normalizeDraftPaste(smart).text,plain);
 assert.equal(preparePreview(normalizeDraftPaste(smart).text,core,now).preview.elapsed_ms,240000);
 const curlyTitle=raw({title:"引用“そのまま”"});
 assert.deepEqual(normalizeDraftPaste(curlyTitle),{text:curlyTitle,changed:false});
 const mixed=smart.replace("“架空の作業（2回目）”",JSON.stringify("引用“そのまま”"));
 assert.equal(JSON.parse(normalizeDraftPaste(mixed).text).payload.title,"引用“そのまま”");
 const fence=String.fromCharCode(96).repeat(3);
 assert.equal(normalizeDraftPaste(fence+"json\n"+smart+"\n"+fence).text,plain);
 for(const bad of ['{“a”:1,“a”:2}','{“__proto__”:1}','{“x”:“unterminated}','{“x”:“ambiguous “quote””}','{“x”:1,}','prefix '+smart])assert.throws(()=>normalizeDraftPaste(bad));
});
