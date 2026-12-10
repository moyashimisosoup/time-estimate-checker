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

test('retrospective is not evidence of original estimate or active time',()=>{const r=c.retrospective('r','after',1000,61000,'Asia/Tokyo',-540,62000);assert.equal(r.wall,60000);assert.equal(r.active,null);assert.equal(r.paused,null);assert.equal(c.stats([r]).n,0);assert.equal(c.stats([r]).totalWall,60000);assert.throws(()=>c.retrospective('r','',1000,70000,'Asia/Tokyo',-540,62000));});
test('correction preserves original estimate and original event evidence',()=>{const r=c.transition(start(),'complete',121000);const n=c.revise(r,{title:'renamed',endAt:61000,analysisExcluded:false},130000);assert.equal(n.initialEstimateMs,60000);assert.equal(n.wall,60000);assert.equal(n.corrections[0].before.endAt,121000);assert.equal(n.corrections[0].before.events.at(-1).at,121000);assert.equal(r.wall,120000);assert.equal(c.stats([n]).ratio,1);const x=c.revise(n,{title:n.title,endAt:n.endAt,analysisExcluded:true},140000);assert.equal(c.stats([x]).n,0);assert.equal(c.stats([x]).total,1);});
test('correction cannot predate last pause or resume',()=>{let r=c.transition(start(),'pause',5000);r=c.transition(r,'resume',10000);r=c.transition(r,'complete',20000);assert.throws(()=>c.revise(r,{title:'',endAt:9000,analysisExcluded:false},30000));});
test('expanded stats use eligible records, weighted ratio and interpolation',()=>{const a=c.transition(start(60000),'complete',61000),b=c.transition(start(120000),'complete',241000);const s=c.stats([a,b]);assert.equal(s.n,2);assert.equal(s.ratio,1.5);assert.equal(s.weighted,300000/180000);assert.equal(s.bias,60000);assert.ok(Math.abs(s.p80-1.8)<1e-9);assert.equal(c.groupStats([a,b],'task')[0].n,2);});
test('history tools remain outside the three-control setup',()=>{const setup=html.slice(html.indexOf('<section id="setup"'),html.indexOf('<section id="running"'));assert.ok(!setup.includes('retroToggle'));assert.ok(!setup.includes('id="period"'));assert.match(html,/prefers-reduced-motion/);});

test('chart data contains only eligible prospective records and uses recorded local date',()=>{const a=c.transition(c.start('x','a',60000,Date.UTC(2026,11,9,16),'Asia/Tokyo',-540),'complete',Date.UTC(2026,11,9,16)+120000);const b=c.retrospective('y','b',1000,2000,'Asia/Tokyo',-540,3000);const d=c.chartData([a,b]);assert.equal(d.total,1);assert.equal(d.scatter[0].x,1);assert.equal(d.scatter[0].y,2);assert.equal(d.trend[0].date,'2026-12-10');assert.equal(d.trend[0].ratio,2);assert.equal(c.chartData([{...a,analysisExcluded:true}]).total,0);});
test('v0.4 retains resting setup and non-overlapping popover, analysis is separate',()=>{assert.match(html,/\.bubble\{position:relative;top:auto/);assert.match(html,/body\.history-open #setup/);assert.match(html,/id="scatterChart"/);assert.match(html,/id="trendChart"/);});

test('v0.4.1 period disclosure keeps four choices and removes native select',()=>{assert.match(html,/id="periodOptions"[^>]*hidden/);assert.equal((html.match(/data-period="(?:all|7|30|90)"/g)||[]).length,4);assert.doesNotMatch(html,/<select id="period"/);assert.match(html,/Number\(selectedPeriod\)/);assert.match(html,/closePeriod\(true\)/);});
test('v0.4.1 uses neutral preset controls with visible focus and retains reduced motion',()=>{assert.match(html,/\.bubble \.presets button\{background:var\(--card\)/);assert.match(html,/\.bubble \.presets button:focus-visible/);assert.match(html,/prefers-reduced-motion/);});

test('v0.4.2 uses the requested palette and retains neutral preset controls',()=>{for(const hex of ['#131B2B','#2F4A63','#5B91A3','#CFEAE0'])assert.ok(html.includes(hex));assert.match(html,/\.bubble \.presets button,\.bubble \.presets button:hover\{background:var\(--card\)/);assert.match(html,/p\.y>p\.x\?svgNode\("rect"/);});
