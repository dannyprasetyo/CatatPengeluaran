import {privacyNotice} from './privacy.mjs';
import {protectSheet,checkLink} from './existing-sheet.mjs';
import {reserveWorkspace,completeWorkspace,resolveWorkspace,initRegistry,workspaceSource,claimExistingSheet} from './registry.mjs';
import {random,digest,tokenRequest,userInfo,requireIdentity,DRIVE_SCOPE,failure,encodeIdentity} from './security.mjs';
export {WorkspaceTenant} from './tenant.mjs';
const SESSION='__Host-catkeu_workspace_session',FLOW='__Host-catkeu_workspace_oauth';
const AGE=90*86400,UUID=/^[0-9a-f-]{36}$/i,NONCE=/^[\w-]{43}$/;
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const cookie=(name,value,age)=>name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const getCookie=(req,name)=>req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
const redirect=(path,cookies=[])=>{const h=new Headers({location:path,'cache-control':'no-store','referrer-policy':'no-referrer'});for(const c of cookies)h.append('set-cookie',c);return new Response(null,{status:303,headers:h})};
const escape=s=>String(s??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const schemas=new WeakSet();
async function dbFor(env){
 // This entry point is exclusively for a new, independent test Worker.
 if(env.WORKSPACE_PREVIEW!=='1'||env.DB||env.WRITER||env.SPREADSHEET_ID||env.GOOGLE_SERVICE_ACCOUNT_JSON||env.GOOGLE_DRIVE_FOLDER_ID||!env.WORKSPACE_TENANTS||!env.WORKSPACE_ENCRYPTION_KEY||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)throw failure(503,'Konfigurasi preview harus terpisah dari produksi.');
 const db=await initRegistry(env);
 if(!schemas.has(db)){
  await db.batch([
   db.prepare('CREATE TABLE IF NOT EXISTS workspace_sessions (id TEXT PRIMARY KEY, subject TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, workspace_id TEXT, expires_at INTEGER NOT NULL)'),
   db.prepare('CREATE TABLE IF NOT EXISTS workspace_delete_challenges (session_id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, expires_at INTEGER NOT NULL)'),
   db.prepare('CREATE TABLE IF NOT EXISTS workspace_invites (workspace_id TEXT NOT NULL, email TEXT NOT NULL, PRIMARY KEY(workspace_id,email))'),
  ]);schemas.add(db);
 }
 return db;
}
const identity=s=>requireIdentity({sub:s.subject,email:s.email,name:s.name,email_verified:true});
async function auth(req,db){
 const nonce=getCookie(req,SESSION);
 if(!NONCE.test(nonce))throw failure(401,'Masuk dengan Google terlebih dahulu.');
 const row=await db.prepare('SELECT * FROM workspace_sessions WHERE id=?').bind(await digest(nonce)).first();
 if(!row||row.expires_at<=Date.now())throw failure(401,'Sesi telah berakhir.');
 return row;
}
const ownerWorkspace=(db,s)=>db.prepare('SELECT w.*, EXISTS(SELECT 1 FROM workspace_closing WHERE workspace_id=w.id) AS closing FROM workspace_registry w WHERE owner_sub=?').bind(s.subject).first();
function tenant(env,id){
 if(!UUID.test(id||''))throw failure(404,'Workspace tidak ditemukan.');
 return env.WORKSPACE_TENANTS.get(env.WORKSPACE_TENANTS.idFromName(id));
}
async function membership(env,id,s){
 const r=await tenant(env,id).fetch(new Request('https://workspace.internal/membership',{headers:{'x-catkeu-internal-identity':encodeIdentity(identity(s))}}));
 if(!r.ok)return null;return r.json();
}
async function canSelect(env,db,id,s){
 const w=await db.prepare("SELECT id,name,owner_sub FROM workspace_registry WHERE id=? AND state='ready' AND NOT EXISTS(SELECT 1 FROM workspace_closing WHERE workspace_id=workspace_registry.id)").bind(id).first();
 if(!w)return null;
 if(w.owner_sub!==s.subject&&!await db.prepare('SELECT workspace_id FROM workspace_invites WHERE workspace_id=? AND email=?').bind(id,s.email).first())return null;
 const access=await membership(env,id,s);
 return access?{...w,role:access.role}:null;
}
async function select(db,s,id){await db.prepare("UPDATE workspace_sessions SET workspace_id=? WHERE id=? AND EXISTS(SELECT 1 FROM workspace_registry WHERE id=? AND state='ready' AND NOT EXISTS(SELECT 1 FROM workspace_closing WHERE workspace_id=workspace_registry.id))").bind(id,s.id,id).run()}
function oauth(env,mode,s=null,workspaceId=''){
 const state=random(),verifier=random();
 return digest(verifier).then(challenge=>{
  const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:env.APP_ORIGIN+'/auth/callback',response_type:'code',scope:'openid email profile'+(mode==='setup'?' '+DRIVE_SCOPE:''),state,code_challenge:challenge,code_challenge_method:'S256',prompt:mode==='setup'?'consent select_account':'select_account',...(mode==='setup'?{access_type:'offline',login_hint:s.email}: {})});
  return redirect(u.href,[cookie(FLOW,[state,verifier,mode,s?.id||'-',workspaceId||'-'].join('.'),600)])
 });
}
async function callback(req,env,db,url){
 const clear=cookie(FLOW,'',0),[state,verifier,mode,sid,id]=getCookie(req,FLOW).split('.');
 if(!NONCE.test(state||'')||!NONCE.test(verifier||'')||url.searchParams.get('state')!==state||!url.searchParams.get('code')||url.searchParams.has('error')||!['login','setup','delete'].includes(mode))return redirect('/workspace?error=cancelled',[clear]);
 try{
  const current=mode!=='login'?await auth(req,db):null;
  if(current&&(sid!==current.id||!UUID.test(id)))throw failure(401,'Sesi pengaturan berubah.');
  const t=await tokenRequest(env,{code:url.searchParams.get('code'),code_verifier:verifier,redirect_uri:env.APP_ORIGIN+'/auth/callback',grant_type:'authorization_code'});
  const who=await userInfo(t.access_token);
  if(mode==='login'){
   const token=random(),key=await digest(token);
   await db.batch([db.prepare('DELETE FROM workspace_delete_challenges WHERE expires_at<=?').bind(Date.now()),db.prepare('DELETE FROM workspace_sessions WHERE expires_at<=?').bind(Date.now()),db.prepare('INSERT INTO workspace_sessions (id,subject,email,name,expires_at) VALUES (?,?,?,?,?)').bind(key,who.sub,who.email,who.name,Date.now()+AGE*1000)]);
   return redirect('/workspace',[clear,cookie(SESSION,token,AGE)]);
  }
  if(who.sub!==current.subject||who.email!==current.email)throw failure(403,'Pilih akun Google pemilik yang sama.');
  const w=await ownerWorkspace(db,current);if(!w||w.id!==id)throw failure(404,'Workspace tidak ditemukan.');
  if(mode==='delete'){
   await db.prepare('INSERT INTO workspace_delete_challenges (session_id,workspace_id,expires_at) VALUES (?,?,?) ON CONFLICT(session_id) DO UPDATE SET workspace_id=excluded.workspace_id,expires_at=excluded.expires_at').bind(current.id,id,Date.now()+5*60*1000).run();
   return redirect('/workspace/delete',[clear]);
  }
  if(w.closing)throw failure(409,'Workspace sedang ditutup.');
  const source=await workspaceSource(env,id),prepare=source==='existing'&&w.state==='pending';
  const resourceResponse=await tenant(env,id).fetch(new Request('https://workspace.internal/'+(prepare?'prepare-existing':'provision'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workspace:{id:w.id,name:w.name,owner_sub:w.owner_sub,source},identity:who,tokens:t})}));
  if(!resourceResponse.ok)return redirect('/workspace?error=provision',[clear]);
  if(prepare)return redirect('/workspace/picker',[clear]);
  const resources=await resourceResponse.json();
  await completeWorkspace(env,who,id,resources,{verifyResources:async candidate=>candidate.subject===who.sub&&candidate.spreadsheetId===resources.spreadsheetId&&candidate.folderId===resources.folderId});
  await resolveWorkspace(env,who,id);await select(db,current,id);
  return redirect('/',[clear]);
 }catch(e){return redirect('/workspace?error='+(e.status===403?'account':'provision'),[clear])}
}
const errorMessages={source:'Pilih salah satu sumber data terlebih dahulu.',cancelled:'Login atau izin dibatalkan. Coba kembali.',account:'Gunakan akun Google pemilik workspace yang sama.',provision:'Workspace belum dapat disiapkan atau Google belum mengonfirmasi file. Coba lanjutkan; aplikasi tidak membuat file duplikat secara otomatis.',denied:'Workspace tidak tersedia atau akses telah dicabut.'};
// Keep same-origin form POST Origin intact in Chromium; cross-origin referrers remain suppressed.
// OAuth redirects retain their separate no-referrer policy.
function page(content,picker=false){
 return new Response('<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Workspace CatKeu — Preview</title><link rel="stylesheet" href="/styles.css"><script src="/appearance.js"></script><body><main><section class="panel connect"><div class="brand"><img src="/icons/catkeu-launcher-192.png" width="42" height="42" alt=""><div><strong>CatKeu</strong><small>Preview workspace terpisah</small></div></div>'+content+'<footer style="margin-top:16px;text-align:center;font-size:.85rem"><a href="/workspace/privacy">Kebijakan privasi</a></footer></section></main></body></html>',{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'"+(picker?" https://apis.google.com https://www.gstatic.com; frame-src https://docs.google.com https://drive.google.com https://accounts.google.com https://*.googleusercontent.com; connect-src 'self' https://*.googleapis.com https://*.google.com":"")+"; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'referrer-policy':picker?'strict-origin-when-cross-origin':'same-origin','x-content-type-options':'nosniff'}});
}
async function workspacePage(req,env,db,url){
 let s;try{s=await auth(req,db)}catch{return page('<h1>CatKeu — catatan pengeluaran</h1><p>Catat, kelompokkan dan pantau pengeluaran dari HP. Hubungkan Google Sheets milik sendiri atau buat yang baru, dengan data workspace terpisah. Login tidak membuat spreadsheet atau folder.</p><a class="primary" href="/auth/login">Masuk dengan Google</a>')}
 const own=await ownerWorkspace(db,s),invites=(await db.prepare('SELECT workspace_id FROM workspace_invites WHERE email=?').bind(s.email).all()).results;
 const candidates=[...new Set([...(own?.state==='ready'?[own.id]:[]),...invites.map(i=>i.workspace_id)])],available=[];
 for(const id of candidates){const w=await canSelect(env,db,id,s);if(w)available.push(w)}
 const choices=available.map(w=>'<form method="post" action="/workspace/select"><input type="hidden" name="id" value="'+escape(w.id)+'"><button class="secondary" type="submit">'+escape(w.name)+' · '+(w.role==='admin'?'Pemilik':'Anggota')+'</button></form>').join('');
 const message=errorMessages[url.searchParams.get('error')];
 return page('<h1>Workspace</h1><p>'+escape(s.name)+' · '+escape(s.email)+'</p>'+(message?'<p role="alert">'+escape(message)+'</p>':'')+choices+(own?.closing?'<p role="alert">Workspace sedang dalam penghapusan. Lanjutkan dari menu di bawah.</p>':own?'<a class="primary" href="/auth/workspace/setup">'+(own.state==='pending'?'Lanjutkan pembuatan workspace':'Hubungkan ulang Drive pribadi')+'</a>':'<form method="post" action="/workspace/create"><label>Nama workspace<input name="name" maxlength="80" required placeholder="Keuangan pribadi"></label><fieldset style="border:0;padding:0;margin:12px 0;min-width:0"><legend style="font-weight:700;margin-bottom:8px">Pilih sumber data</legend><label style="display:flex;align-items:center;gap:12px;border:1px solid currentColor;border-radius:12px;padding:12px;margin-bottom:8px"><input style="width:20px;height:20px;flex:none;margin:0" type="radio" name="source" value="new" required><span><strong>Buat spreadsheet baru</strong><small style="display:block">CatKeu menyiapkan file di Drive Anda setelah Anda memberi izin.</small></span></label><label style="display:flex;align-items:center;gap:12px;border:1px solid currentColor;border-radius:12px;padding:12px"><input style="width:20px;height:20px;flex:none;margin:0" type="radio" name="source" value="existing" required><span><strong>Hubungkan spreadsheet sendiri</strong><small style="display:block">Pilih Google Sheets kosong atau berformat CatKeu melalui Google Picker.</small></span></label></fieldset><p class="micro">Tidak ada file dibuat saat login. Folder lampiran disiapkan setelah proses penghubungan dikonfirmasi.</p><button class="primary" type="submit">Lanjutkan</button></form>')+(own?'<a class="danger-outline" href="/workspace/delete">Hapus workspace pribadi</a>':'')+'<form method="post" action="/workspace/logout"><button class="danger-outline" type="submit">Keluar</button></form>');
}
// The delete flow is owner-only, bound to a fresh Google identity check and
// a single-use session challenge. Never accepts a tenant identifier as authority.
async function deletePage(req,db){
 const s=await auth(req,db),w=await ownerWorkspace(db,s);
 if(!w)return redirect('/workspace');
 const proof=await db.prepare('SELECT * FROM workspace_delete_challenges WHERE session_id=? AND workspace_id=? AND expires_at>?').bind(s.id,w.id,Date.now()).first();
 return page('<h1>Hapus workspace pribadi</h1><p><strong>'+escape(w.name)+'</strong></p><p>Transaksi dan foto yang sudah tersimpan di Google Drive tetap ada. Salinan server, pengaturan kategori, hubungan lampiran, anggota, dan koneksi Google workspace ini akan dihapus. Tindakan ini tidak dapat dibatalkan. Workspace lain tidak dihapus.</p><p>Selesaikan penyimpanan, unggah foto, sinkronisasi dan konflik sebelum melanjutkan. Anda akan keluar dari semua sesi CatKeu Multi-Workspace.</p>'+(proof?'<form method="post" action="/workspace/delete"><input type="hidden" name="id" value="'+escape(w.id)+'"><label>Ketik HAPUS untuk konfirmasi<input name="confirm" required pattern="HAPUS" autocomplete="off" placeholder="HAPUS"></label><button type="submit" class="danger-outline">Hapus data server workspace</button></form>':'<a class="primary" href="/auth/workspace/delete">Verifikasi akun Google</a>')+'<a class="secondary" href="/workspace">Kembali</a>');
}
async function deleteWorkspace(req,env,db,s){
 const w=await ownerWorkspace(db,s),form=await req.formData();
 if(!w||form.get('id')!==w.id||form.get('confirm')!=='HAPUS')throw failure(400,'Konfirmasi workspace tidak valid.');
 const proof=await db.prepare('DELETE FROM workspace_delete_challenges WHERE session_id=? AND workspace_id=? AND expires_at>? RETURNING session_id').bind(s.id,w.id,Date.now()).first();
 if(!proof)return redirect('/workspace/delete');
 const attempt=random(),now=Date.now();
 // A second verified request cannot reuse an active deletion attempt.
 // An interrupted attempt can be reclaimed after ten minutes, still closed.
 await db.prepare('INSERT INTO workspace_closing (workspace_id,attempt,started_at) SELECT id,?,? FROM workspace_registry WHERE id=? AND owner_sub=? ON CONFLICT(workspace_id) DO UPDATE SET attempt=excluded.attempt,started_at=excluded.started_at WHERE workspace_closing.started_at<=?').bind(attempt,now,w.id,s.subject,now-600000).run();
 const lock=await db.prepare('SELECT attempt FROM workspace_closing WHERE workspace_id=?').bind(w.id).first();
 if(lock?.attempt!==attempt)return page('<h1>Penghapusan sedang diproses</h1><p>Jika proses terputus, coba lagi setelah 10 menit. Workspace tetap terkunci sampai penghapusan selesai.</p><a class="secondary" href="/workspace">Kembali</a>');
 const r=await tenant(env,w.id).fetch(new Request('https://workspace.internal/purge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:w.id,attempt:lock.attempt,identity:identity(s)})}));
 const result=await r.json();
 // Only an explicit pre-erasure block allows unlocking. Unknown failure
 // remains fail-closed; the owner can retry the verified deletion.
 if(r.status===409&&result.blocked===true){
  await db.prepare('DELETE FROM workspace_closing WHERE workspace_id=? AND attempt=?').bind(w.id,lock.attempt).run();
  return page('<h1>Penghapusan belum dilakukan</h1><p>'+escape(result.error)+'</p><a class="secondary" href="/workspace">Kembali dan sinkronkan</a>');
 }
 if(!r.ok||result.purged!==true)throw failure(503,'Penghapusan belum selesai. Buka workspace dan verifikasi untuk mencoba ulang.');
 // Every cleanup query is bound to the active attempt, in one atomic batch.
 const active=' AND EXISTS(SELECT 1 FROM workspace_closing WHERE workspace_id=? AND attempt=?)';
 const bound=(sql,...args)=>db.prepare(sql+active).bind(...args,w.id,attempt);
 const cleanup=await db.batch([
  bound('DELETE FROM workspace_delete_challenges WHERE (workspace_id=? OR session_id IN (SELECT id FROM workspace_sessions WHERE subject=?))',w.id,s.subject),
  bound('DELETE FROM workspace_invites WHERE workspace_id=?',w.id),
  bound('DELETE FROM workspace_members WHERE workspace_id=?',w.id),
  bound('DELETE FROM workspace_setup_choices WHERE workspace_id=?',w.id),
  bound('UPDATE workspace_sessions SET workspace_id=NULL WHERE workspace_id=?',w.id),
  bound('DELETE FROM workspace_sessions WHERE subject=?',s.subject),
  bound('DELETE FROM workspace_registry WHERE id=? AND owner_sub=?',w.id,s.subject),
  db.prepare('DELETE FROM workspace_closing WHERE workspace_id=? AND attempt=?').bind(w.id,attempt)
 ]);
 if(cleanup.at(-1)?.meta?.changes!==1)throw failure(409,'Status penghapusan berubah. Periksa kembali workspace.');
 const response=page('<h1>Workspace telah dihapus</h1><p>Data server workspace dan koneksi lokal sudah dihapus. Spreadsheet dan foto yang ada di Google Drive tidak dihapus. Anda dapat mencabut izin CatKeu di <a href="https://myaccount.google.com/connections">akun Google</a>. Jika Anda login kembali, pilihan pembuatan workspace akan tersedia.</p><a class="secondary" href="/workspace">Kembali ke CatKeu</a>');
 response.headers.append('set-cookie',cookie(SESSION,'',0));response.headers.append('set-cookie',cookie(FLOW,'',0));return response;
}
async function gateway(req,env){
 const url=new URL(req.url),path=url.pathname;
 try{
  if(url.origin!==env.APP_ORIGIN||!url.origin.startsWith('https://'))throw failure(403,'Origin tidak valid.');
  if(path==='/workspace/privacy'&&req.method==='GET')return page(privacyNotice(env.WORKSPACE_SUPPORT_EMAIL,escape));
  const db=await dbFor(env);
  if(!['GET','HEAD'].includes(req.method)&&req.headers.get('origin')!==url.origin)throw failure(403,'Permintaan lintas situs ditolak.');
  if(path==='/auth/login'&&req.method==='GET')return oauth(env,'login');
  if(path==='/auth/callback'&&req.method==='GET')return callback(req,env,db,url);
  if(path==='/workspace'&&req.method==='GET')return workspacePage(req,env,db,url);
  if(path==='/workspace/delete'&&req.method==='GET')return await deletePage(req,db);
  if(path==='/auth/workspace/delete'&&req.method==='GET'){
   const s=await auth(req,db),w=await ownerWorkspace(db,s);
   if(!w)throw failure(404,'Workspace pribadi tidak ditemukan.');
   return oauth(env,'delete',s,w.id);
  }
  if(['/auth/logout','/workspace/logout'].includes(path)&&req.method==='POST'){
   try{const s=await auth(req,db);await db.batch([db.prepare('DELETE FROM workspace_delete_challenges WHERE session_id=?').bind(s.id),db.prepare('DELETE FROM workspace_sessions WHERE id=?').bind(s.id)])}catch{}
   return path.startsWith('/workspace')?redirect('/workspace',[cookie(SESSION,'',0)]):Response.json({ok:true},{headers:{'set-cookie':cookie(SESSION,'',0),'cache-control':'no-store'}});
  }
  if(path==='/workspace/picker'&&req.method==='GET'){
   const s=await auth(req,db),w=await ownerWorkspace(db,s);
   if(!w||w.closing||w.state!=='pending'||await workspaceSource(env,w.id)!=='existing')return redirect('/workspace');
   if(!env.GOOGLE_PICKER_API_KEY)return page('<h1>Hubungkan spreadsheet</h1><p>Google Picker belum dikonfigurasi oleh pengelola preview. Belum ada spreadsheet yang diubah.</p><a class="secondary" href="/workspace">Kembali</a>');
   return page('<h1>Hubungkan spreadsheet</h1><p>Pilih Google Sheets milik Anda. Tautan saja tidak memberikan izin akses.</p><label>Tautan Google Sheets (opsional)<input id="sheetLink" type="url" placeholder="https://docs.google.com/spreadsheets/d/..."></label><button id="pickSheet" class="primary">Pilih dari Google Drive</button><p id="pickerStatus" role="status" aria-live="polite"></p><section id="sheetPlan" hidden><h2 id="sheetTitle"></h2><p id="sheetDetails"></p><button class="primary" id="confirmSheet">Hubungkan spreadsheet</button></section><a class="secondary" href="/workspace">Kembali</a><script src="https://apis.google.com/js/api.js"></script><script src="/workspace-picker.js"></script>',true);
  }
  if(path.startsWith('/workspace/')&&req.method==='POST'){
   const s=await auth(req,db);
   if(path==='/workspace/delete')return await deleteWorkspace(req,env,db,s);
   if(['/workspace/picker-config','/workspace/validate-sheet','/workspace/attach-sheet'].includes(path)){
    const w=await ownerWorkspace(db,s);
    if(!w||w.closing||w.state!=='pending'||await workspaceSource(env,w.id)!=='existing')throw failure(403,'Pengaturan spreadsheet tidak tersedia.');
    if(!env.GOOGLE_PICKER_API_KEY)throw failure(503,'Google Picker belum dikonfigurasi.');
    const body=await req.json(),who=identity(s),route=path.slice('/workspace'.length);
    const internal=async (p,data)=>{
     const r=await tenant(env,w.id).fetch(new Request('https://workspace.internal'+p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...data,identity:who})}));
     const result=await r.json();if(!r.ok)throw failure(r.status,result.error||'Google belum mengonfirmasi akses.');return result;
    };
    if(route==='/picker-config'){
     const appId=String(env.GOOGLE_CLIENT_ID).match(/^([0-9]+)-/)?.[1];
     if(!appId)throw failure(503,'Nomor project Google belum valid.');
     return json({...await internal(route,{}),developerKey:String(env.GOOGLE_PICKER_API_KEY).trim(),appId});
    }
    const {id,link,fingerprint}=body;
    await protectSheet(id,env);checkLink(link,id);
    if(w.spreadsheet_id&&w.spreadsheet_id!==id)throw failure(409,'File sudah dikunci untuk workspace ini.');
    if(route==='/validate-sheet')return json(await internal(route,{id}));
    if(body.confirmed!==true||!NONCE.test(fingerprint||''))throw failure(400,'Konfirmasi spreadsheet diperlukan.');
    const plan=await internal('/validate-sheet',{id});
    if(plan.fingerprint!==fingerprint)throw failure(409,'Spreadsheet berubah. Periksa ulang sebelum menghubungkan.');
    await claimExistingSheet(env,who,w.id,id);
    const resources=await internal(route,{id,fingerprint});
    await completeWorkspace(env,who,w.id,resources,{verifyResources:async r=>r.subject===who.sub&&r.spreadsheetId===id&&r.folderId===resources.folderId});
    await resolveWorkspace(env,who,w.id);await select(db,s,w.id);
    return json({ok:true});
   }
   if(path==='/workspace/create'){
    const form=await req.formData();
    const source=form.get('source');
    if(form.getAll('source').length!==1||!['new','existing'].includes(source))return redirect('/workspace?error=source');
    const w=await reserveWorkspace(env,identity(s),form.get('name'),{isLegacyMember:async()=>false,source}); // preview is an independent ledger; never touches legacy allowlist.
    // A same-origin POST redirects to a rendered page, not directly to Google.
    // Chromium may block a cross-origin redirect under form-action 'self'.
    return redirect('/workspace');
   }
   if(path==='/workspace/authorize'){
    const w=await ownerWorkspace(db,s);if(!w)throw failure(404,'Workspace pribadi belum dibuat.');return redirect('/workspace');
   }
   if(path==='/workspace/select'){
    const form=await req.formData(),id=String(form.get('id')||'');
    if(!await canSelect(env,db,id,s))return redirect('/workspace?error=denied');await select(db,s,id);return redirect('/');
   }
   throw failure(404,'Rute tidak ditemukan.');
  }
  if(path==='/auth/workspace/setup'&&req.method==='GET'){
   const s=await auth(req,db),w=await ownerWorkspace(db,s);
   if(!w||w.closing)throw failure(404,'Workspace pribadi belum tersedia.');
   // Only authenticating the owner and issuing an OAuth challenge; no files
   // are created without same-account verification and explicit Drive consent.
   return oauth(env,'setup',s,w.id);
  }
  if(path==='/auth/drive/login'&&req.method==='GET'){
   const s=await auth(req,db),w=await ownerWorkspace(db,s);
   if(!w||w.closing||w.id!==s.workspace_id)throw failure(403,'Hanya pemilik yang dapat menghubungkan Drive.');return oauth(env,'setup',s,w.id);
  }
  if(path.startsWith('/api/')){
   const s=await auth(req,db);if(!s.workspace_id)throw failure(401,'Pilih atau buat workspace terlebih dahulu.');
   // A tab opened in another workspace must not be able to submit after a switch.
   if(req.headers.get('x-catkeu-workspace')!==s.workspace_id)throw failure(409,'Workspace telah berubah. Muat ulang aplikasi sebelum melanjutkan.');
   // No request header, body or query parameter can select a different tenant.
   const selected=await canSelect(env,db,s.workspace_id,s);if(!selected)throw failure(403,'Akses workspace ditolak.');
   const headers=new Headers(req.headers);headers.delete('cookie');headers.delete('authorization');headers.set('x-catkeu-internal-identity',encodeIdentity(identity(s)));
   const response=await tenant(env,s.workspace_id).fetch(new Request(req,{headers}));
   if(path==='/api/users'&&selected.role==='admin'&&response.ok){
    // The tenant performs the authorization and mutation. The registry is only
    // an invitation discovery index; the tenant checks actual membership on every API.
    const data=await response.clone().json(),users=(data.users||[]).filter(u=>u.role==='member'&&u.active===1);
    await db.batch([db.prepare('DELETE FROM workspace_invites WHERE workspace_id=?').bind(s.workspace_id),...users.map(u=>db.prepare('INSERT INTO workspace_invites (workspace_id,email) SELECT id,? FROM workspace_registry WHERE id=? AND NOT EXISTS(SELECT 1 FROM workspace_closing WHERE workspace_id=workspace_registry.id)').bind(u.email,s.workspace_id))]);
   }
   return response;
  }
  if(path.startsWith('/auth/')||path.startsWith('/workspace/')||path.startsWith('/__')||path.startsWith('/internal/'))throw failure(404,'Rute tidak ditemukan.');
  if(path==='/'||path==='/index.html'){
   let sess;try{sess=await auth(req,db)}catch{return redirect('/workspace')}
   if(!sess.workspace_id||!await canSelect(env,db,sess.workspace_id,sess))return redirect('/workspace');
   const asset=await env.ASSETS.fetch(req);if(!asset.ok)return asset;
   const html=await asset.text();if(!html.includes('</head>'))throw failure(503,'Shell preview tidak valid.');
   const h=new Headers(asset.headers);h.set('content-type','text/html; charset=utf-8');h.set('cache-control','no-store');h.delete('content-length');h.delete('etag');
   return new Response(html.replace('</head>','<meta name="catkeu-workspace" content="'+sess.workspace_id+'"></head>'),{headers:h});
  }
  return env.ASSETS.fetch(req);
 }catch(e){return json({error:e.status?e.message:'Preview sementara tidak tersedia.'},e.status>=400&&e.status<600?e.status:503)}
}
export default {fetch:gateway};
