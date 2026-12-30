import {saveImport} from './import-batch.mjs';
import {saveReceipt} from './receipts.mjs';
import {DRIVE_SCOPE,configured as driveConfigured,folderId,driveRecord,saveDriveAuth,confirmFolder,listAttachments,uploadAttachment,getAttachment,detachAttachment} from './attachments.mjs';
import {stageMeta,readStage,stageWrite,activateStage,synchronizeStage,resolveStage} from './staging.mjs';
import {initSubcategories,readSubcategories} from './subcategories.mjs';
import {isCategoryIcon,defaultSubcategoryIcon} from '../category-icons.js';
import {owner,enabled,initMembers,findMember,members,serviceToken} from './members.mjs';
import {Sheets} from '../sheets.js';
import {dateFrom,rowValues} from '../model.js';

const SCOPE='https://www.googleapis.com/auth/spreadsheets';
const COOKIE='__Host-catat_session', FLOW='__Host-catat_oauth';
const TTL=90*86400, AUTH_TTL=600;
const enc=new TextEncoder(),dec=new TextDecoder();
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
const redirect=(location,cookies=[])=>{const headers=new Headers({'location':location,'cache-control':'no-store','referrer-policy':'no-referrer'});for(const c of cookies)headers.append('set-cookie',c);return new Response(null,{status:303,headers})};
const cookie=(name,value,age)=>name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const getCookie=(req,name)=>req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const digest=async s=>b64(await crypto.subtle.digest('SHA-256',enc.encode(s)));
class HttpError extends Error {constructor(status,message){super(message);this.status=status}}
const bad=(status,message)=>{throw new HttpError(status,message)};
const configuration=env=>['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','OWNER_EMAIL','SPREADSHEET_ID','APP_ORIGIN'].every(k=>typeof env[k]==='string'&&env[k].trim())&&env.DB;
const oauthError=(origin,code)=>redirect(origin+'/?auth_error='+encodeURIComponent(code),[cookie(FLOW,'',0)]);
async function key(env){
 if(env.SESSION_ENCRYPTION_KEY){const raw=unb64(env.SESSION_ENCRYPTION_KEY.trim());if(raw.length!==32)bad(503,'Konfigurasi kunci sesi belum valid.');return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt'])}
 // Optional dedicated key is preferred; otherwise derive a separate AES key from the server-only Google client secret.
 if(env.GOOGLE_CLIENT_SECRET.length<20)bad(503,'Client Secret Google tidak valid.');
 const material=await crypto.subtle.importKey('raw',enc.encode(env.GOOGLE_CLIENT_SECRET),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('Catat session encryption v1'),info:enc.encode(env.APP_ORIGIN)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function seal(env,token,sessionId){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(sessionId)},await key(env),enc.encode(token));return b64(iv)+'.'+b64(cipher)}
async function unseal(env,value,sessionId){const [iv,cipher]=value.split('.');return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:enc.encode(sessionId)},await key(env),unb64(cipher)))}
async function tokenRequest(params){let r;try{r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params)})}catch{bad(502,'Google sedang tidak dapat dihubungi. Coba kembali.')}
const data=await r.json().catch(()=>({}));if(!r.ok){if(data.error==='invalid_grant')bad(401,'Izin Google telah berakhir. Masuk kembali.');bad(502,'Token Google tidak dapat diperbarui. Coba kembali.')}if(!data.access_token||!Number.isFinite(Number(data.expires_in))||Number(data.expires_in)<=0)bad(502,'Respons autentikasi Google tidak valid.');return data}
function credentials(env){return {client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET}}
async function login(req,env,origin){const state=random(),verifier=random(),challenge=await digest(verifier),multi=await enabled(env);
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:origin+'/auth/callback',response_type:'code',scope:multi?'openid email':'openid email '+SCOPE,access_type:'offline',prompt:multi?'select_account':'consent select_account',state,code_challenge:challenge,code_challenge_method:'S256'});
 return redirect(url.href,[cookie(FLOW,state+'.'+verifier,AUTH_TTL)])}
