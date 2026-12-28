import {compressPhoto} from './attachment-ui.js';
import {cropRect,prepareReceiptCrop,receiptImage,autoReceiptCrop} from './receipt-image.js';
import {parseReceipt,suggestReceiptCategory,receiptMoney,chooseReceiptReading,strongReceiptReading} from './receipt-parser.js';
import {today,validDate,rowValues,rupiah} from './model.js';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
const dataURL=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Foto tidak dapat dibaca.'));r.readAsDataURL(blob)});
let enginePromise;
export function loadEngine(){
 if(globalThis.Tesseract)return Promise.resolve(globalThis.Tesseract);
 if(!enginePromise)enginePromise=new Promise((resolve,reject)=>{
  const s=el('script');s.src=new URL('./ocr/tesseract.min.js',import.meta.url).href;
  s.onload=()=>globalThis.Tesseract?resolve(globalThis.Tesseract):reject(new Error('OCR belum tersedia.'));
  s.onerror=()=>{s.remove();reject(new Error('Mesin OCR belum dapat diunduh. Periksa jaringan.'))};document.head.append(s);
 }).catch(e=>{enginePromise=null;throw e});
 return enginePromise;
}
export function createReceiptScanner({categories,subcategoryNames=()=>[],subcategoryLabel=(category,name)=>name,categoryLabel,photoReady,refreshPhoto,save,canOpen,enhanceSelect=()=>{},syncPickers=()=>{}}){
 let photo=null,preview='',mode='nota',items=[],generation=0,worker=null,scanning=false,saving=false,retry=null;
 const dialog=$('receiptDialog');
 let suggestedCrop=null;
 let camera=null,cameraVersion=0,cropping=false,rect={x:0,y:0,w:1,h:1},anchor=null,dragId=null;
 const video=$('receiptLiveVideo');
 function stopCamera(){cameraVersion++;camera?.getTracks().forEach(t=>t.stop());camera=null;video.srcObject=null;video.hidden=true;$('receiptLiveActions').hidden=true;$('receiptCameraBtn').disabled=false;}
 const status=(text,error=false)=>{$('receiptStatus').textContent=text;$('receiptStatus').classList.toggle('photo-error',error);$('receiptFeedback').textContent=error?text:''};
 const stopScan=()=>{generation++;scanning=false;const w=worker;worker=null;if(w)void w.terminate().catch(()=>{})};
 function reset(){stopCamera();stopScan();suggestedCrop=null;cropping=false;anchor=null;dragId=null;$('receiptCropPanel').hidden=true;$('receiptFixActions').hidden=true;$('receiptCropImage').removeAttribute('src');lockReview(false);photo=null;$('receiptFixActions').hidden=true;preview='';mode='nota';items=[];retry=null;saving=false;$('receiptPreview').removeAttribute('src');$('receiptPreview').hidden=true;$('receiptReview').hidden=true;$('receiptScanActions').hidden=false;$('receiptPhotoFrame').hidden=false;$('receiptProgress').hidden=true;$('receiptSubmit').hidden=false;$('receiptSubmit').disabled=false;$('receiptSubmit').textContent='Simpan transaksi';$('receiptTotal').value='';$('receiptMerchant').value='';$('receiptDate').value=today();$('receiptDetail').value='';$('receiptAccount').value='';$('receiptText').value='';$('receiptItemList').replaceChildren();status('Ambil foto yang jelas dan tidak terpotong.');syncPickers();}
 function open(){if(!canOpen())return;reset();dialog.showModal();void refreshPhoto().then(()=>{if(dialog.open)updatePhotoOption()});}
 function updatePhotoOption(){const ready=photoReady();$('receiptAttach').disabled=!ready;$('receiptAttach').checked=ready&&!!photo;$('receiptAttachHint').textContent=ready?'Foto disimpan sekali, terhubung ke seluruh transaksi.':'Drive belum terhubung; transaksi dapat disimpan tanpa foto.'}
 function categorySelect(value=''){
  const select=el('select','receipt-category');select.setAttribute('aria-label','Kategori');
  select.append(new Option('Pilih kategori',''),...categories().map(c=>new Option(categoryLabel(c),c)));select.value=categories().includes(value)?value:'';return select;
 }
 function subcategorySelect(category,id,value='',onChange=()=>{}){
  const wrap=el('div','receipt-subcategory'),select=el('select');select.id=id;select.setAttribute('aria-label','Subkategori (opsional)');
  const names=subcategoryNames(category);select.append(new Option('Tanpa subkategori',''),...names.map(n=>new Option(subcategoryLabel(category,n),n)));select.value=names.includes(value)?value:'';select.onchange=()=>onChange(select.value);wrap.hidden=!names.length;wrap.append(select);return {wrap,select};
 }
 function renderCategory(value){
  const select=categorySelect(value);select.id='receiptSingleCategory';
  const container=$('receiptCategoryWrap');
  const subwrap=el('div');container.replaceChildren(select,subwrap);enhanceSelect(select);
  const renderSub=()=>{const sub=subcategorySelect(select.value,'receiptSingleSubcategory');subwrap.replaceChildren(sub.wrap);if(sub.select.isConnected!==false){enhanceSelect(sub.select);syncPickers()}};
  select.onchange=renderSub;renderSub();
 }
 function renderItems(){
  $('receiptItemList').replaceChildren(...items.map((item,index)=>{
   const card=el('div','receipt-item'),head=el('div','receipt-item-head'),name=el('input'),remove=el('button','receipt-remove','×');
   name.value=item.name;name.placeholder='Deskripsi barang';name.maxLength=140;name.setAttribute('aria-label','Nama barang '+(index+1));name.oninput=()=>item.name=name.value;
   remove.type='button';remove.setAttribute('aria-label','Hapus barang '+(index+1));remove.onclick=()=>{items.splice(index,1);renderItems();updateTotals()};
   head.append(name,remove);
   const amount=el('input');amount.inputMode='numeric';amount.value=item.amount?String(item.amount):'';amount.placeholder='Nominal Rp';amount.setAttribute('aria-label','Nominal barang '+(index+1));amount.oninput=()=>{item.amount=receiptMoney(amount.value);updateTotals()};
   const category=categorySelect(item.category);category.id='receiptItemCategory'+index;const subwrap=el('div');const renderSub=()=>{const sub=subcategorySelect(category.value,'receiptItemSubcategory'+index,item.subcategory,v=>item.subcategory=v);subwrap.replaceChildren(sub.wrap);if(sub.select.isConnected!==false){enhanceSelect(sub.select);syncPickers()}};category.onchange=()=>{item.category=category.value;item.subcategory='';renderSub()};card.append(head,amount,category,subwrap);renderSub();return card;
  }));
  $('receiptItemList').querySelectorAll('select').forEach(enhanceSelect);syncPickers();
  updateTotals();
 }
 function updateTotals(){
  const total=receiptMoney($('receiptTotal').value),sum=items.reduce((a,b)=>a+(b.amount||0),0);
  $('receiptSum').textContent=rupiah(sum);
  $('receiptMismatch').hidden=mode!=='barang'||!!total&&sum===total;
  $('receiptMismatch').textContent=!total?'Isi total nota untuk memeriksa hasil scan.':'Total barang berbeda '+rupiah(Math.abs(sum-total))+'. Periksa diskon, pajak, atau harga barang.';
  $('receiptSubmit').textContent=retry?'Coba simpan lagi':mode==='nota'?'Simpan 1 transaksi':'Simpan '+items.length+' transaksi';
 }
 function setMode(next){mode=next;$('receiptPerNota').setAttribute('aria-pressed',String(mode==='nota'));$('receiptPerBarang').setAttribute('aria-pressed',String(mode==='barang'));$('receiptSingle').hidden=mode!=='nota';$('receiptMultiple').hidden=mode!=='barang';updateTotals()}
 function fillReview(text){
  const parsed=parseReceipt(text);$('receiptText').value=text;
  $('receiptMerchant').value=parsed.merchant;$('receiptDate').value=parsed.date||today();$('receiptTotal').value=parsed.total||'';$('receiptDetail').value=parsed.merchant?'Belanja '+parsed.merchant:'';
  renderCategory(suggestReceiptCategory(parsed.merchant,categories()));
  items=parsed.items.map(x=>({...x,category:suggestReceiptCategory(x.name,categories())}));
  renderItems();setMode('nota');updatePhotoOption();$('receiptReview').hidden=false;syncPickers();$('receiptProgress').hidden=true;$('receiptScanActions').hidden=false;
  status(parsed.total?'Periksa kembali nominal, tanggal, dan kategori.':'Total belum terbaca. Ketuk Perbaiki hasil scan atau isi manual.',!parsed.total);
 }
 function renderCrop(){const box=$('receiptCropBox');Object.assign(box.style,{left:rect.x*100+'%',top:rect.y*100+'%',width:rect.w*100+'%',height:rect.h*100+'%'});}
 function showCrop(){
  if(!photo||!preview||scanning||saving||retry)return;
  cropping=true;rect=suggestedCrop||{x:.18,y:.18,w:.64,h:.72};$('receiptCropImage').src=preview;renderCrop();
  $('receiptCropPanel').hidden=false;$('receiptPhotoFrame').hidden=true;$('receiptFixActions').hidden=true;$('receiptScanActions').hidden=true;$('receiptReview').hidden=true;
  status('Atur kotak agar hanya bagian nota yang masuk.');$('receiptCropPanel').scrollIntoView?.({block:'start',behavior:'smooth'});
 }
 function leaveCrop(){
  cropping=false;anchor=null;dragId=null;$('receiptCropPanel').hidden=true;$('receiptPhotoFrame').hidden=false;$('receiptFixActions').hidden=!photo;$('receiptScanActions').hidden=false;$('receiptReview').hidden=!photo;
  status('Periksa hasil OCR atau pindai ulang foto.');
 }
 const point=e=>{const r=$('receiptCropTarget').getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height}};
 $('receiptCropTarget').onpointerdown=e=>{if(!cropping||dragId!==null)return;e.preventDefault();anchor=point(e);dragId=e.pointerId;$('receiptCropTarget').setPointerCapture?.(dragId);};
 $('receiptCropTarget').onpointermove=e=>{if(dragId!==e.pointerId||!anchor)return;rect=cropRect(anchor,point(e));renderCrop();};
 $('receiptCropTarget').onpointerup=e=>{if(dragId!==e.pointerId)return;const next=cropRect(anchor,point(e));if(next.w>.025&&next.h>.025)rect=next;else rect={x:0,y:0,w:1,h:1};anchor=null;dragId=null;renderCrop();};
 $('receiptCropTarget').onpointercancel=()=>{anchor=null;dragId=null;if(rect.w<.025||rect.h<.025)rect={x:0,y:0,w:1,h:1};renderCrop();};
 $('receiptCropReset').onclick=()=>{rect={x:0,y:0,w:1,h:1};renderCrop();};
 function cancelCrop(){if(scanning){generation++;scanning=false;}leaveCrop()}
 $('receiptFix').onclick=showCrop;$('receiptCropCancel').onclick=cancelCrop;
 $('receiptManualFix').onclick=()=>{$('receiptReview').hidden=false;$('receiptMerchant').scrollIntoView?.({block:'center',behavior:'smooth'});$('receiptMerchant').focus?.()};
 function beginOcr(){scanning=true;$('receiptProgress').value=0;$('receiptProgress').hidden=false;$('receiptScanActions').hidden=true;$('receiptFixActions').hidden=true;$('receiptReview').hidden=true;}
 async function recognize(blob,v,refine=false,selectedRegion=null,enhance=true){
  let localWorker=null,pass=1;const readings=[];
  try{
   const engine=await loadEngine();if(v!==generation)return;
   status('Memuat mesin OCR…');const base=new URL('./ocr/',import.meta.url);
   localWorker=await engine.createWorker(['ind','eng'],1,{workerPath:new URL('worker.min.js',base).href,corePath:new URL('core',base).href,langPath:new URL('lang',base).href,workerBlobURL:false,logger:m=>{if(v!==generation)return;if(m.status==='recognizing text'){status('Membaca nota · percobaan '+pass+'/3 · '+Math.round(m.progress*100)+'%');$('receiptProgress').value=(pass-1)*100/3+m.progress*100/3}else status('Menyiapkan OCR…')}});
   if(v!==generation)return;worker=localWorker;
   async function read(input,psm){
    if(v!==generation)return;
    status('Membaca nota · percobaan '+pass+'/3');
    await localWorker.setParameters({tessedit_pageseg_mode:String(psm),preserve_interword_spaces:'1',user_defined_dpi:'300'});
    const result=await localWorker.recognize(input);if(v===generation)readings.push({text:result.data.text||'',confidence:result.data.confidence});
   }
   await read(blob,refine?6:3);
   if(v!==generation)return;
   let best=chooseReceiptReading(readings);
   if(!strongReceiptReading(best)){
    // Reuse one worker, and only run more passes when the first result is weak.
    // A guessed paper region is never trusted as the only OCR input.
    let image=null,region=selectedRegion||{x:0,y:0,w:1,h:1};
    try{image=await receiptImage(preview);if(v!==generation)return;if(!selectedRegion){suggestedCrop=autoReceiptCrop(image);if(suggestedCrop)region=suggestedCrop;}}catch{}
    if(v!==generation)return;
    for(const [psm,filter] of [[6,true],[11,'adaptive']]){
     pass++;
     let input=blob;
     try{if(image)input=await prepareReceiptCrop(image,region,enhance?filter:false);}catch{}
     if(v!==generation)return;
     try{await read(input,psm)}catch{}
     if(v!==generation)return;
     best=chooseReceiptReading(readings);
     if(strongReceiptReading(best))break;
    }
   }
   if(v!==generation)return;
   if(refine&&!best.text.trim()){status('Scan ulang belum menemukan tulisan. Hasil sebelumnya tetap tersedia.',true);$('receiptReview').hidden=false;}
   else{
    const account=$('receiptAccount').value;fillReview(best.text);if(refine)$('receiptAccount').value=account;
    if(best.conflict){
     $('receiptTotal').value='';updateTotals();
     status('Hasil pembacaan berbeda: '+best.amounts.map(rupiah).join(' / ')+'. Isi total yang benar berdasarkan foto.',true);
    }else if(best.parsed.total&&best.confidence<82)status('Total terdeteksi, tetapi kualitas pembacaan belum tinggi. Periksa angka pada foto sebelum simpan.',true);
   }
  }catch(e){if(v===generation){if(!refine)fillReview('');else $('receiptReview').hidden=false;status((e.message||'OCR belum berhasil.')+' Gunakan Perbaiki hasil scan atau isi manual.',true)}}
  finally{if(localWorker){try{await localWorker.terminate()}catch{}}if(v===generation){worker=null;scanning=false;$('receiptProgress').hidden=true;$('receiptScanActions').hidden=false;$('receiptFixActions').hidden=!photo;}}
 }
 async function scan(file){
  if(!file||saving||retry)return;
  reset();const v=++generation;beginOcr();status('Menyiapkan foto…');
  try{
   const blob=await compressPhoto(file,3400);if(v!==generation)return;
   photo=blob;preview=await dataURL(blob);if(v!==generation)return;
   $('receiptPreview').src=preview;$('receiptPreview').hidden=false;
   await recognize(blob,v);
  }catch(e){if(v===generation){status((e.message||'Foto belum terbaca.')+' Gunakan Kamera langsung atau File Saya.',true);$('receiptReview').hidden=true;scanning=false;$('receiptProgress').hidden=true;$('receiptScanActions').hidden=false;}}
 }
 $('receiptRescan').onclick=async()=>{
  if(!cropping||scanning||saving||retry)return;
  if(rect.w<.025||rect.h<.025){status('Kotak terlalu kecil, atur ulang area nota.',true);return;}
  const v=++generation;scanning=true;$('receiptRescan').disabled=true;status('Memperjelas foto…');
  try{
   const blob=await prepareReceiptCrop($('receiptCropImage'),rect,$('receiptEnhance').checked);
   if(v!==generation)return;
   const selected={...rect},enhance=$('receiptEnhance').checked;leaveCrop();beginOcr();await recognize(blob,v,true,selected,enhance);
  }catch(e){if(v===generation){scanning=false;status(e.message||'Foto belum dapat diproses.',true)}}
  finally{$('receiptRescan').disabled=false;}
 };
 function collect(){
  const date=$('receiptDate').value,total=receiptMoney($('receiptTotal').value),account=$('receiptAccount').value.trim(),merchant=$('receiptMerchant').value.trim();
  if(!validDate(date)||!total)throw new Error('Tanggal dan total nota wajib benar.');
  let entries;
  if(mode==='nota')entries=[{amount:total,category:$('receiptSingleCategory')?.value,subcategory:$('receiptSingleSubcategory')?.value||'',detail:$('receiptDetail').value.trim()}];
  else{
   if(!items.length||items.length>50)throw new Error('Masukkan 1–50 barang.');
   if(items.some(i=>!i.name.trim()||!i.amount))throw new Error('Lengkapi nama dan nominal setiap barang.');
   if(items.reduce((a,b)=>a+b.amount,0)!==total)throw new Error('Total barang harus sesuai dengan total nota. Koreksi harga atau tambahkan biaya/diskon pada pembagian barang.');
   entries=items.map(i=>({amount:i.amount,category:i.category,subcategory:i.subcategory||'',detail:merchant?i.name+' · '+merchant:i.name}));
  }
  if(entries.some(i=>!categories().includes(i.category)))throw new Error('Pilih kategori dari Referensi Data untuk setiap transaksi.');
  const rows=entries.map(i=>({id:crypto.randomUUID(),values:rowValues({...i,date,account}),...(i.subcategory?{subcategory:i.subcategory}:{})}));
  if(photo&&$('receiptAttach').checked&&!photoReady())throw new Error('Drive belum siap. Coba lagi atau hapus pilihan lampiran.');
  const photoId=photo&&$('receiptAttach').checked?crypto.randomUUID():null;
  return {payload:{id:crypto.randomUUID(),rows,photoId},blob:photoId?photo:null,preview:photoId?preview:null};
 }
 function lockReview(value){$('receiptReview').querySelectorAll('input,select,textarea,button').forEach(x=>{if(x.id!=='receiptSubmit')x.disabled=value});$('receiptScanActions').hidden=value;$('receiptFixActions').hidden=value||!photo;$('closeReceipt').disabled=value;syncPickers();}
 async function submit(){
  if(saving||scanning)return;
  let job=retry;try{job ||=collect()}catch(e){status(e.message,true);return}
  saving=true;retry=job;lockReview(true);$('receiptSubmit').disabled=true;status('Menyimpan nota…');
  try{await save(job);retry=null;dialog.close();reset()}
  catch(e){if(e.status===400){retry=null;lockReview(false);updatePhotoOption()}status(e.message||'Penyimpanan belum terkonfirmasi. Coba lagi dengan nota yang sama.',true)}
  finally{saving=false;$('receiptSubmit').disabled=false;if(retry) $('receiptSubmit').textContent='Coba simpan lagi';}
 }
 function close(){if(saving||retry){status('Selesaikan konfirmasi penyimpanan terlebih dahulu.',true);return}if(cropping){cancelCrop();return}dialog.close();reset()}
 $('scanEntry').onclick=open;
 $('closeReceipt').onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 async function startCamera(){
  if(saving||retry||scanning||!dialog.open)return;
  reset();const session=++cameraVersion;$('receiptCameraBtn').disabled=true;
  status('Membuka kamera… Izinkan akses kamera jika diminta.');
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw new Error('Kamera langsung tidak tersedia.');
   const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160}}});
   if(session!==cameraVersion||!dialog.open){stream.getTracks().forEach(t=>t.stop());return;}
   camera=stream;video.srcObject=stream;video.hidden=false;$('receiptScanActions').hidden=true;$('receiptLiveActions').hidden=false;$('receiptCapture').disabled=true;
   await video.play();
   if(session!==cameraVersion)return;
   $('receiptCapture').disabled=false;status('Arahkan kamera ke nota, pastikan tulisan jelas, lalu ambil foto.');
  }catch(e){if(session!==cameraVersion)return;stopCamera();$('receiptScanActions').hidden=false;status('Kamera langsung belum tersedia. Izinkan kamera di HP/Chrome, atau gunakan kamera bawaan HP atau File Saya.',true);}
 }
 async function captureCamera(){
  if(!camera||!video.videoWidth||!video.videoHeight){status('Tunggu kamera siap.',true);return;}
  const session=cameraVersion;$('receiptCapture').disabled=true;
  try{
   const canvas=document.createElement('canvas'),ratio=Math.min(1,3400/Math.max(video.videoWidth,video.videoHeight));
   canvas.width=Math.max(1,Math.round(video.videoWidth*ratio));canvas.height=Math.max(1,Math.round(video.videoHeight*ratio));
   const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Kamera belum siap.');
   ctx.drawImage(video,0,0,canvas.width,canvas.height);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
   if(session!==cameraVersion||!dialog.open)return;
   if(!blob)throw Error('Foto belum bisa diambil.');
   stopCamera();await scan(blob);
  }catch(e){if(session===cameraVersion){$('receiptCapture').disabled=false;status(e.message||'Foto gagal diambil. Coba lagi.',true)}}
 }
 $('receiptCameraBtn').onclick=startCamera;$('receiptCapture').onclick=captureCamera;
 $('receiptCancelCamera').onclick=()=>{stopCamera();$('receiptScanActions').hidden=false;status('Ambil foto yang jelas dan tidak terpotong.')};
 $('receiptNativeCamera').onclick=()=>$('receiptCamera').click();
 $('receiptGalleryBtn').onclick=()=>$('receiptGallery').click();$('receiptFilesBtn').onclick=()=>$('receiptFile').click();
 dialog.addEventListener('close',stopCamera);

 for(const id of ['receiptCamera','receiptGallery','receiptFile'])$(id).onchange=async()=>{const input=$(id);try{await scan(input.files?.[0])}finally{input.value=''}};
 $('receiptPerNota').onclick=()=>setMode('nota');$('receiptPerBarang').onclick=()=>setMode('barang');
 $('receiptTotal').oninput=updateTotals;$('receiptAddItem').onclick=()=>{if(items.length<50){items.push({name:'',amount:null,category:''});renderItems()}};
 $('receiptUseText').onclick=()=>fillReview($('receiptText').value);
 $('receiptSubmit').onclick=submit;
 reset();
 return {close,reset:()=>{if(dialog.open)dialog.close();reset()},open:()=>dialog.open,pending:()=>saving||!!retry};
}
