import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const c=runInNewContext(core+';makeCore()');
const start=(e=60000)=>c.start('synthetic','example',e,1000,'Asia/Tokyo',-540);
test('elapsed, pause, resume, finish and estimate stays fixed',()=>{let r=start();r=c.transition(r,'pause',21000);r=c.transition(r,'resume',41000);r=c.transition(r,'complete',81000);assert.equal(r.wall,80000);assert.equal(r.paused,20000);assert.equal(r.active,60000);assert.equal(r.initialEstimateMs,60000);assert.equal(r.plannedEndAt,61000);assert.equal(c.stats([r]).ratio,4/3);});
test('finish while paused',()=>{let r=c.transition(start(),'pause',2000);r=c.transition(r,'complete',12000);assert.equal(r.active,1000);assert.equal(r.paused,10000);});
test('no estimate excluded',()=>{const r=c.transition(start(null),'complete',10000);assert.equal(c.stats([r]).n,0);});
test('invalid transition and clock regression',()=>{assert.throws(()=>c.transition(start(),'resume',2000));assert.throws(()=>c.transition(start(),'pause',0));});
test('serialization and timestamp restore',()=>{const r=JSON.parse(JSON.stringify(c.transition(start(),'pause',2000)));assert.equal(c.elapsed(r,12000).active,1000);assert.equal(c.elapsed(r,12000).wall,11000);});
test('stats and CSV injection',()=>{const r=c.transition(c.start('id','=1+1',60000,1000,'Asia/Tokyo',-540),'complete',31000);assert.equal(c.stats([r]).onTime,1);assert.equal(c.stats([r]).mae,30000);assert.ok(c.csv([r]).includes("\"'=1+1\""));});
test('browser script syntax',()=>{const scripts=[...html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)];for(const s of scripts){assert.doesNotThrow(()=>new (Function)(s[1]));}});

test('minimal setup uses one start and collapsed estimate bubble',()=>{const setup=html.slice(html.indexOf('<section id="setup"'),html.indexOf('<section id="running"'));assert.match(setup, /id="estimateBubble" hidden/);assert.match(setup, /id="customEditor" hidden/);assert.match(setup, /id="deadlineEditor" hidden/);assert.equal((setup.match(/type="submit"/g)||[]).length,1);assert.ok(!setup.includes('id="noEstimate"'));});
test('keeps existing storage key and optional estimate',()=>{assert.ok(html.includes('key="time-estimate-checker.v1"'));assert.ok(html.includes('selection===null?null'));});
