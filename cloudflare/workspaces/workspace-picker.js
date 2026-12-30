const $=id=>document.getElementById(id);
const message=text=>{$('pickerStatus').textContent=text};
let selection=null;
async function api(path,body={}){
 const r=await fetch('/workspace/'+path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Permintaan belum berhasil.');return data;
}
function linkId(link){
 if(!link)return '';
 const u=new URL(link);
 const id=u.pathname.match(/^\/spreadsheets\/d\/([\w-]+)(?:\/|$)/)?.[1];
 if(u.origin!=='https://docs.google.com'||!id)throw Error('Tautan Google Sheets tidak valid.');
 return id;
}
$('sheetLink').addEventListener('input',()=>{selection=null;$('sheetPlan').hidden=true});
$('pickSheet').addEventListener('click',async()=>{
 selection=null;$('sheetPlan').hidden=true;$('pickSheet').disabled=true;
 try{
  const link=$('sheetLink').value.trim(),expected=linkId(link);
  message('Membuka Google Drive…');
  const config=await api('picker-config');
  await new Promise((resolve,reject)=>{if(!globalThis.gapi)return reject(Error('Google Picker gagal dimuat.'));gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Google Picker gagal dimuat.')),timeout:15000,ontimeout:()=>reject(Error('Google Picker belum merespons.'))})});
  const view=new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setMimeTypes('application/vnd.google-apps.spreadsheet');
  const picker=new google.picker.PickerBuilder().addView(view).setOAuthToken(config.accessToken).setDeveloperKey(config.developerKey).setAppId(config.appId).setOrigin(location.origin).setCallback(async data=>{
   if(data.action===google.picker.Action.CANCEL){message('Pemilihan dibatalkan.');return}
   if(data.action!==google.picker.Action.PICKED)return;
   try{
    const id=data.docs?.[0]?.id;
    if(!id||expected&&expected!==id)throw Error('Pilih file yang sama dengan tautan.');
    message('Memeriksa format dan kepemilikan…');
    const plan=await api('validate-sheet',{id,link});
    selection={id,link,fingerprint:plan.fingerprint};
    $('sheetTitle').textContent=plan.title;
    $('sheetDetails').textContent=plan.mode==='empty'?'File kosong. CatKeu akan menyiapkan tabel transaksi.':plan.count+' transaksi ditemukan. Nilai transaksi lama dipertahankan.'+(plan.missing?' '+plan.missing+' Transaction ID kosong akan diisi.':'');
    $('sheetPlan').hidden=false;message('File kompatibel. Konfirmasi hanya saat spreadsheet tidak sedang diedit.');
   }catch(e){message(e.message)}
  }).build();
  picker.setVisible(true);message('Pilih spreadsheet milik Anda.');
 }catch(e){message(e.message)}finally{$('pickSheet').disabled=false}
});
$('confirmSheet').addEventListener('click',async()=>{
 if(!selection)return;
 $('confirmSheet').disabled=true;$('pickSheet').disabled=true;$('sheetLink').disabled=true;
 try{message('Menghubungkan spreadsheet…');await api('attach-sheet',{...selection,confirmed:true});location.assign('/')}
 catch(e){message(e.message+' Pilih dan periksa kembali file yang sama.');$('sheetPlan').hidden=true;selection=null}
 finally{$('confirmSheet').disabled=false;$('pickSheet').disabled=false;$('sheetLink').disabled=false}
});
