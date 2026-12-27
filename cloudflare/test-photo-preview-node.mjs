// Node-side regression for the complete attachment UI flow, using DOM mocks and sharp
// for real raster decoding/encoding. Requires sharp as a development-only dependency.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const ids=new Map(),messages=[],uploads=[];
function element(tag='div'){
 return {tag,children:[],hidden:false,disabled:false,value:'',classList:{toggle(){}},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},setAttribute(){},addEventListener(){},click(){this.onclick?.()}}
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
globalThis.fetch=async(path,options={})=>{
 if(path.startsWith('blob:'))return fetchReal(path,options);
 if(path.includes('/status'))return Response.json({ready:true,staging:true,configured:true,authorized:true});
 if(options.method==='POST'){uploads.push({path,body:Buffer.from(await options.body.arrayBuffer())});return Response.json({ok:true})}
 return Response.json({attachments:[]})
};
const {createAttachmentUI}=await import('./attachment-ui.js');
const api={me:{role:'admin'},staging:{active:true}};
const ui=createAttachmentUI(()=>api,(message,error)=>messages.push({message,error}),()=>true);
await ui.refreshStatus();ui.prepareEditor(null);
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
const file=ui.capture()[0],preview=el('draftPhotos').children[0].children[0].src;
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
