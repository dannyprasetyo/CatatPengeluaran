// Background attachment jobs never delay D1 transaction acknowledgement.
const $=id=>document.getElementById(id);
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const endpoint=(tx,id='',file=false)=>'/api/attachments'+(file?'/file':'')+'?transaction='+encodeURIComponent(tx)+(id?'&id='+encodeURIComponent(id):'');
async function jsonRequest(path,options={}){
 const r=await fetch(path,{cache:'no-store',credentials:'same-origin',...options});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(data.error||'Lampiran belum dapat diproses.'),{status:r.status});return data
}
export async function compressPhoto(file){
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  const ratio=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const ctx=c.getContext('2d',{alpha:false});if(!ctx)throw new Error('Kompresi foto tidak tersedia.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  for(const quality of [.8,.65,.5]){
   const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',quality));
   if(blob&&blob.size<=2*1024*1024)return blob
  }
  throw new Error('Foto terlalu besar setelah dikompresi.');
 }finally{URL.revokeObjectURL(url)}
}
export function createAttachmentUI(getApi,toast,canEdit){
 let ready=false,selected=[],queue=[],running=false,failed=false,discarding=false,generation=0,detailTx=null,detailVersion=0,editorVersion=0,existing=0;
 const pending=()=>queue.length>0||running;
 function clearSelected(){for(const f of selected)URL.revokeObjectURL(f.url);selected=[];$('draftPhotos').replaceChildren();}
 function reset(){generation++;detailVersion++;editorVersion++;ready=false;clearSelected();queue=[];failed=false;detailTx=null;renderNotice();$('editorAttachments').hidden=true;$('detailAttachments').hidden=true}
 function renderNotice(){
  $('attachmentNotice').hidden=!queue.length&&!running;
  $('attachmentRetryActions').hidden=!failed;
  $('attachmentNoticeTitle').textContent=failed?'Upload foto belum berhasil':'Mengunggah lampiran…';
  $('attachmentNoticeText').textContent=failed?(queue[0]?.error||'Coba lagi. Transaksi sudah tersimpan.'):'Transaksi sudah tersimpan. '+queue.length+' foto menunggu. Jangan tutup aplikasi sebelum upload selesai.';
 }
 async function refreshStatus(){
  const api=getApi();if(!api)return;
  const admin=api.me.role==='admin';$('connectDrive').hidden=true;$('chooseDriveFolder').hidden=true;
  try{
   const s=await jsonRequest('/api/attachments/status');if(getApi()!==api)return;
   ready=!!s.ready;
   $('driveConnectionStatus').textContent=ready?'Folder Lampiran CatKeu terhubung. Foto disimpan secara privat di Google Drive.':!s.staging?'Aktifkan penyimpanan cepat D1 terlebih dahulu.':!s.configured?'Konfigurasi Google Drive belum lengkap. Hubungi admin.':'Folder Drive belum terhubung.';
   $('connectDrive').hidden=!(admin&&s.configured&&s.staging);
   $('connectDrive').textContent=ready?'Hubungkan ulang Drive':'Hubungkan Google Drive';
   $('chooseDriveFolder').hidden=!(admin&&s.configured&&s.authorized&&!ready);
  }catch{if(getApi()===api){ready=false;$('driveConnectionStatus').textContent='Koneksi lampiran belum dapat diperiksa.'}}
 }
 function renderDraft(){
  $('draftPhotos').replaceChildren(...selected.map(f=>{
   const box=node('div','draft-photo'),img=node('img');img.src=f.url;img.alt='Pratinjau foto';const remove=node('button','draft-photo-remove','×');remove.type='button';remove.setAttribute('aria-label','Hapus foto pilihan');remove.onclick=()=>{URL.revokeObjectURL(f.url);selected=selected.filter(x=>x!==f);renderDraft()};box.append(img,remove);return box
  }));
  $('editorPhotoStatus').textContent=(existing?existing+' foto sudah tersimpan. ':'')+'Maksimal 3 foto. Foto diunggah setelah transaksi tersimpan.';
  $('takePhoto').disabled=$('choosePhoto').disabled=selected.length+existing>=3;
 }
 function prepareEditor(t){
  clearSelected();existing=0;const version=++editorVersion;
  $('editorAttachments').hidden=!ready||!getApi()?.staging?.active;
  if($('editorAttachments').hidden)return;
  renderDraft();
  if(t?.id)jsonRequest(endpoint(t.id)).then(d=>{if(version!==editorVersion)return;existing=d.attachments.length;renderDraft()}).catch(()=>{})
 }
 function chooseFiles(files){
  if(!ready)return;
  for(const file of files){
   if(selected.length+existing>=3){toast('Maksimal 3 foto per transaksi.',true);break}
   if(!file.type.startsWith('image/')||file.size>25*1024*1024){toast('Pilih foto dengan ukuran maksimal 25 MB.',true);continue}
   selected.push({id:crypto.randomUUID(),file,url:URL.createObjectURL(file)})
  }renderDraft()
 }
 $('takePhoto').onclick=()=>$('cameraPhoto').click();$('choosePhoto').onclick=()=>$('galleryPhoto').click();
 for(const id of ['cameraPhoto','galleryPhoto'])$(id).onchange=()=>{chooseFiles($(id).files||[]);$(id).value=''};
 $('connectDrive').onclick=()=>location.assign('/auth/drive/login');$('chooseDriveFolder').onclick=()=>location.assign('/auth/drive/picker');
 const capture=()=>ready?selected.map(({id,file})=>({id,file})):[];
 function enqueue(tx,files,api){
  if(!files?.length)return;
  clearSelected();
  queue.push(...files.map(f=>({...f,tx,api})));renderNotice();void run()
 }
 async function run(){
  if(running||failed||!queue.length)return;
  const version=generation;running=true;renderNotice();
  try{
   while(queue.length&&generation===version){
    const item=queue[0];if(getApi()!==item.api)break;
    try{
     item.blob||=await compressPhoto(item.file);
     if(generation!==version||getApi()!==item.api)return;
     await jsonRequest(endpoint(item.tx,item.id),{method:'POST',headers:{'content-type':'image/jpeg'},body:item.blob});
     if(generation!==version)return;
     queue.shift();if(detailTx?.id===item.tx)showDetail(detailTx);renderNotice();
    }catch(e){if(generation!==version)return;item.error=e.message||'Upload foto gagal.';failed=true;break}
   }
  }finally{running=false;renderNotice();if(generation===version&&!queue.length)toast('Lampiran foto tersimpan.');else if(generation!==version&&queue.length&&!failed)void run()}
 }
 $('retryAttachments').onclick=()=>{failed=false;void run()};
 $('discardAttachment').onclick=async()=>{
  const item=queue[0];if(discarding||!failed||!item||!confirm('Batalkan lampiran yang gagal? Transaksi tetap tersimpan.'))return;
  discarding=true;$('retryAttachments').disabled=$('discardAttachment').disabled=true;
  try{try{await jsonRequest(endpoint(item.tx,item.id),{method:'DELETE'})}catch(e){if(e.status!==404)throw e}if(queue[0]!==item)return;queue.shift();failed=false;renderNotice();void run()}
  catch(e){toast(e.message,true)}finally{discarding=false;$('retryAttachments').disabled=$('discardAttachment').disabled=false}
 };
 async function showDetail(t){
  detailTx=t;const version=++detailVersion,container=$('detailAttachmentList');
  $('detailAttachments').hidden=!t?.id||!getApi()?.staging?.active;
  if($('detailAttachments').hidden)return;
  container.replaceChildren(node('p','micro','Memuat lampiran…'));
  try{
   const d=await jsonRequest(endpoint(t.id));if(version!==detailVersion)return;
   if(!d.attachments.length){container.replaceChildren(node('p','micro','Belum ada lampiran foto.'));return}
   container.replaceChildren(...d.attachments.map((a,i)=>{
    const row=node('div','attached-photo');
    if(a.state==='pending')row.append(node('p','micro','Foto '+(i+1)+' belum selesai diunggah.'));
    else{const link=node('a','attached-photo-link'),img=node('img');link.href=endpoint(t.id,a.id,true);link.target='_blank';link.rel='noopener';img.src=link.href;img.alt='Lampiran '+(i+1);img.loading='lazy';img.onerror=()=>{img.alt='Foto tidak tersedia';};link.append(img,node('span','','Foto '+(i+1)+' · Buka'));row.append(link)}
    if(canEdit(t)){const remove=node('button','text-btn','Lepas');remove.type='button';remove.onclick=async()=>{if(!confirm('Lepas foto dari transaksi? File tetap tersimpan di Drive.'))return;try{await jsonRequest(endpoint(t.id,a.id),{method:'DELETE'});showDetail(t)}catch(e){toast(e.message,true)}};row.append(remove)}return row
   }))
  }catch(e){if(version===detailVersion)container.replaceChildren(node('p','micro',e.message))}
 }
 $('transactionDetail').addEventListener('close',()=>{detailTx=null;detailVersion++});
 return {refreshStatus,reset,prepareEditor,capture,enqueue,showDetail,pending}
}
