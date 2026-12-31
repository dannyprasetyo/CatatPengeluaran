import '../build.mjs';
import {readFile,writeFile} from 'node:fs/promises';
const path=new URL('../../dist/index.html',import.meta.url);
let html=await readFile(path,'utf8');
const anchor='<button id="disconnect" class="danger-outline">';
if(!html.includes(anchor))throw Error('Settings layout changed; preview build stopped.');
html=html.replace(anchor,'<a id="workspaceSwitcher" class="secondary" href="/workspace">Ganti / kelola workspace (Preview)</a><a class="secondary" href="/workspace/privacy">Kebijakan privasi</a>'+anchor);
html=html.replace('<title>CatKeu — Pengeluaran</title>','<title>CatKeu — Multi-Workspace Preview</title>');
await writeFile(path,html);
const dist=new URL('../../dist/',import.meta.url);
async function transform(file,from,to){
 const p=new URL(file,dist),src=await readFile(p,'utf8');
 if(!src.includes(from))throw Error('Preview guard: '+file+' changed.');
 await writeFile(p,src.replace(from,to));
}
const header="(document.querySelector('meta[name=catkeu-workspace]')?.content||'')";
await transform('browser-sheets.js',"headers:{...(body!==undefined?", "headers:{'x-catkeu-workspace':"+header+",...(body!==undefined?");
await transform('attachment-ui.js',"credentials:'same-origin',...options}", "credentials:'same-origin',...options,headers:{...options.headers,'x-catkeu-workspace':"+header+"}}");
await transform('attachment-ui.js',"credentials:'same-origin'});", "credentials:'same-origin',headers:{'x-catkeu-workspace':"+header+"}});");
await transform('app.js',"if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});", "document.getElementById('workspaceSwitcher')?.addEventListener('click',e=>{if(working||saveJob||needsSync||attachments.pending()||receiptScanner.pending()||importUI.pending()){e.preventDefault();toast('Tunggu penyimpanan atau upload selesai sebelum mengganti workspace.',true)}});");
const sw=new URL('../../dist/sw.js',import.meta.url);await writeFile(sw,(await readFile(sw,'utf8')).replace('catat-private-v52','catat-private-workspace-preview-v2'));
console.log('Preview assets ready. Use only wrangler.workspace-preview.jsonc.');
await writeFile(new URL('workspace-picker.js',dist),await readFile(new URL('./workspace-picker.js',import.meta.url)));
