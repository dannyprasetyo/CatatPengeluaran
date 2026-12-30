// Node-side regression for the complete attachment UI flow, using DOM mocks and sharp
// for real raster decoding/encoding. Requires sharp as a development-only dependency.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const ids=new Map(),messages=[],uploads=[];
function element(tag='div'){
 return {tag,children:[],hidden:false,disabled:false,value:'',style:{},open:false,events:{},classList:{toggle(){}},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},addEventListener(k,fn){this.events[k]=fn},showModal(){this.open=true},close(){this.open=false;this.events.close?.()},click(){this.onclick?.()}}
}
const el=id=>{if(!ids.has(id))ids.set(id,element());return ids.get(id)};
const imgBytes=src=>Buffer.from(src.split(',')[1],'base64');
class Reader{
 async readAsArrayBuffer(blob){try{this.result=await blob.arrayBuffer();this.onload()}catch(e){this.error=e;this.onerror()}}
 async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload()}catch{this.onerror()}}
}
class Picture{
 set src(v){this._src=v;void (async()=>{try{const buf=v.startsWith('data:')?imgBytes(v):Buffer.from(await (await fetch(v)).arrayBuffer());const data=await sharp(buf).metadata();this.buf=buf;this.naturalWidth=data.width;this.naturalHeight=data.height;this.onload?.()}catch{this.onerror?.()}})()}
 get src(){return this._src}
 decode(){throw Error('Android decode() failure fixture')}
}
Object.assign(globalThis,{FileReader:Reader,Image:Picture,document:{getElementById:el,createElement(tag){
 if(tag!=='canvas')return element(tag);
 const c={width:0,height:0,getContext(){return {fillRect(){},drawImage(img){c.src=img.buf}}},async toBlob(cb,type,q){try{const data=await sharp(c.src).resize(c.width,c.height).flatten({background:'white'}).jpeg({quality:Math.round(q*100)}).toBuffer();cb(new Blob([data],{type}))}catch{cb(null)}}};return c
}}});
const fetchReal=globalThis.fetch;
let readyPhotos=[],downloads=0,downloadFailure=false,statusReady=true,statusGate=null;
globalThis.fetch=async(path,options={})=>{
 if(path.startsWith('blob:'))return fetchReal(path,options);
 if(path.includes('/status')){if(statusGate)await statusGate;return Response.json({ready:statusReady,staging:true,configured:true,authorized:statusReady})}
 if(options.method==='POST'){uploads.push({path,body:Buffer.from(await options.body.arrayBuffer())});return Response.json({ok:true})}
 if(path.includes('/file?')){downloads++;if(downloadFailure)return Response.json({error:'Gagal membaca foto fixture.'},{status:502});return new Response(uploads[0].body,{headers:{'content-type':'image/jpeg'}})}
 return Response.json({attachments:readyPhotos})
};
const {createAttachmentUI}=await import('./attachment-ui.js');
const api={me:{role:'admin'},staging:{active:true}};
const ui=createAttachmentUI(()=>api,(message,error)=>messages.push({message,error}),()=>true);
await ui.refreshStatus();ui.prepareEditor(null);
assert.equal(el('editorAttachments').hidden,true);assert.equal(el('editorPhotoTrigger').hidden,false);
globalThis.window={innerWidth:393,innerHeight:852};
el('editorPhotoTrigger').getBoundingClientRect=()=>({left:330,right:370,top:290,bottom:332});
el('editorPhotoMenu').scrollHeight=164;
el('editorPhotoTrigger').onclick();
assert.equal(el('editorPhotoMenu').open,true);
assert.equal(el('editorPhotoTrigger')['aria-expanded'],'true');
assert.equal(el('editorPhotoMenu').style.left,'146px');
assert.equal(el('editorPhotoMenu').style.top,'338px');
let picker='';
for(const [button,input] of [['takePhoto','cameraPhoto'],['choosePhoto','galleryPhoto'],['chooseLocalPhoto','localPhoto']]){
 el(input).click=()=>picker=input;
 if(!el('editorPhotoMenu').open)el('editorPhotoTrigger').onclick();
 el(button).onclick();assert.equal(picker,input);assert.equal(el('editorPhotoMenu').open,false);
}
el('editorPhotoTrigger').onclick();el('editorPhotoMenu').events.cancel({preventDefault(){}});
assert.equal(el('editorPhotoMenu').open,false);
ui.setBusy(true);assert.equal(el('editorPhotoTrigger').disabled,true);ui.setBusy(false);
assert.equal(el('editorPhotoTrigger').disabled,false);
console.log('PASS: photo menu aligned to trigger, all 3 file pickers, no empty preview, cancel and busy guard.');
// Status can be slow or disconnected when the editor opens. The trigger must never vanish.
ui.reset();statusReady=false;
let resolveStatus;
statusGate=new Promise(resolve=>resolveStatus=resolve);
const checking=ui.refreshStatus();
ui.prepareEditor(null);assert.equal(el('editorPhotoTrigger').hidden,false);
assert.equal(el('editorPhotoTrigger').disabled,false);
el('editorPhotoTrigger').onclick();assert.equal(el('editorPhotoMenu').open,true);
assert.equal(el('choosePhoto').disabled,true);assert.match(el('editorPhotoMenuStatus').textContent,/Memeriksa/);
resolveStatus();await checking;statusGate=null;
assert.equal(el('editorPhotoMenu').open,true);assert.equal(el('editorPhotoTrigger').hidden,false);
assert.match(el('editorPhotoMenuStatus').textContent,/Folder Drive belum terhubung/);
assert.equal(el('retryPhotoStatus').hidden,false);
statusReady=true;await ui.refreshStatus();
assert.equal(el('editorPhotoMenu').open,true);assert.equal(el('choosePhoto').disabled,false);
assert.equal(el('editorPhotoMenuStatus').hidden,true);ui.closeMenu();
api.staging.active=false;ui.prepareEditor(null);assert.equal(el('editorPhotoTrigger').hidden,false);
el('editorPhotoTrigger').onclick();assert.equal(el('choosePhoto').disabled,true);
assert.match(el('editorPhotoMenuStatus').textContent,/Penyimpanan cepat belum aktif/);ui.closeMenu();
api.staging.active=true;ui.prepareEditor(null);
console.log('PASS: attachment trigger always visible; pending, disconnected, restored and inactive staging status shown without closing menu.');


