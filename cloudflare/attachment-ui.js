// Background attachment jobs never delay D1 transaction acknowledgement.
const $=id=>document.getElementById(id);
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const endpoint=(tx,id='',file=false)=>'/api/attachments'+(file?'/file':'')+'?transaction='+encodeURIComponent(tx)+(id?'&id='+encodeURIComponent(id):'');
async function jsonRequest(path,options={}){
 const r=await fetch(path,{cache:'no-store',credentials:'same-origin',...options});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(data.error||'Lampiran belum dapat diproses.'),{status:r.status});return data
}
// Materialise Android content-provider files before the picker input is reset.
const MAX_INPUT=25*1024*1024,MAX_OUTPUT=2*1024*1024;
const readFile=(blob,method)=>new Promise((resolve,reject)=>{
 const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reader.onabort=()=>reject(reader.error||new Error('File tidak dapat dibaca.'));reader[method](blob)
});
function rasterType(bytes,declared){
 const b=new Uint8Array(bytes),ascii=(offset,len)=>String.fromCharCode(...b.subarray(offset,offset+len));
 if(b[0]===255&&b[1]===216)return 'image/jpeg';
 if(b[0]===137&&ascii(1,3)==='PNG')return 'image/png';
 if(ascii(0,3)==='GIF')return 'image/gif';
 if(ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP')return 'image/webp';
 if(ascii(0,2)==='BM')return 'image/bmp';
 if(ascii(4,4)==='ftyp'){
  const brand=ascii(8,4);if(['avif','avis'].includes(brand))return 'image/avif';
  if(['heic','heix','hevc','hevx','mif1','msf1'].includes(brand))return 'image/heic'
 }
 if(/^image\/(jpeg|jpg|png|gif|webp|bmp|x-ms-bmp|avif|heic|heif|tiff)$/i.test(declared||''))return declared;
 throw new Error('Format foto tidak dikenali. Gunakan JPG, PNG, atau WebP.')
}
function loadImage(src){
 return new Promise((resolve,reject)=>{
  const image=new Image();let timer;
  const done=(ok)=>{clearTimeout(timer);image.onload=image.onerror=null;ok?resolve(image):reject(new Error('Foto tidak dapat dibuka.'))};
  image.onload=()=>done(!!image.naturalWidth&&!!image.naturalHeight);image.onerror=()=>done(false);
  timer=setTimeout(()=>done(false),15000);image.src=src;
 })
}
async function decodePhoto(blob){
 // A data URL avoids the Android temporary file/blob URL lifetime and decode() quirks.
 try{return await loadImage(await readFile(blob,'readAsDataURL'))}catch{}
 if(typeof createImageBitmap==='function')try{return await createImageBitmap(blob)}catch{}
 const url=URL.createObjectURL(blob);
 try{return await loadImage(url)}catch{
  throw new Error('Format foto tidak bisa dibuka di perangkat ini. Coba foto JPG, PNG, atau WebP; untuk HEIC/HEIF, konversi ke JPG dahulu.')
 }finally{URL.revokeObjectURL(url)}
}
export async function compressPhoto(file,maxDimension=1600){
 if(!file||!file.size||file.size>MAX_INPUT)throw new Error('Pilih foto yang tidak kosong dengan ukuran maksimal 25 MB.');
 let bytes,img,error;
 // Android document providers may support a different read/decode path. Try only
 // browser-granted access; materialise the resulting canvas before saving.
 try{bytes=await readFile(file,'readAsArrayBuffer')}catch(first){
  error=first;
  try{bytes=await file.arrayBuffer()}catch(second){
   error=second?.name==='NotReadableError'?second:error;
   if(typeof file.stream==='function')try{bytes=await new Response(file.stream()).arrayBuffer()}catch{}
  }
 }
 if(bytes?.byteLength){
  const src=new Blob([bytes],{type:rasterType(bytes,file.type)});img=await decodePhoto(src);
 }else if(file instanceof Blob){
  // A provider might allow native decoding, but refuse byte reads.
  if(typeof createImageBitmap==='function')try{img=await createImageBitmap(file)}catch{}
  if(!img)try{img=await loadImage(await readFile(file,'readAsDataURL'))}catch{}
  if(!img){let url;try{url=URL.createObjectURL(file);img=await loadImage(url)}catch{}finally{if(url)URL.revokeObjectURL(url)}}
 }
 if(!img){
  const reason=error?.name==='NotReadableError'?' (NotReadableError)':'';
  throw new Error('HP tidak mengizinkan pembacaan file foto'+reason+'. Unduh/simpan foto ke HP, lalu pilih dari File Saya.')
 }
 try{
  const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
  if(!w||!h)throw new Error('Ukuran foto tidak valid.');
  const ratio=Math.min(1,maxDimension/Math.max(w,h)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w*ratio));c.height=Math.max(1,Math.round(h*ratio));
  const ctx=c.getContext('2d',{alpha:false});if(!ctx)throw new Error('Kompresi foto tidak tersedia.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  for(const quality of [.8,.65,.5]){
   const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',quality));
   if(blob?.type==='image/jpeg'&&blob.size>0&&blob.size<=MAX_OUTPUT)return blob
  }
  throw new Error('Foto terlalu besar setelah dikompresi.');
 }finally{img.close?.()}
}
export function createAttachmentUI(getApi,toast,canEdit){
 let ready=false,selected=[],queue=[],running=false,failed=false,discarding=false,generation=0,detailTx=null,detailVersion=0,editorVersion=0,existing=0,editorTx=null,editorKnown=true,editorListVersion=0,viewerVersion=0,viewerItem=null,zoom=1;
 const photoCache=new Map();
 let editorBusy=false,checkingStatus=false,statusVersion=0,connectionMessage="Koneksi lampiran belum diperiksa.";
 const trigger=$('editorPhotoTrigger'),menu=$('editorPhotoMenu');
 const sourceButtons=['takePhoto','choosePhoto','chooseLocalPhoto'];
 function closeMenu(){if(menu.open)menu.close();trigger.setAttribute('aria-expanded','false')}
 function positionMenu(){
  if(!menu.open)return;
  const r=trigger.getBoundingClientRect(),v=window.visualViewport;
  const left=v?.offsetLeft||0,top=v?.offsetTop||0,width=v?.width||window.innerWidth,height=v?.height||window.innerHeight;
  const w=Math.min(224,width-16),h=Math.min(menu.scrollHeight,height-16);
  menu.style.width=w+'px';menu.style.maxHeight=Math.max(1,height-16)+'px';
  menu.style.left=Math.max(left+8,Math.min(r.right-w,left+width-w-8))+'px';
  menu.style.top=Math.max(top+8,Math.min(r.bottom+6+h<=top+height-8?r.bottom+6:r.top-h-6,top+height-h-8))+'px';
 }
 function syncPhotoControls(){
  const active=!!getApi()?.staging?.active;
  const loading=selected.some(f=>!f.blob&&!f.error),full=selected.filter(f=>!f.error).length+existing>=3;
  const blocked=editorBusy||!active||!ready||!editorKnown||loading||full;
  trigger.disabled=editorBusy;
  sourceButtons.forEach(id=>$(id).disabled=blocked);
  const message=!active?'Penyimpanan cepat belum aktif. Periksa Pengaturan → Sinkronisasi Data.':!ready?(checkingStatus?'Memeriksa koneksi lampiran…':connectionMessage+' Periksa Pengaturan → Sinkronisasi Data.'):!editorKnown?'Daftar lampiran belum selesai dimuat.':loading?'Menyiapkan foto…':full?'Maksimal 3 foto per transaksi.':'';
  $('editorPhotoMenuStatus').textContent=message;
  $('editorPhotoMenuStatus').hidden=!message;
  $('retryPhotoStatus').hidden=!(active&&!ready&&!checkingStatus);
  if(editorBusy)closeMenu();else if(menu.open)positionMenu();
 }
 function setBusy(value){editorBusy=value;syncPhotoControls()}
 trigger.onclick=()=>{
  if(trigger.disabled||trigger.hidden)return;
  if(menu.open){closeMenu();return}
  menu.showModal();trigger.setAttribute('aria-expanded','true');syncPhotoControls();
  if(!ready&&!checkingStatus&&getApi()?.staging?.active)void refreshStatus()
 };
 $('retryPhotoStatus').onclick=()=>{if(!checkingStatus)void refreshStatus()};
 menu.addEventListener('close',()=>trigger.setAttribute('aria-expanded','false'));
 menu.addEventListener('cancel',e=>{e.preventDefault();closeMenu()});
 menu.addEventListener('click',e=>{if(e.target===menu){const r=menu.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeMenu()}});
 globalThis.window?.addEventListener('resize',positionMenu);
 globalThis.window?.visualViewport?.addEventListener('resize',positionMenu);
 globalThis.window?.visualViewport?.addEventListener('scroll',positionMenu);

 const pending=()=>queue.length>0||running;
 function clearSelected(){selected=[];$('draftPhotos').replaceChildren();}
 function reset(){closeMenu();trigger.hidden=true;trigger.disabled=true;statusVersion++;checkingStatus=false;connectionMessage="Koneksi lampiran belum diperiksa.";generation++;detailVersion++;editorVersion++;ready=false;clearSelected();queue=[];failed=false;detailTx=null;editorTx=null;editorListVersion++;photoCache.clear();closeViewer();$('editorAttachmentList').replaceChildren();$('detailAttachmentList').replaceChildren();$('editorSavedPhotos').hidden=true;renderNotice();$('editorAttachments').hidden=true;$('detailAttachments').hidden=true}
 function renderNotice(){
  $('attachmentNotice').hidden=!queue.length&&!running;
  $('attachmentRetryActions').hidden=!failed;
  $('attachmentNoticeTitle').textContent=failed?'Upload foto belum berhasil':'Mengunggah lampiran…';
  $('attachmentNoticeText').textContent=failed?(queue[0]?.error||'Coba lagi. Transaksi sudah tersimpan.'):'Transaksi sudah tersimpan. '+queue.length+' foto menunggu. Jangan tutup aplikasi sebelum upload selesai.';
 }
 async function refreshStatus(){
  const api=getApi();if(!api)return;
  const version=++statusVersion;checkingStatus=true;syncPhotoControls();
  const admin=api.me.role==='admin';$('connectDrive').hidden=true;$('chooseDriveFolder').hidden=true;
  try{
   const s=await jsonRequest('/api/attachments/status');if(getApi()!==api||version!==statusVersion)return;
   ready=!!s.ready;
   connectionMessage=ready?'Folder Lampiran CatKeu terhubung. Foto disimpan secara privat di Google Drive.':!s.staging?'Penyimpanan cepat belum aktif.':!s.configured?'Konfigurasi Google Drive belum lengkap. Hubungi admin.':'Folder Drive belum terhubung.';
   $('driveConnectionStatus').textContent=connectionMessage;
   $('connectDrive').hidden=!(admin&&s.configured&&s.staging);
   $('connectDrive').textContent=ready?'Hubungkan ulang Drive':'Hubungkan Google Drive';
   $('chooseDriveFolder').hidden=!(admin&&s.configured&&s.authorized&&!ready);
  }catch{if(getApi()===api&&version===statusVersion){ready=false;connectionMessage='Koneksi lampiran belum dapat diperiksa.';$('driveConnectionStatus').textContent=connectionMessage}}
  finally{if(getApi()===api&&version===statusVersion){checkingStatus=false;syncPhotoControls()}}
 }
 function renderDraft(){
  $('draftPhotos').replaceChildren(...selected.map(f=>{
   const box=node('div','draft-photo');
   if(f.preview){const button=node('button','draft-photo-open'),img=node('img');button.type='button';button.setAttribute('aria-label','Perbesar pratinjau foto');img.src=f.preview;img.alt='Pratinjau foto';button.append(img);button.onclick=e=>void openViewer({preview:f.preview,label:'Pratinjau foto',scope:'editor'},e);box.append(button)}
   else{const status=node('span','draft-photo-state',f.error?'Foto gagal dibuka':'Menyiapkan foto…');status.title=f.error||'';box.append(status)}
   const remove=node('button','draft-photo-remove','×');remove.type='button';remove.setAttribute('aria-label','Hapus foto pilihan');remove.onclick=()=>{selected=selected.filter(x=>x!==f);renderDraft()};box.append(remove);return box
  }));
  const problem=selected.find(f=>f.error),loading=selected.some(f=>!f.blob&&!f.error);
  $('editorPhotoStatus').textContent=problem?problem.error+' Pilih ulang untuk mengganti foto yang gagal.':loading?'Menyiapkan pratinjau foto…':(existing?existing+' foto sudah tersimpan. ':'')+(selected.length?selected.length+' foto siap diunggah. ':'')+'Maksimal 3 foto. Foto diunggah setelah transaksi tersimpan.';
  $('editorPhotoStatus').classList.toggle('photo-error',!!problem);
  $('editorAttachments').hidden=!selected.length&&$('editorSavedPhotos').hidden;
  syncPhotoControls();
 }
 function prepareEditor(t){
  closeMenu();clearSelected();existing=0;editorTx=t||null;editorKnown=!t?.id;const version=++editorVersion;
  const active=!!getApi()?.staging?.active;
  trigger.hidden=false;
  $('editorAttachments').hidden=true;
  $('editorSavedPhotos').hidden=true;$('editorAttachmentList').replaceChildren();
  renderDraft();
  if(active&&t?.id)void showEditorPhotos(t,version)
 }
 async function chooseFiles(files){
  if(!ready||!editorKnown||!files.length)return;
  // A new selection replaces failed draft placeholders, never successful photos.
  selected=selected.filter(f=>!f.error);
  const version=editorVersion,jobs=[];
  for(const file of files){
   if(selected.length+existing>=3){toast('Maksimal 3 foto per transaksi.',true);break}
   if(!file.size||file.size>MAX_INPUT){toast('Pilih foto yang tidak kosong dengan ukuran maksimal 25 MB.',true);continue}
   const item={id:crypto.randomUUID(),blob:null,preview:null,error:null};
   selected.push(item);
   // Begin copying each provider File while its input is still intact.
   jobs.push((async()=>{
    try{
     const blob=await compressPhoto(file),preview=await readFile(blob,'readAsDataURL');
     // Verify the actual preview can load before allowing this photo to be saved.
     await loadImage(preview);
     if(version!==editorVersion||!selected.includes(item))return;
     item.preview=preview;item.blob=blob
    }catch(e){
     if(version!==editorVersion||!selected.includes(item))return;
     item.error=e.message||'Foto tidak dapat dibaca. Pilih ulang foto.';
    }
    if(version===editorVersion&&selected.includes(item))renderDraft()
   })())
  }
  renderDraft();await Promise.allSettled(jobs)
 }
 function pick(source,input){if($(source).disabled)return;closeMenu();$(input).click()}
 $('takePhoto').onclick=()=>pick('takePhoto','cameraPhoto');$('choosePhoto').onclick=()=>pick('choosePhoto','galleryPhoto');
 // Unfiltered chooser intentionally opens the OS document picker on Android,
 // rather than the image-only Photo Picker. Raster validation still runs locally.
 $('chooseLocalPhoto').onclick=()=>pick('chooseLocalPhoto','localPhoto');
 for(const id of ['cameraPhoto','galleryPhoto','localPhoto'])$(id).onchange=async()=>{
  const input=$(id);
  // Never clear the input until all selected files have been copied/decoded.
  try{await chooseFiles(Array.from(input.files||[]))}finally{input.value=''}
 };
 function canSubmit(){
  if(selected.some(f=>f.error)){toast('Ada foto yang gagal dibuka. Hapus foto tersebut atau pilih ulang.',true);return false}
  if(selected.some(f=>!f.blob)){toast('Tunggu sebentar sampai pratinjau foto muncul.',true);return false}
  if(selected.length&&!editorKnown){toast('Jumlah foto belum terkonfirmasi. Muat ulang lampiran terlebih dahulu.',true);return false}
  if(selected.length&&!ready){toast('Koneksi lampiran belum siap. Periksa Pengaturan.',true);return false}
  if(selected.length+existing>3){toast('Maksimal 3 foto per transaksi. Kurangi foto pilihan.',true);return false}
  return true
 }
 $('connectDrive').onclick=()=>location.assign('/auth/drive/login');$('chooseDriveFolder').onclick=()=>location.assign('/auth/drive/picker');
 const capture=()=>ready?selected.filter(f=>f.blob).map(({id,blob,preview})=>({id,blob,preview})):[];
 function enqueue(tx,files,api){
  if(!files?.length)return;
  clearSelected();
  queue.push(...files.map(f=>({...f,tx,api})));refreshAttachmentViews(tx);renderNotice();void run()
 }
 async function run(){
  if(running||failed||!queue.length)return;
  const version=generation;running=true;renderNotice();
  try{
   while(queue.length&&generation===version){
    const item=queue[0];if(getApi()!==item.api)break;
    try{
     if(!item.blob)throw new Error('Foto belum siap. Pilih ulang foto dari detail transaksi.');
     if(generation!==version||getApi()!==item.api)return;
     await jsonRequest(endpoint(item.tx,item.id),{method:'POST',headers:{'content-type':'image/jpeg'},body:item.blob});
     if(generation!==version)return;
     if(item.preview)rememberPhoto(photoKey(item.tx,item.id),Promise.resolve(item.preview));
     queue.shift();refreshAttachmentViews(item.tx);renderNotice();
    }catch(e){if(generation!==version)return;item.error=e.message||'Upload foto gagal.';failed=true;break}
   }
  }finally{running=false;renderNotice();if(generation===version&&!queue.length)toast('Lampiran foto tersimpan.');else if(generation!==version&&queue.length&&!failed)void run()}
 }
 $('retryAttachments').onclick=()=>{failed=false;void run()};
 $('discardAttachment').onclick=async()=>{
  const item=queue[0];if(discarding||!failed||!item||!confirm('Batalkan lampiran yang gagal? Transaksi tetap tersimpan.'))return;
  discarding=true;$('retryAttachments').disabled=$('discardAttachment').disabled=true;
  try{try{await jsonRequest(endpoint(item.tx,item.id),{method:'DELETE'})}catch(e){if(e.status!==404)throw e}if(queue[0]!==item)return;queue.shift();failed=false;photoCache.delete(photoKey(item.tx,item.id));refreshAttachmentViews(item.tx);renderNotice();void run()}
  catch(e){toast(e.message,true)}finally{discarding=false;$('retryAttachments').disabled=$('discardAttachment').disabled=false}
 };
 // Store only bounded, session-local thumbnails/full JPEGs. The API still
 // authenticates every metadata list and every server image fetch; no public URLs.
 const photoKey=(tx,id)=>tx+':'+id;
 function rememberPhoto(key,promise){
  photoCache.delete(key);photoCache.set(key,promise);
  while(photoCache.size>8)photoCache.delete(photoCache.keys().next().value);
  return promise
 }
 function getPhoto(tx,id){
  const local=queue.find(q=>q.tx===tx&&q.id===id&&q.api===getApi());
  if(local?.preview)return Promise.resolve(local.preview);
  const key=photoKey(tx,id),cached=photoCache.get(key);if(cached)return cached;
  const session=getApi(),version=generation;
  const promise=(async()=>{
   const r=await fetch(endpoint(tx,id,true),{cache:'no-store',credentials:'same-origin'});
   if(!r.ok){const data=await r.json().catch(()=>({}));throw new Error(data.error||'Foto belum dapat dimuat. Coba lagi.')}
   const blob=await r.blob();
   if(blob.type!=='image/jpeg'||!blob.size||blob.size>MAX_OUTPUT)throw new Error('Data foto tidak valid.');
   const preview=await readFile(blob,'readAsDataURL');await loadImage(preview);
   if(session!==getApi()||version!==generation)throw new Error('Sesi telah berubah.');
   return preview
  })();
  rememberPhoto(key,promise);promise.catch(()=>{if(photoCache.get(key)===promise)photoCache.delete(key)});return promise
 }
 function setZoom(value){
  zoom=Math.max(1,Math.min(4,value));const stage=$('photoViewerStage'),view=$('photoViewerViewport');
  stage.style.width=zoom*100+'%';stage.style.height=zoom*100+'%';
  $('photoZoomFit').textContent=Math.round(zoom*100)+'%';
  $('photoZoomOut').disabled=zoom<=1;$('photoZoomIn').disabled=zoom>=4;
  if(zoom===1){view.scrollLeft=0;view.scrollTop=0}
  else{view.scrollLeft=Math.max(0,(view.scrollWidth-view.clientWidth)/2);view.scrollTop=Math.max(0,(view.scrollHeight-view.clientHeight)/2)}
 }
 function closeViewer(){
  viewerVersion++;viewerItem=null;
  if($('photoViewer').open)$('photoViewer').close();
  $('photoViewerImage').removeAttribute('src');$('photoViewerImage').hidden=true;
  setZoom(1)
 }
 async function openViewer(item,event){
  event?.preventDefault();event?.stopPropagation();
  const version=++viewerVersion;viewerItem=item;
  const dialog=$('photoViewer'),image=$('photoViewerImage'),status=$('photoViewerStatus');
  image.hidden=true;image.removeAttribute('src');status.hidden=false;status.textContent='Memuat foto…';
  $('retryPhotoViewer').hidden=true;$('photoViewerTitle').textContent=item.label;setZoom(1);
  $('photoZoomIn').disabled=true;$('photoZoomFit').disabled=true;
  if(!dialog.open)dialog.showModal();
  try{
   const src=item.preview||await getPhoto(item.tx,item.id);
   if(version!==viewerVersion||!dialog.open)return;
   image.src=src;image.hidden=false;status.hidden=true;$('photoZoomIn').disabled=false;$('photoZoomFit').disabled=false;
  }catch(e){if(version===viewerVersion&&dialog.open){status.textContent=e.message||'Foto belum dapat dimuat.';$('retryPhotoViewer').hidden=false}}
 }
 $('closePhotoViewer').onclick=e=>{e?.preventDefault();e?.stopPropagation();closeViewer()};
 $('photoViewer').addEventListener('close',()=>{if(!$('photoViewer').open){viewerVersion++;viewerItem=null;$('photoViewerImage').removeAttribute('src');$('photoViewerImage').hidden=true}});
 $('retryPhotoViewer').onclick=e=>{if(viewerItem)void openViewer(viewerItem,e)};
 $('photoZoomOut').onclick=()=>setZoom(zoom-.5);$('photoZoomIn').onclick=()=>setZoom(zoom+.5);$('photoZoomFit').onclick=()=>setZoom(1);
 function localRows(tx){return queue.filter(q=>q.tx===tx&&q.api===getApi()).map(q=>({id:q.id,state:'pending',preview:q.preview,local:true}))}
 function mergedRows(tx,remote){
  const rows=new Map(remote.map(a=>[a.id,a]));
  for(const a of localRows(tx)){const r=rows.get(a.id);rows.set(a.id,{...a,...r,preview:a.preview})}
  return [...rows.values()]
 }
 function renderedPhoto(t,a,i,scope){
  const row=node('div','attached-photo'),label='Foto '+(i+1);
  const button=node('button','attached-photo-link'),thumb=node('div','attached-photo-thumb'),caption=node('span','',label);button.type='button';button.setAttribute('aria-label','Perbesar '+label);
  const info=node('span','photo-row-info');info.append(caption);
  const sub=node('small','micro',a.state==='pending'?'Sedang diunggah…':'Ketuk untuk memperbesar');info.append(sub);
  const image=node('img');image.alt=label;image.hidden=true;const placeholder=node('span','micro','Memuat…');thumb.append(image,placeholder);button.append(thumb,info);row.append(button);
  button.onclick=e=>void openViewer({tx:t.id,id:a.id,label,preview:a.preview,scope},e);
  if(a.preview||a.state==='ready'){
   Promise.resolve(a.preview||getPhoto(t.id,a.id)).then(src=>{image.src=src;image.hidden=false;placeholder.hidden=true}).catch(()=>{placeholder.textContent='Gagal';sub.textContent='Ketuk untuk memuat ulang'})
  }else{
   button.disabled=true;placeholder.textContent='Menunggu';sub.textContent='Upload belum selesai';
  }
  if(scope==='detail'&&canEdit(t)&&!a.local){
   const remove=node('button','text-btn','Lepas');remove.type='button';
   remove.onclick=async e=>{
    e?.stopPropagation();
    if(!confirm('Lepas foto dari transaksi? File tetap tersimpan di Drive.'))return;
    try{await jsonRequest(endpoint(t.id,a.id),{method:'DELETE'});photoCache.delete(photoKey(t.id,a.id));refreshAttachmentViews(t.id)}catch(err){toast(err.message,true)}
   };row.append(remove)
  }
  return row
 }
 function renderRows(container,t,rows,scope){
  container.replaceChildren(...(rows.length?rows.map((a,i)=>renderedPhoto(t,a,i,scope)):[node('p','micro','Belum ada lampiran foto.')]))
 }
 function loadError(container,error,retry){
  const button=node('button','text-btn','Coba lagi');button.type='button';button.onclick=retry;
  container.replaceChildren(node('p','micro',error.message||'Lampiran belum dapat dimuat.'),button)
 }
 async function showEditorPhotos(t,version=editorVersion){
  const revision=++editorListVersion,container=$('editorAttachmentList'),local=localRows(t.id);
  $('editorSavedPhotos').hidden=false;$('editorAttachments').hidden=false;
  if(local.length)renderRows(container,t,local,'editor');else container.replaceChildren(node('p','micro','Memuat foto tersimpan…'));
  try{
   const data=await jsonRequest(endpoint(t.id));if(version!==editorVersion||revision!==editorListVersion)return;
   const rows=mergedRows(t.id,data.attachments);existing=rows.length;editorKnown=true;
   $('editorSavedPhotos').hidden=!rows.length;renderRows(container,t,rows,'editor');renderDraft()
  }catch(e){if(version===editorVersion&&revision===editorListVersion){editorKnown=false;loadError(container,e,()=>void showEditorPhotos(t,version));renderDraft()}}
 }
 async function showDetail(t){
  detailTx=t;const version=++detailVersion,container=$('detailAttachmentList');
  $('detailAttachments').hidden=!t?.id||!getApi()?.staging?.active;
  if($('detailAttachments').hidden)return;
  const local=localRows(t.id);
  if(local.length)renderRows(container,t,local,'detail');else container.replaceChildren(node('p','micro','Memuat lampiran…'));
  try{
   const d=await jsonRequest(endpoint(t.id));if(version!==detailVersion)return;
   renderRows(container,t,mergedRows(t.id,d.attachments),'detail')
  }catch(e){if(version===detailVersion)loadError(container,e,()=>void showDetail(t))}
 }
 function refreshAttachmentViews(tx){
  if(detailTx?.id===tx&&$('transactionDetail').open)void showDetail(detailTx);
  if(editorTx?.id===tx&&$('editor').open)void showEditorPhotos(editorTx)
 }
 $('transactionDetail').addEventListener('close',()=>{detailTx=null;detailVersion++;if(viewerItem?.scope==='detail')closeViewer()});
 $('editor').addEventListener('close',()=>{closeMenu();if(viewerItem?.scope==='editor')closeViewer()});
 return {refreshStatus,reset,prepareEditor,canSubmit,capture,enqueue,showDetail,pending,setBusy,closeMenu,isReady:()=>ready}
}
