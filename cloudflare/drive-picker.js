// Executed only on the admin-only isolated Drive picker setup page.
const button=document.getElementById('chooseFolder'),status=document.getElementById('pickerStatus');
async function post(path,body){
 const res=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});
 const d=await res.json();if(!res.ok)throw new Error(d.error||'Tidak dapat menghubungkan Drive.');return d
}
button.onclick=async()=>{
 button.disabled=true;status.textContent='Memuat Google Picker…';
 try{
  if(!window.gapi)throw new Error('Google Picker belum dapat dimuat. Coba lagi.');
  const config=await post('/api/attachments/picker');
  await new Promise((resolve,reject)=>gapi.load('picker',{callback:resolve,onerror:reject,timeout:15000,ontimeout:reject}));
  const view=new google.picker.DocsView(google.picker.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes('application/vnd.google-apps.folder');
  const picker=new google.picker.PickerBuilder().addView(view).setOAuthToken(config.accessToken).setDeveloperKey(config.developerKey).setAppId(config.appId).setOrigin(location.origin).setLocale('id').setMaxItems(1).setCallback(async data=>{
   if(data.action===google.picker.Action.CANCEL){button.disabled=false;status.textContent='Pemilihan dibatalkan.';return}
   if(data.action!==google.picker.Action.PICKED)return;
   try{await post('/api/attachments/folder',{id:data.docs?.[0]?.id});location.replace('/?drive_result=ready')}
   catch(e){status.textContent=e.message;button.disabled=false}
  }).build();picker.setVisible(true);status.textContent='Pilih folder Lampiran CatKeu.';
 }catch(e){status.textContent=e.message||'Google Picker belum tersedia.';button.disabled=false}
};