const src=sharp({create:{width:2400,height:1200,channels:4,background:'#01ceaf80'}});
const sample=await src.clone().png().toBuffer(),jpg=await src.clone().jpeg().toBuffer(),webp=await src.clone().webp().toBuffer();
async function select(buffer,type,id='galleryPhoto',unreadable=false){
 const input=el(id);let cleared=false;
 // Simulate Android picker losing access if value is cleared before bytes get copied.
 let value='provider-file';
 Object.defineProperty(input,'value',{configurable:true,get(){return value},set(v){value=v;cleared=v===''}});
 input.files=[{type,size:buffer.byteLength,async arrayBuffer(){await new Promise(r=>setTimeout(r,15));if(unreadable)throw new DOMException('fixture unreadable provider','NotReadableError');if(cleared)throw Error('provider token released');return new Uint8Array(buffer).buffer}}];
 const processing=input.onchange();
 assert.equal(ui.canSubmit(),false);assert.equal(input.value,'provider-file');
 await processing;assert.equal(input.value,'');
}
await select(sample,'image/png');
assert.equal(ui.canSubmit(),true);
const file=ui.capture()[0],preview=el('draftPhotos').children[0].children[0].children[0].src;
assert.match(preview,/^data:image\/jpeg;base64,/);
assert.equal(file.blob.type,'image/jpeg');assert.ok(file.blob.size<=2*1024*1024);
assert.deepEqual(Buffer.from(await file.blob.arrayBuffer()),imgBytes(preview));
const meta=await sharp(imgBytes(preview)).metadata();assert.equal(meta.width,1600);assert.equal(meta.height,800);
ui.enqueue('tx-fixture',ui.capture(),api);
while(ui.pending())await new Promise(r=>setTimeout(r,10));
assert.equal(uploads.length,1);assert.deepEqual(uploads[0].body,imgBytes(preview));
for(const [buf,type] of [[jpg,''],[webp,'application/octet-stream']]){
 await select(buf,type);assert.equal(ui.canSubmit(),true);el('draftPhotos').children[0].children.at(-1).onclick();
}
await select(Buffer.from('not a picture'),'image/jpeg');
assert.equal(ui.canSubmit(),false);assert.equal(ui.capture().length,0);assert.match(el('editorPhotoStatus').textContent,/Foto|foto/);
el('draftPhotos').children[0].children.at(-1).onclick();assert.equal(ui.canSubmit(),true);assert.equal(uploads.length,1);
await select(sample,'image/png');assert.equal(ui.canSubmit(),true);
// Simulate a real Android provider refusing any attempt to read the selected file.
el('draftPhotos').children[0].children.at(-1).onclick();
await select(sample,'image/png','galleryPhoto',true);
assert.equal(ui.canSubmit(),false);
assert.match(el('editorPhotoStatus').textContent,/NotReadableError.*File Saya/);
assert.equal(uploads.length,1);
assert.equal(el('chooseLocalPhoto').disabled,false);
let opened=false;el('localPhoto').click=()=>opened=true;el('chooseLocalPhoto').onclick();assert.equal(opened,true);
// A readable local file replaces ONLY the failed draft, without any upload until commit.
await select(sample,'image/png','localPhoto');
assert.equal(ui.canSubmit(),true);assert.equal(ui.capture().length,1);
assert.equal(el('draftPhotos').children.length,1);
assert.equal(uploads.length,1);
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
assert.match(html,/<input type="file" id="localPhoto" multiple hidden>/);
assert.match(html,/<button type="button" id="choosePhoto"[^>]*><svg/);
console.log('PASS: Android provider unreadable error, alternate unfiltered local picker, replacement of failed draft, icon markup; PNG/JPG/WebP preview JPEG matches upload, no invalid upload.');