async function createTable(env){await env.DB.prepare('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, refresh_token TEXT NOT NULL, access_token TEXT NOT NULL, token_expires INTEGER NOT NULL, expires_at INTEGER NOT NULL)').run()}
async function callback(req,env,origin,url){
 const [state,verifier]=getCookie(req,FLOW).split('.');if(!state||!verifier||state!==url.searchParams.get('state')||!url.searchParams.get('code')||url.searchParams.has('error'))return oauthError(origin,'cancelled');
 try{
  const t=await tokenRequest({...credentials(env),code:url.searchParams.get('code'),code_verifier:verifier,redirect_uri:origin+'/auth/callback',grant_type:'authorization_code'});
  const who=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{authorization:'Bearer '+t.access_token}});
  if(!who.ok)return oauthError(origin,'identity');
  const user=await who.json();
  if(user.email_verified!==true||typeof user.email!=='string')return oauthError(origin,'owner');
  if(await enabled(env)){
   await createTable(env);
   const member=await findMember(env,user.email.toLowerCase());if(!member)return oauthError(origin,'owner');
   const sid=random(),id=await digest(sid),now=Date.now();
   await env.DB.batch([env.DB.prepare('DELETE FROM catkeu_identity WHERE expires_at<=?').bind(now),env.DB.prepare('INSERT INTO catkeu_identity (id,email,expires_at) VALUES (?,?,?)').bind(id,member.email,now+TTL*1000)]);
   return redirect(origin+'/',[cookie(FLOW,'',0),cookie(COOKIE,sid,TTL)]);
  }
  if(user.email.toLowerCase()!==owner(env).email)return oauthError(origin,'owner');
  if(!t.refresh_token||!String(t.scope||'').split(' ').includes(SCOPE))return oauthError(origin,'permission');
  // Confirm the intended spreadsheet and schema before creating the authenticated session.
  await new Sheets(env.SPREADSHEET_ID,t.access_token).inspect();
  await createTable(env);
  const sid=random(),id=await digest(sid),now=Date.now(),expires=now+TTL*1000;
  await env.DB.batch([
   env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
   env.DB.prepare('INSERT INTO sessions (id,refresh_token,access_token,token_expires,expires_at) VALUES (?,?,?,?,?)').bind(id,await seal(env,t.refresh_token,id),await seal(env,t.access_token,id),now+Number(t.expires_in)*1000,expires)
  ]);
  return redirect(origin+'/',[cookie(FLOW,'',0),cookie(COOKIE,sid,TTL)]);
 }catch(e){return oauthError(origin,e.status===403?'permission':e.status===401?'cancelled':'unavailable')}
}
async function session(req,env){
 if(typeof env.WORKSPACE_AUTH==='function')return env.WORKSPACE_AUTH();
 const sid=getCookie(req,COOKIE);if(!/^[A-Za-z0-9_-]{43}$/.test(sid))bad(401,'Masuk dengan Google terlebih dahulu.');
 const id=await digest(sid);
 let multi=false;
 if(env.GOOGLE_SERVICE_ACCOUNT_JSON){
  await initMembers(env);
  // One fresh lookup checks migration, session and membership; permission is never cached.
  const identity=await env.DB.prepare('SELECT i.email,i.expires_at,m.name,m.active FROM catkeu_multiuser u LEFT JOIN catkeu_identity i ON i.id=? LEFT JOIN catkeu_members m ON m.email=i.email WHERE u.id=1').bind(id).first();
  multi=!!identity;
  if(identity?.email){
   const admin=owner(env),user=identity.email===admin.email?admin:identity.active===1?{email:identity.email,name:identity.name,active:1,role:'member'}:null;
   if(!user||identity.expires_at<=Date.now())bad(401,'Akun tidak aktif atau sesi berakhir.');
   return {id,user,multi:true};
  }
 }
 const row=await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(id).first();
 if(!row||row.expires_at<=Date.now()){if(row)await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();bad(401,'Sesi berakhir. Masuk kembali.')}
 if(multi)return {id,user:owner(env),multi:true};
 if(row.token_expires>Date.now()+60000)return {id,user:owner(env),multi:false,token:await unseal(env,row.access_token,id)};
 let t;try{t=await tokenRequest({...credentials(env),refresh_token:await unseal(env,row.refresh_token,id),grant_type:'refresh_token'})}
 catch(e){if(e.status===401)await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();throw e}
 const refresh=t.refresh_token?await seal(env,t.refresh_token,id):row.refresh_token;
 await env.DB.prepare('UPDATE sessions SET refresh_token=?,access_token=?,token_expires=? WHERE id=?').bind(refresh,await seal(env,t.access_token,id),Date.now()+Number(t.expires_in)*1000,id).run();
 return {id,user:owner(env),multi:false,token:t.access_token}
}
async function logout(req,env){const sid=getCookie(req,COOKIE);if(/^[A-Za-z0-9_-]{43}$/.test(sid)){const id=await digest(sid);await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();if(await enabled(env))await env.DB.prepare('DELETE FROM catkeu_identity WHERE id=?').bind(id).run();}return json({ok:true},200,{'set-cookie':cookie(COOKIE,'',0)})}
async function body(req,max=32768){if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))bad(415,'Format permintaan tidak valid.');const text=await req.text();if(text.length>max)bad(413,'Data terlalu besar.');try{return JSON.parse(text)}catch{bad(400,'Permintaan tidak valid.')}}
const INITIAL_CATEGORIES=["Belanja Dapur","Elektronik & Gadget","Hiburan & Game","Hunian & Tagihan","Kantor","Kebutuhan Rumah Tangga","Kesehatan","Makan Utama","Makanan Ringan","Pakaian & Aksesori","Parkir","Pendidikan & Administrasi","Perawatan Diri","Perawatan Kendaraan","Perjalanan & Mudik","Pulsa & Internet","Transportasi"];
const categorySchema=new WeakSet(),iconSchema=new WeakSet();
async function initializeSchema(cache,db,fn){
 if(cache.has(db))return;await fn();cache.add(db);
}
async function readCategories(env){
 await initializeSchema(categorySchema,env.DB,async()=>{
  await env.DB.batch([
   env.DB.prepare('CREATE TABLE IF NOT EXISTS category_reference (id INTEGER PRIMARY KEY CHECK (id=1), names TEXT NOT NULL)'),
   env.DB.prepare('INSERT OR IGNORE INTO category_reference (id,names) VALUES (1,?)').bind(JSON.stringify(INITIAL_CATEGORIES))]);
 });
 const row=await env.DB.prepare('SELECT names FROM category_reference WHERE id=1').first();
 if(!row)bad(503,'Referensi kategori belum tersedia. Muat ulang aplikasi.');
 const names=JSON.parse(row.names);if(!Array.isArray(names)||!names.every(n=>typeof n==='string'))bad(503,'Referensi kategori tidak valid.');
 return {names,stored:row.names};
}
async function readCategoryIcons(env){
 await initializeSchema(iconSchema,env.DB,()=>env.DB.prepare('CREATE TABLE IF NOT EXISTS category_icons (name TEXT PRIMARY KEY COLLATE NOCASE, icon TEXT NOT NULL)').run());
 const {results}=await env.DB.prepare('SELECT name, icon FROM category_icons ORDER BY name').all();
 return results.filter(r=>typeof r.name==='string'&&isCategoryIcon(r.icon));
}
function categoryName(value){if(typeof value!=='string')bad(400,'Nama kategori tidak valid.');const name=value.trim();if(!name||name.length>100||/[\u0000-\u001f\u007f]/.test(name))bad(400,'Nama kategori tidak valid.');return name}
async function categories(req,env){
 const auth=await session(req,env);if(req.method!=='GET'&&auth.user.role!=='admin')bad(403,'Hanya admin dapat mengubah kategori.');
 const {names,stored}=await readCategories(env);
 if(req.method==='GET')return json({categories:names,categoryIcons:await readCategoryIcons(env)});
 const data=await body(req),name=categoryName(data?.name),index=names.findIndex(n=>n.toLowerCase()===name.toLowerCase());
 let next,iconName=name,rename=null;
 if((req.method==='PATCH'||req.method==='POST'&&data.icon!==undefined)&&!isCategoryIcon(data.icon))bad(400,'Pilih ikon dari daftar yang tersedia.');
 if(req.method==='POST'){if(index>=0)bad(409,'Kategori sudah tersedia.');if(names.length>=250)bad(400,'Maksimal 250 kategori.');next=[...names,name]}
 else if(req.method==='PATCH'){
  if(index<0||names[index]!==name)bad(409,'Kategori sudah berubah. Sinkronkan dan coba kembali.');
  iconName=categoryName(data.newName);
  if(names.some((n,i)=>i!==index&&n.toLowerCase()===iconName.toLowerCase()))bad(409,'Kategori sudah tersedia.');
  next=names.map((n,i)=>i===index?iconName:n);
 }
 else {if(index<0)bad(409,'Kategori sudah tidak tersedia.');next=names.filter((_,i)=>i!==index)}
 next.sort((a,b)=>a.localeCompare(b,'id'));
 const renaming=req.method==='PATCH'&&iconName!==name;
 let staged=false;
 if(renaming){
  try{
   staged=auth.multi&&!!await stageMeta(env);
   if(staged){
    // First import all external edits and settle existing pending/conflicting rows.
    const before=await synchronizeStage(env,{renameFrom:name});
    if(!before||before.staging.error||before.staging.pending||before.staging.conflicts)bad(409,before?.staging.error||'Sinkronisasi belum tuntas. Selesaikan pending atau konflik sebelum mengganti nama kategori.');
   }else{
    const s=new Sheets(env.SPREADSHEET_ID,auth.multi?await serviceToken(env):auth.token);
    if(auth.multi)s.useCreators();
    rename={count:await s.renameCategory(name,iconName),pending:false};
   }
  }catch(e){if(e instanceof HttpError)throw e;bad(e.status===409?409:503,e.status===409?e.message:'Spreadsheet belum dapat diperbarui. Periksa koneksi dan coba kembali.')}
 }
 const update=env.DB.prepare('UPDATE category_reference SET names=? WHERE id=1 AND names=?').bind(JSON.stringify(next),stored);
 // Store names in the original format and icon overrides in a separate table.
 // A deleted category keeps its historic icon for existing transactions.
 let result;
 if((req.method==='POST'||req.method==='PATCH')&&data.icon!==undefined){
  await readCategoryIcons(env);
  const writes=[update,env.DB.prepare('INSERT INTO category_icons (name,icon) SELECT ?,? WHERE EXISTS (SELECT 1 FROM category_reference WHERE id=1 AND names=?) ON CONFLICT(name) DO UPDATE SET icon=excluded.icon').bind(iconName,data.icon,JSON.stringify(next))];
  if(staged)writes.push(env.DB.prepare("UPDATE catkeu_stage_rows SET data=json_set(data,'$[1]',?),state='pending',error='',rev=rev+1 WHERE data IS NOT NULL AND json_extract(data,'$[1]')=? AND EXISTS (SELECT 1 FROM category_reference WHERE id=1 AND names=?)").bind(iconName,name,JSON.stringify(next)));
  if(renaming){await initSubcategories(env);writes.push(env.DB.prepare('UPDATE catkeu_subcategories SET category=? WHERE category=? AND EXISTS (SELECT 1 FROM category_reference WHERE id=1 AND names=?)').bind(iconName,name,JSON.stringify(next)))}
  const [changed,,renamed]=await env.DB.batch(writes);
  result=changed;
  if(staged)rename={count:renamed.meta?.changes??0,pending:true};
 }else if(req.method==='DELETE'){await initSubcategories(env);[result]=await env.DB.batch([update,env.DB.prepare('DELETE FROM catkeu_subcategories WHERE category=? AND EXISTS (SELECT 1 FROM category_reference WHERE id=1 AND names=?)').bind(names[index],JSON.stringify(next))]);}
 else result=await update.run();
 if(result.meta?.changes!==1)bad(409,'Referensi berubah. Sinkronkan dan coba kembali.');
 if(staged){
  // The rename is durable in D1 even if Google temporarily fails; hourly sync retries.
  try{const after=await synchronizeStage(env);rename.pending=!after||!!after.staging.error||!!after.staging.pending||!!after.staging.conflicts;}catch{}
 }
 return json({categories:next,categoryIcons:await readCategoryIcons(env),...(rename?{rename}:{})});
}
async function subcategories(req,env){
 const auth=await session(req,env);
 if(!auth.multi||!await stageMeta(env))bad(409,'Subkategori membutuhkan penyimpanan cepat D1.');
 if(req.method==='GET')return json({subcategories:await readSubcategories(env)});
 if(auth.user.role!=='admin')bad(403,'Hanya admin dapat mengubah subkategori.');
 const d=await body(req),category=categoryName(d?.category),name=categoryName(d?.name);
 if(req.method!=='DELETE'&&d.icon!==undefined&&!isCategoryIcon(d.icon))bad(400,'Pilih ikon dari daftar yang tersedia.');
 const {names}=await readCategories(env);
 if(!names.includes(category))bad(400,'Pilih kategori dari Referensi Data.');
 const refs=await readSubcategories(env),existing=refs.find(r=>r.category===category&&r.name.toLowerCase()===name.toLowerCase());
 if(req.method==='POST'){
  if(existing)bad(409,'Subkategori sudah tersedia.');
  if(refs.filter(r=>r.category===category).length>=100)bad(400,'Maksimal 100 subkategori per kategori.');
  await env.DB.prepare('INSERT INTO catkeu_subcategories (category,name,icon) VALUES (?,?,?)').bind(category,name,d.icon??defaultSubcategoryIcon(name)).run();
 }else{
  if(existing?.name!==name)bad(409,'Subkategori sudah berubah. Muat ulang.');
  if(req.method==='DELETE'){
   await env.DB.prepare('DELETE FROM catkeu_subcategories WHERE category=? AND name=?').bind(category,name).run();
  }else{
   const newName=categoryName(d.newName??name),icon=d.icon??existing.icon;
   if(refs.some(r=>r.category===category&&r.name!==name&&r.name.toLowerCase()===newName.toLowerCase()))bad(409,'Subkategori sudah tersedia.');
   if(newName!==name){
    const before=await synchronizeStage(env,{renameSub:{category,name}});
    if(!before||before.staging.error||before.staging.pending||before.staging.conflicts)bad(409,before?.staging.error||'Selesaikan sinkronisasi atau konflik sebelum mengganti nama subkategori.');
    const [,changed]=await env.DB.batch([
     env.DB.prepare('UPDATE catkeu_subcategories SET name=?,icon=? WHERE category=? AND name=?').bind(newName,icon,category,name),
     env.DB.prepare("UPDATE catkeu_stage_rows SET data=json_set(data,'$[7]',?),state='pending',error='',rev=rev+1 WHERE data IS NOT NULL AND json_extract(data,'$[1]')=? AND json_extract(data,'$[7]')=?").bind(newName,category,name)
    ]);
    let pending=true;try{const after=await synchronizeStage(env);pending=!after||!!after.staging.error||!!after.staging.pending||!!after.staging.conflicts}catch{}
    return json({subcategories:await readSubcategories(env),rename:{count:changed.meta?.changes??0,pending}});
   }
   if(d.icon!==undefined)await env.DB.prepare('UPDATE catkeu_subcategories SET icon=? WHERE category=? AND name=?').bind(icon,category,name).run();
  }
 }
 return json({subcategories:await readSubcategories(env)});
}
async function checkCategory(env,values,target=null){
 const {names}=await readCategories(env);
 if(!names.includes(values[1])&&!(target&&target.raw[1]===values[1]))bad(400,'Pilih kategori dari Referensi Data.');
 return values;
}
function validatedValues(values){
 if(!Array.isArray(values)||values.length!==6||typeof values[0]!=='number'||typeof values[1]!=='string'||typeof values[2]!=='string'||typeof values[3]!=='number'||typeof values[4]!=='string')bad(400,'Format transaksi tidak valid.');
 try{return rowValues({date:dateFrom(values[0]),category:values[1],detail:values[2],amount:values[3],account:values[4]})}catch(e){bad(400,e.message)}
}
function validatedTarget(target,width=6){if(!target||!Number.isSafeInteger(target.row)||target.row<11||!Array.isArray(target.raw)||target.raw.length!==width||!target.raw.every(v=>typeof v==='string'||typeof v==='number'||typeof v==='boolean'||v===null))bad(400,'Data transaksi tidak valid.');return {row:target.row,raw:target.raw}}
async function transactions(req,env){
 let auth=await session(req,env);
 if(!auth.multi&&req.method==='GET'&&env.GOOGLE_SERVICE_ACCOUNT_JSON&&await env.DB.prepare('SELECT id FROM catkeu_multiuser WHERE id=2').first()){
  try{await new Sheets(env.SPREADSHEET_ID,await serviceToken(env)).useCreators().verifyCreators();await env.DB.prepare('INSERT OR IGNORE INTO catkeu_multiuser (id) VALUES (1)').run();auth={...auth,multi:true};}catch{}
 }
 if(auth.multi){
  const meta=await stageMeta(env);
  if(meta){
   try{
    if(req.method!=='GET'){
     const input=await body(req),change=await stageWrite(env,auth,req.method,input,validatedValues,(v,t)=>checkCategory(env,v,t));
     // Fast acknowledgement after D1 commits; old clients still receive a full snapshot.
     if(input.compact===true)return json({ok:true,change});
    }
    const data=await readStage(env,meta);
    if(auth.user.role!=='admin')delete data.staging.conflictItems;
    return json({...data,categories:(await readCategories(env)).names,categoryIcons:await readCategoryIcons(env),subcategories:await readSubcategories(env),me:{name:auth.user.name,role:auth.user.role},multiuser:true,canActivate:false,users:(await members(env)).map(u=>({name:u.name,active:u.active}))});
   }catch(e){if(e instanceof HttpError)throw e;bad(e.status||503,e.status?e.message:'Penyimpanan D1 sementara tidak tersedia. Muat ulang dan periksa transaksi.')}
  }
 }
 let token=auth.token;
 if(auth.multi){try{token=await serviceToken(env)}catch{bad(503,'Koneksi service account belum tersedia. Hubungi admin.');}}
 const sheets=new Sheets(env.SPREADSHEET_ID,token);if(auth.multi)sheets.useCreators();
 const targetFor=data=>{const t=validatedTarget(data?.target,auth.multi?7:6);if(auth.user.role!=='admin'&&t.raw[6]!==auth.user.name)bad(403,'Anda hanya dapat mengubah transaksi sendiri.');return t;};
 try{
 if(req.method==='GET'){let rows;try{rows=await sheets.read()}catch(e){if(!auth.multi)throw e;try{sheets.useTransactionIds();rows=(await sheets.read()).map(r=>r.slice(0,7));}catch{sheets.useSubcategories();rows=(await sheets.read()).map(r=>r.slice(0,7));}}const {names}=await readCategories(env);return json({rows,categories:names,categoryIcons:await readCategoryIcons(env),me:{name:auth.user.name,role:auth.user.role},multiuser:auth.multi,staging:{active:false},canActivate:!!env.GOOGLE_SERVICE_ACCOUNT_JSON&&!auth.multi,users:auth.multi?(await members(env)).map(u=>({name:u.name,active:u.active})):[],meta:{title:sheets.meta.title,tableName:sheets.meta.tableName}})}
 const data=await body(req);
 if(data.subcategory)bad(409,'Subkategori membutuhkan penyimpanan cepat D1.');
 if(req.method==='POST'){const v=await checkCategory(env,validatedValues(data?.values));await sheets.add(auth.multi?[...v,auth.user.name]:v);}
 else if(req.method==='PATCH'){const target=targetFor(data);await sheets.edit(target,await checkCategory(env,validatedValues(data?.values),target))}
 else if(req.method==='DELETE')await sheets.remove(targetFor(data));
 else bad(405,'Metode tidak didukung.');
 return json({ok:true});
 }catch(e){if(e instanceof HttpError)throw e;if(e.status===401&&auth.multi)bad(503,'Izin service account bermasalah. Hubungi admin.');if(e.status===401){await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(auth.id).run();bad(401,'Izin Google berakhir. Masuk kembali.')}bad(e.status===403?403:409,e.message||'Google Sheets tidak dapat diakses.')}
}
async function stageEndpoint(req,env,path){
 const auth=await session(req,env);
 if(!auth.multi)bad(409,'Aktifkan multi-user terlebih dahulu.');
 if(auth.user.role!=='admin')bad(403,'Hanya admin dapat mengelola sinkronisasi.');
 try{
  if(path==='/api/staging/resolve'){await resolveStage(env,await body(req));return json({ok:true});}
  if(path==='/api/staging/activate'){await activateStage(env);return json({ok:true});}
  if(path==='/api/staging/sync'){
   const data=await synchronizeStage(env);if(!data)bad(409,'Penyimpanan D1 belum aktif.');
   return json({ok:!data.staging.error&&!data.staging.conflicts,staging:data.staging});
  }
 }catch(e){if(e instanceof HttpError)throw e;bad([400,409].includes(e.status)?e.status:503,[400,409].includes(e.status)?e.message:'Aktivasi atau sinkronisasi belum berhasil. Periksa izin dan struktur spreadsheet.')}
}
async function manage(req,env){
 const auth=await session(req,env);if(auth.user.role!=='admin')bad(403,'Hanya admin yang dapat mengelola pengguna.');
 if(!auth.multi)bad(409,'Aktifkan multi-user terlebih dahulu.');
 if(req.method==='GET')return json({users:await members(env)});
 const d=await body(req),email=String(d?.email||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||email===owner(env).email)bad(400,'Email anggota tidak valid.');
 if(req.method==='POST'){
  const name=String(d?.name||'').trim();if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name)||[owner(env).name.toLowerCase(),'tidak diketahui'].includes(name.toLowerCase()))bad(400,'Nama anggota tidak valid.');
  try{await env.DB.prepare('INSERT INTO catkeu_members (email,name,active) VALUES (?,?,1)').bind(email,name).run()}catch{bad(409,'Email atau nama sudah terdaftar.')}
 }else{
  if(typeof d.active!=='boolean')bad(400,'Status tidak valid.');
  await env.DB.prepare('UPDATE catkeu_members SET active=? WHERE email=?').bind(d.active?1:0,email).run();
 }
 return json({users:await members(env)});
}
async function migrate(req,env){
 const auth=await session(req,env);if(auth.user.role!=='admin')bad(403,'Hanya admin yang dapat mengaktifkan multi-user.');
 if(auth.multi)return json({ok:true});
 if(!env.GOOGLE_SERVICE_ACCOUNT_JSON)bad(503,'Secret service account belum tersedia.');
 let token;try{token=await serviceToken(env)}catch{bad(503,'Service account gagal terhubung. Periksa secret serta izin Google.');}
 const sheets=new Sheets(env.SPREADSHEET_ID,token);
 await env.DB.prepare('INSERT OR IGNORE INTO catkeu_multiuser (id) VALUES (2)').run();
 try{await sheets.migrateCreators()}catch(e){bad(409,e.message||'Migrasi belum berhasil.');}
 await env.DB.prepare('INSERT OR IGNORE INTO catkeu_multiuser (id) VALUES (1)').run();
 return json({ok:true});
}
// Separate owner-only authorization. Never alter the existing Google Sheets login session.
const DRIVE_FLOW='__Host-catkeu_drive_flow',DRIVE_AAD='catkeu-drive-owner-v1';
async function driveOwner(req,env){const a=await session(req,env);if(a.user.role!=='admin')bad(403,'Hanya Danny dapat menghubungkan folder Drive.');return a}
async function driveAccess(env,requireFolder=true){
 if(typeof env.WORKSPACE_TOKEN==='function'){if(!folderId(env))bad(409,'Folder lampiran belum siap.');try{return await env.WORKSPACE_TOKEN()}catch{bad(409,'Izin Drive perlu dihubungkan ulang oleh admin.')}}
 if(!driveConfigured(env))bad(409,'Konfigurasi lampiran belum lengkap. Hubungi admin.');
 const record=await driveRecord(env);
 if(!record||requireFolder&&record.folder!==folderId(env))bad(409,'Folder Lampiran CatKeu belum dihubungkan.');
 if(record.expires>Date.now()+60000)return unseal(env,record.access_token,DRIVE_AAD);
 try{
  const t=await tokenRequest({...credentials(env),refresh_token:await unseal(env,record.refresh_token,DRIVE_AAD),grant_type:'refresh_token'});
  await env.DB.prepare('UPDATE catkeu_drive_auth SET refresh_token=?,access_token=?,expires=? WHERE id=1').bind(t.refresh_token?await seal(env,t.refresh_token,DRIVE_AAD):record.refresh_token,await seal(env,t.access_token,DRIVE_AAD),Date.now()+Number(t.expires_in)*1000).run();
  return t.access_token;
 }catch(e){bad(409,'Izin Drive perlu dihubungkan ulang oleh Danny. Transaksi tidak berubah.')}
}
async function driveLogin(req,env,origin){
 const a=await driveOwner(req,env);
 if(!driveConfigured(env))bad(409,'Folder ID dan Google Picker API key belum dikonfigurasi.');
 const state=random(),verifier=random(),url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:origin+'/auth/drive/callback',response_type:'code',scope:'openid email '+DRIVE_SCOPE,access_type:'offline',include_granted_scopes:'false',prompt:'consent select_account',login_hint:a.user.email,state,code_challenge:await digest(verifier),code_challenge_method:'S256'});
 return redirect(url.href,[cookie(DRIVE_FLOW,[state,verifier,a.id].join('.'),AUTH_TTL)])
}
async function driveCallback(req,env,origin,url){
 const back=code=>redirect(origin+'/?drive_result='+code,[cookie(DRIVE_FLOW,'',0)]);
 try{
  const a=await driveOwner(req,env),[state,verifier,sid]=getCookie(req,DRIVE_FLOW).split('.');
  if(!state||!verifier||sid!==a.id||state!==url.searchParams.get('state')||!url.searchParams.get('code')||url.searchParams.has('error'))return back('cancelled');
  if(!driveConfigured(env))return back('unavailable');
  const t=await tokenRequest({...credentials(env),code:url.searchParams.get('code'),code_verifier:verifier,redirect_uri:origin+'/auth/drive/callback',grant_type:'authorization_code'});
  const who=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{authorization:'Bearer '+t.access_token}});
  const user=await who.json();
  if(!who.ok||user.email_verified!==true||String(user.email).toLowerCase()!==owner(env).email)return back('owner');
  if(!t.refresh_token||!String(t.scope||'').split(' ').includes(DRIVE_SCOPE))return back('permission');
  await saveDriveAuth(env,await seal(env,t.refresh_token,DRIVE_AAD),await seal(env,t.access_token,DRIVE_AAD),Date.now()+Number(t.expires_in)*1000);
  return redirect(origin+'/auth/drive/picker',[cookie(DRIVE_FLOW,'',0)]);
 }catch{return back('unavailable')}
}
async function pickerPage(req,env){
 await driveOwner(req,env);
 if(!driveConfigured(env)||!await driveRecord(env))bad(409,'Hubungkan Drive terlebih dahulu.');
 // The picker runs on an isolated page, not within the financial dashboard. Only official Google scripts.
 return new Response('<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hubungkan folder CatKeu</title><link rel="stylesheet" href="/styles.css"><main><div class="panel"><h1>Pilih folder Lampiran CatKeu</h1><p>Pilih folder yang sudah kamu buat. CatKeu hanya akan memakai folder yang dikonfigurasi.</p><button class="primary" id="chooseFolder">Pilih folder di Google Drive</button><p id="pickerStatus" class="muted" role="status"></p><a href="/">Kembali ke CatKeu</a></div></main><script src="https://apis.google.com/js/api.js"></script><script src="/drive-picker.js" defer></script></html>',{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'strict-origin-when-cross-origin','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; script-src 'self' https://apis.google.com https://*.gstatic.com; frame-src https://docs.google.com https://drive.google.com https://*.google.com; connect-src 'self' https://*.googleapis.com https://*.google.com; img-src 'self' data: https://*.googleusercontent.com https://*.gstatic.com; style-src 'self' 'unsafe-inline' https://*.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
}
async function attachmentsEndpoint(req,env,url){
 const a=await session(req,env),path=url.pathname;
 try{
  if(path==='/api/attachments/status'&&req.method==='GET'){
   const meta=a.multi?await stageMeta(env):null;
   if(typeof env.WORKSPACE_TOKEN==='function')return json({configured:!!folderId(env),authorized:true,ready:!!meta&&!!folderId(env),staging:!!meta});
   const configured=driveConfigured(env),record=configured?await driveRecord(env):null;
   return json({configured,authorized:!!record,ready:!!meta&&!!record&&record.folder===folderId(env),staging:!!meta});
  }
  if(path==='/api/attachments/picker'&&req.method==='POST'){
   if(a.user.role!=='admin')bad(403,'Hanya admin dapat memilih folder.');
   return json({accessToken:await driveAccess(env,false),developerKey:env.GOOGLE_PICKER_API_KEY,appId:env.GOOGLE_PICKER_PROJECT_NUMBER||env.GOOGLE_CLIENT_ID.split('-')[0]});
  }
  if(path==='/api/attachments/folder'&&req.method==='POST'){
   if(a.user.role!=='admin')bad(403,'Hanya admin dapat memilih folder.');
   const d=await body(req);await confirmFolder(env,await driveAccess(env,false),d?.id);return json({ok:true})
  }
  if(!a.multi||!await stageMeta(env))bad(409,'Lampiran memerlukan penyimpanan cepat D1 aktif.');
  const tx=url.searchParams.get('transaction'),id=url.searchParams.get('id');
  if(path==='/api/attachments'&&req.method==='GET')return json({attachments:await listAttachments(env,a,tx)});
  if(path==='/api/attachments'&&req.method==='DELETE'){await detachAttachment(env,a,tx,id);return json({ok:true})}
  if(path==='/api/attachments'&&req.method==='POST')return json({attachment:await uploadAttachment(env,a,tx,id,req,await driveAccess(env))});
  if(path==='/api/attachments/file'&&req.method==='GET')return await getAttachment(env,a,tx,id,await driveAccess(env));
  bad(404,'Rute lampiran tidak ditemukan.');
 }catch(e){if(e instanceof HttpError)throw e;bad([400,403,404,409,413,415,502].includes(e.status)?e.status:503,e.status?e.message:'Lampiran sementara tidak tersedia. Transaksi tetap aman.')}
}
export async function dispatch(req,env){
 const url=new URL(req.url),path=url.pathname;
 if(!path.startsWith('/api/')&&!path.startsWith('/auth/'))return env.ASSETS.fetch(req);
 try{
  if(!configuration(env))bad(503,'Autentikasi server belum dikonfigurasi.');
  const origin=new URL(env.APP_ORIGIN).origin;if(url.origin!==origin||!origin.startsWith('https://'))bad(403,'Alamat aplikasi tidak valid.');
  if(!['GET','HEAD'].includes(req.method)&&req.headers.get('origin')!==origin)bad(403,'Permintaan lintas situs ditolak.');
  if(path==='/auth/drive/login'&&req.method==='GET')return await driveLogin(req,env,origin);
  if(path==='/auth/drive/callback'&&req.method==='GET')return await driveCallback(req,env,origin,url);
  if(path==='/auth/drive/picker'&&req.method==='GET')return await pickerPage(req,env);
  if(path==='/api/attachments'||path.startsWith('/api/attachments/'))return await attachmentsEndpoint(req,env,url);
  if(path==='/auth/login'&&req.method==='GET')return await login(req,env,origin);
  if(path==='/auth/callback'&&req.method==='GET')return await callback(req,env,origin,url);
  if(path==='/auth/logout'&&req.method==='POST')return await logout(req,env);
  if(['/api/staging/activate','/api/staging/sync','/api/staging/resolve'].includes(path)&&req.method==='POST')return await stageEndpoint(req,env,path);
  if(path==='/api/migrate'&&req.method==='POST')return await migrate(req,env);
  if(path==='/api/users'&&['GET','POST','PATCH'].includes(req.method))return await manage(req,env);
  if(path==='/api/subcategories'&&['GET','POST','PATCH','DELETE'].includes(req.method))return await subcategories(req,env);
  if(path==='/api/categories'&&['GET','POST','PATCH','DELETE'].includes(req.method))return await categories(req,env);
  if(path==='/api/import'&&req.method==='POST'){
   const auth=await session(req,env);
   try{return json(await saveImport(env,auth,await body(req,2000000),validatedValues,v=>checkCategory(env,v)))}
   catch(e){if(e instanceof HttpError)throw e;bad([400,403,409].includes(e.status)?e.status:503,e.status?e.message:'Import belum terkonfirmasi. Coba simpan ulang draft yang sama.')}
  }
  if(path==='/api/receipts'&&req.method==='POST'){
   const auth=await session(req,env);
   try{return json(await saveReceipt(env,auth,await body(req),validatedValues,v=>checkCategory(env,v)))}
   catch(e){if(e instanceof HttpError)throw e;bad([400,403,409].includes(e.status)?e.status:503,e.status?e.message:'Nota belum terkonfirmasi. Coba kembali dengan draft yang sama.')}
  }
  if(path==='/api/transactions'&&['GET','POST','PATCH','DELETE'].includes(req.method))return await transactions(req,env);
  return json({error:'Rute tidak ditemukan.'},404);
 }catch(e){const status=e instanceof HttpError?e.status:503;return json({error:e instanceof HttpError?e.message:'Layanan sementara tidak tersedia.'},status,status===401?{'set-cookie':cookie(COOKIE,'',0)}:{})}
 }
export class SheetWriter {
 constructor(state,env){this.env=env;this.tail=Promise.resolve();}
 fetch(req){const result=this.tail.then(async()=>{
  // Internal host is invoked solely through a Worker-to-DO binding, not routed publicly.
  if(req.url==='https://catkeu.internal/cron'&&req.method==='POST'){
   if(await enabled(this.env))await synchronizeStage(this.env);
   return new Response(null,{status:204});
  }
  return dispatch(req,this.env);
 });this.tail=result.catch(()=>{});return result;}
}
export default {async scheduled(controller,env){if(env.WRITER)await env.WRITER.get(env.WRITER.idFromName('catkeu')).fetch(new Request('https://catkeu.internal/cron',{method:'POST'}));},fetch(req,env){
 const path=new URL(req.url).pathname;
 if(env.WRITER&&['/api/import','/api/receipts','/api/transactions','/api/migrate','/api/users','/api/categories','/api/subcategories','/api/staging/activate','/api/staging/sync','/api/staging/resolve'].includes(path))return env.WRITER.get(env.WRITER.idFromName('catkeu')).fetch(req);
 if(env.GOOGLE_SERVICE_ACCOUNT_JSON&&['/api/import','/api/receipts','/api/transactions','/api/migrate','/api/users','/api/categories','/api/subcategories','/api/staging/activate','/api/staging/sync','/api/staging/resolve'].includes(path))return json({error:'Penguncian transaksi belum tersedia.'},503);
 return dispatch(req,env);
}};
