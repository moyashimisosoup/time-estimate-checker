import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editProposal} from '../worksets/model.mjs';
test('editable proposal preserves optional estimate and accepts full-width minutes',()=>{
 const p=editProposal(' 次回 ',[{title:'確認',minutes:'１２分'},{title:'準備',minutes:''}]);
 assert.equal(p.title,'次回');assert.equal(p.knownMinutes,12);assert.equal(p.unknown,1);assert.deepEqual(p.errors,[]);
});
test('invalid edits never become empty estimates',()=>{
 for(const minutes of ['0','-2','1.5','10081','明日',null,5])assert.equal(editProposal('予定',[{title:'確認',minutes}]).errors.length,1);
 assert.throws(()=>editProposal(' ',[{title:'確認',minutes:''}]));
 assert.equal(editProposal('予定',[{title:' ',minutes:'5'}]).errors.length,1);
});