// Opening a saved image is now a button-driven nested dialog, not navigation.
const wait=async(fn)=>{for(let n=0;n<100;n++){if(fn())return;await new Promise(r=>setTimeout(r,10))}throw Error('timeout')};
const event={passed:false,stopped:false,preventDefault(){this.passed=true},stopPropagation(){this.stopped=true}};
ui.prepareEditor(null);
const tx={id:'tx-remote'};
readyPhotos=[{id:'photo-existing',state:'ready'}];
el('transactionDetail').showModal();
await ui.showDetail(tx);
const row=el('detailAttachmentList').children[0],button=row.children[0],thumb=button.children[0].children[0];
assert.equal(button.tag,'button');assert.equal(button.type,'button');assert.equal(button.href,undefined);
await wait(()=>!thumb.hidden);
assert.deepEqual(imgBytes(thumb.src),uploads[0].body);assert.equal(downloads,1);
button.onclick(event);await wait(()=>el('photoViewer').open&&!el('photoViewerImage').hidden);
assert.equal(event.passed,true);assert.equal(event.stopped,true);
assert.equal(el('transactionDetail').open,true);assert.equal(el('editor').open,false);
assert.equal(downloads,1);assert.deepEqual(imgBytes(el('photoViewerImage').src),uploads[0].body);
el('photoZoomIn').onclick();assert.equal(el('photoViewerStage').style.width,'150%');
el('photoZoomFit').onclick();assert.equal(el('photoViewerStage').style.width,'100%');
el('closePhotoViewer').onclick(event);assert.equal(el('photoViewer').open,false);assert.equal(el('transactionDetail').open,true);
el('transactionDetail').close();el('editor').showModal();ui.prepareEditor(tx);
await wait(()=>el('editorAttachmentList').children[0]?.tag==='div');
const editButton=el('editorAttachmentList').children[0].children[0];
await wait(()=>!editButton.children[0].children[0].hidden);
assert.equal(el('editorSavedPhotos').hidden,false);assert.equal(downloads,1);
editButton.onclick(event);await wait(()=>el('photoViewer').open&&!el('photoViewerImage').hidden);
el('closePhotoViewer').onclick(event);assert.equal(el('editor').open,true);
assert.equal(uploads.length,1);
// Failed download: preserve current form and allow retry without navigating.
const txFailed={id:'tx-failed'};downloadFailure=true;ui.prepareEditor(txFailed);
await wait(()=>el('editorAttachmentList').children[0]?.tag==='div');
const badButton=el('editorAttachmentList').children[0].children[0];
await wait(()=>badButton.children[0].children[1].textContent==='Gagal');
badButton.onclick(event);await wait(()=>!el('retryPhotoViewer').hidden);
assert.equal(el('editor').open,true);assert.match(el('photoViewerStatus').textContent,/Gagal/);
downloadFailure=false;el('retryPhotoViewer').onclick(event);await wait(()=>!el('photoViewerImage').hidden);
ui.reset();assert.equal(el('photoViewer').open,false);assert.equal(el('photoViewerImage').src,undefined);
assert.equal(el('editorAttachmentList').children.length,0);assert.equal(el('detailAttachmentList').children.length,0);
assert.match(html,/<dialog id="photoViewer"/);assert.match(html,/<div id="editorAttachmentList"/);
console.log('PASS: inline full-screen viewer, buttons do not submit, zoom/reset, close preserves originating view, stored image shown in edit, same session image reused, retry and logout cleanup.');

// Provider byte reads both fail, but a permitted stream still supplies the bytes.
const {compressPhoto}=await import('./attachment-ui.js');
const streamOnly={type:'image/png',size:sample.byteLength,arrayBuffer:async()=>{throw new DOMException('read failed','NotReadableError')},stream:()=>new Blob([sample]).stream()};
const recovered=await compressPhoto(streamOnly);assert.equal(recovered.type,'image/jpeg');
console.log('PASS: Android stream-only file provider fallback.');
