// Writes the reviewed modules into index.html: node worksets/bundle.mjs
// tests/worksets-bundle.test.mjs fails when the embedded copy is out of date.
import {readFileSync,writeFileSync} from 'node:fs';
const file=n=>new URL(n,import.meta.url),read=n=>readFileSync(file(n),'utf8'),model=read('model.mjs'),view=read('view.mjs'),html=read('../index.html');
const names=[...model.matchAll(/^export (?:const|function) (\w+)/gm)].map(m=>m[1]);
const bundle='// Generated from worksets/model.mjs and view.mjs; verify in CI.\nconst W=(()=>{\n'+model.replace(/^export /gm,'')+'\nreturn {'+names.join(',')+'};\n})();\n'+view.replace(/^import .*;\n/,'').replace(/^export /gm,'');
const pattern=/(<script id="worksets-bundle">\n)[\s\S]*?(\n<\/script>)/;if(!pattern.test(html))throw Error('bundle slot missing');
writeFileSync(file('../index.html'),html.replace(pattern,(_,a,b)=>a+bundle+b));
