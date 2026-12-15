import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseAiWorkset,createSet,empty,AI_WORKSET_PROMPT} from '../worksets/model.mjs';
const item=(id='a1',title='準備',estimate_minutes=5)=>({id,title,estimate_minutes});
const input=(items=[item()])=>({kind:'tec.work-set',schema_version:1,title:'架空セット',items});
const parse=v=>parseAiWorkset(JSON.stringify(v));
test('Q2 valid mixed estimates are an unsaved proposal; Q1 allocates fresh IDs',()=>{
 const p=parse(input([item('a1','準備',5),item('a2','確認',null)]));
 assert.deepEqual([p.title,p.knownMinutes,p.unknown,p.errors],['架空セット',5,1,[]]);
 const initial=empty();const next=createSet(initial,{setId:'new-set',title:p.title,rows:p.rows,itemIds:['new-a','new-b'],now:1});
 assert.equal(initial.sets.length,0);assert.deepEqual(next.sets[0].items.map(i=>i.id),['new-a','new-b']);assert.equal(next.links.length,0);
});
test('Q2 malformed, wrong kind, version, unknown fields and bounds refuse',()=>{
 for(const x of ['```json\n{}\n```','x'.repeat(300001),'あ'.repeat(100001)])assert.throws(()=>parseAiWorkset(x));
 for(const v of [{...input(),kind:'tec.worksets.local-backup'},{...input(),schema_version:2},{...input(),command:'start'},input([]),input(Array.from({length:201},(_,i)=>item('a'+i))),{...input(),title:' '}])assert.throws(()=>parse(v));
});
test('Q2 invalid row fields, duplicate identifiers and invalid estimates block confirm',()=>{
 for(const row of [{...item(),url:'https://example.test'},{...item(),id:'bad id'},item('a','',5),item('a','確認',0),item('a','確認',10081),item('a','確認',1.5),item('a','確認','5'),{id:'a',title:'確認'}])assert.equal(parse(input([row])).errors.length,1);
 const p=parse(input([item('a'),item('a')]));assert.equal(p.errors[0].line,2);
});
test('Q2 titles are literal text and estimates are nullable, not inferred',()=>{
 const p=parse(input([item('a','<img src=x onerror=alert(1)>',null),item('b','同名',10080),item('c','同名',1)]));
 assert.equal(p.rows[0].title,'<img src=x onerror=alert(1)>');assert.equal(p.knownMinutes,10081);assert.equal(p.unknown,1);
 assert.match(AI_WORKSET_PROMPT,/個人情報/);assert.match(AI_WORKSET_PROMPT,/null/);
});
