// Response times with a long synthetic history: node tests/tools/measure.mjs [records]
import {launch,fixture} from './browser.mjs';
const n=Number(process.argv[2]??5000),b=await launch();
try{
 const p=await b.page({scale:1,seed:fixture(Date.now(),n)});
 // Seeding writes several MB at once; let that settle, then load like an ordinary visit.
 await p.sleep(6000);const t0=Date.now();await p.reload();console.log('読み込み: '+(Date.now()-t0)+'ms');
 const time=(label,code)=>p.eval(`(async()=>{const t=performance.now();${code};const a=performance.now()-t;await window.writerIdle();const b=performance.now()-t;await new Promise(r=>requestAnimationFrame(()=>setTimeout(r)));return ${JSON.stringify(label)}+': 同期 '+a.toFixed()+'ms / 保存まで '+b.toFixed()+'ms / 描画まで '+(performance.now()-t).toFixed()+'ms';})()`).then(x=>console.log(x));
 const id=x=>`document.getElementById('${x}').click()`;
 await time('開始',`document.getElementById('form').requestSubmit()`);await time('中断',id('pause'));await time('再開',id('pause'));await time('完了',id('finish'));await time('次の作業',id('again'));
 await time('分析を開く',id('historyToggle'));await time('全範囲へ',`document.querySelector('[data-scatter=all]')?.click()`);await time('閉じる',id('historyToggle'));await time('開始（2回目）',`document.getElementById('form').requestSubmit()`);
 if(p.errors.length)console.log(p.errors);
}finally{await b.close();}
