// Integration test using real Chromium canvas, file input, FileReader and image decoding.
// Run with Playwright + Chromium installed: node cloudflare/test-photo-preview.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const js=await readFile(new URL('./attachment-ui.js',import.meta.url));
const html=await readFile(new URL('./index.html',import.meta.url),'utf8');
const csp=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
const markup=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,'');
let uploads=[];
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/attachment-ui.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return}
 if(['/dropdowns.js','/calendar.js','/model.js'].includes(path)){res.setHeader('Content-Type','text/javascript');res.end(await readFile(new URL('../dist'+path,import.meta.url)));return}
 if(path==='/styles.css'){res.setHeader('Content-Type','text/css');res.end(await readFile(new URL('../styles.css',import.meta.url)));return}
 if(path==='/api/attachments/status'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ready:true,staging:true,configured:true,authorized:true}));return}
 if(path==='/api/attachments'&&req.method==='POST'){
  const chunks=[];for await(const c of req)chunks.push(c);
  uploads.push({type:req.headers['content-type'],body:Buffer.concat(chunks),url:req.url});
  res.setHeader('Content-Type','application/json');res.end('{"ok":true}');return
 }
 if(path==='/api/attachments'){res.setHeader('Content-Type','application/json');res.end('{"attachments":[]}');return}
 res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',csp);res.end(markup.replace('</head>','<link rel="stylesheet" href="/styles.css"></head>'))
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(async()=>{
  const {createAttachmentUI}=await import('/attachment-ui.js');
  const {createDropdowns}=await import('/dropdowns.js');
  const {createCalendars}=await import('/calendar.js');
  document.documentElement.dataset.theme='dark';
  const cat=document.querySelector('#category');
  cat.append(new Option('🧺 Kebutuhan Rumah Tangga','Kebutuhan Rumah Tangga'));cat.value='Kebutuhan Rumah Tangga';
  document.querySelector('#date').value='2026-12-30';
  createDropdowns();createCalendars();
  const api={me:{role:'admin'},staging:{active:true}};window.messages=[];
  window.attachments=createAttachmentUI(()=>api,(message,error)=>messages.push({message,error}),()=>true);
  window.fixtureApi=api;
  await attachments.refreshStatus();attachments.prepareEditor(null);
  document.querySelector('#editor').showModal();
  // Browser-generated transparent PNG, 2400px wide (requires resize).
  const c=document.createElement('canvas');c.width=2400;c.height=1200;
  const ctx=c.getContext('2d');ctx.fillStyle='#04ab8d';ctx.fillRect(0,0,1800,1200);
  window.fixtures={};
  for(const type of ['image/png','image/jpeg','image/webp'])fixtures[type]=c.toDataURL(type).split(',')[1]
 });
 // Real mobile layout: both field pairs align, stars are inline, no empty photo panel.
 for(const width of [320,393,480]){
  await page.setViewportSize({width,height:852});
  const rects=await page.evaluate(()=>{
   const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height}};
   const stars=[...document.querySelectorAll('#transactionForm .required-mark')].map(star=>({label:star.parentElement.getBoundingClientRect().height,mark:star.getBoundingClientRect().height}));
   return {cat:rect('categoryChoiceTrigger'),date:rect('dateCalendarTrigger'),sub:rect('subcategoryChoiceTrigger'),account:rect('account'),desc:rect('detail'),calc:rect('amountKeypadTrigger'),camera:rect('editorPhotoTrigger'),stars,hidden:document.querySelector('#editorAttachments').hidden,overflow:document.querySelector('#transactionForm').scrollWidth>document.querySelector('#transactionForm').clientWidth}
  });
  assert.equal(rects.cat.y,rects.date.y);assert.equal(rects.cat.height,rects.date.height);
  assert.equal(rects.sub.y,rects.account.y);assert.ok(rects.sub.bottom<=rects.desc.y);
  assert.ok(rects.calc.right<=rects.camera.x);assert.equal(rects.hidden,true);assert.equal(rects.overflow,false);
  assert.equal(rects.stars.length,4);assert.ok(rects.stars.every(x=>x.label<2*x.mark));
  await page.locator('#editorPhotoTrigger').click();
  assert.equal(await page.locator('#editorPhotoMenu').isVisible(),true);
  const menu=await page.locator('#editorPhotoMenu').boundingBox();assert.ok(menu.x>=0&&menu.x+menu.width<=width+1);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#editorPhotoMenu').isVisible(),false);assert.equal(await page.locator('#editor').isVisible(),true);
 }
 await page.setViewportSize({width:393,height:852});
 for(const [option,id] of [['takePhoto','cameraPhoto'],['choosePhoto','galleryPhoto'],['chooseLocalPhoto','localPhoto']]){
  await page.locator('#editorPhotoTrigger').click();
  const picker=page.waitForEvent('filechooser');
  await page.locator('#'+option).click();
  const chooser=await picker;assert.equal(await chooser.element().getAttribute('id'),id);assert.equal(await page.locator('#editorPhotoMenu').isVisible(),false);
 }
 if(process.env.EDITOR_TEST_SCREENSHOT)await page.screenshot({path:process.env.EDITOR_TEST_SCREENSHOT});
 console.log('PASS: 320/393/480px aligned fields, inline required marks, single anchored attachment menu, three real file choosers and Escape.');
 const files=await page.evaluate(()=>fixtures);
 const upload=async(name,mimeType,base64)=>page.locator('#galleryPhoto').setInputFiles({name,mimeType,buffer:Buffer.from(base64,'base64')});
 await upload('photo.png','image/png',files['image/png']);
 await page.waitForFunction(()=>document.querySelector('#draftPhotos img')?.naturalWidth===1600);
 const check=await page.evaluate(()=>({canSubmit:attachments.canSubmit(),n:attachments.capture().length,type:attachments.capture()[0].blob.type,size:attachments.capture()[0].blob.size,src:document.querySelector('#draftPhotos img').src,input:document.querySelector('#galleryPhoto').value}));
 assert.equal(check.canSubmit,true);assert.equal(check.n,1);assert.equal(check.type,'image/jpeg');assert.ok(check.size>0&&check.size<=2*1024*1024);assert.match(check.src,/^data:image\/jpeg;base64,/);assert.equal(check.input,'');
 await page.evaluate(()=>attachments.enqueue('tx-1',attachments.capture(),fixtureApi));
 await page.waitForFunction(()=>messages.some(m=>m.message==='Lampiran foto tersimpan.'));
 assert.equal(uploads.length,1);assert.equal(uploads[0].type,'image/jpeg');assert.deepEqual(uploads[0].body,Buffer.from(check.src.split(',')[1],'base64'));
 for(const [name,type,declared] of [['picture.jpg','image/jpeg',''],['picture.webp','image/webp','application/octet-stream']]){
  await upload(name,declared,files[type]);await page.waitForFunction(()=>document.querySelector('#draftPhotos img')?.naturalWidth>0);
  assert.equal(await page.evaluate(()=>attachments.canSubmit()),true);
  await page.locator('.draft-photo-remove').click();
 }
 await upload('broken.jpg','image/jpeg',Buffer.from('not a picture').toString('base64'));
 await page.waitForFunction(()=>document.querySelector('#editorPhotoStatus').classList.contains('photo-error'));
 assert.equal(await page.evaluate(()=>attachments.canSubmit()),false);assert.equal(await page.evaluate(()=>attachments.capture().length),0);assert.equal(uploads.length,1);
 await page.locator('.draft-photo-remove').click();assert.equal(await page.evaluate(()=>attachments.canSubmit()),true);
 // A failed preview is removable and the same input can select another photo.
 await upload('photo.png','image/png',files['image/png']);await page.waitForFunction(()=>document.querySelector('#draftPhotos img')?.naturalWidth===1600);
 assert.equal(await page.evaluate(()=>attachments.canSubmit()),true);
 console.log('PASS: actual mobile-size Chromium file input: PNG/JPEG/WebP, untyped files, verified JPEG preview, resize, identical upload bytes, bad file blocked before save, removal/reselection.');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
