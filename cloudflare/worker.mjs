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
async function login(req,env,origin){const state=random(),verifier=random(),challenge=await digest(verifier);
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:origin+'/auth/callback',response_type:'code',scope:'openid email '+SCOPE,access_type:'offline',prompt:'consent select_account',state,code_challenge:challenge,code_challenge_method:'S256'});
 return redirect(url.href,[cookie(FLOW,state+'.'+verifier,AUTH_TTL)])}
async function createTable(env){await env.DB.prepare('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, refresh_token TEXT NOT NULL, access_token TEXT NOT NULL, token_expires INTEGER NOT NULL, expires_at INTEGER NOT NULL)').run()}
async function callback(req,env,origin,url){
 const [state,verifier]=getCookie(req,FLOW).split('.');if(!state||!verifier||state!==url.searchParams.get('state')||!url.searchParams.get('code')||url.searchParams.has('error'))return oauthError(origin,'cancelled');
 try{
  const t=await tokenRequest({...credentials(env),code:url.searchParams.get('code'),code_verifier:verifier,redirect_uri:origin+'/auth/callback',grant_type:'authorization_code'});
  const who=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{authorization:'Bearer '+t.access_token}});
  if(!who.ok)return oauthError(origin,'identity');
  const user=await who.json();
  if(user.email_verified!==true||typeof user.email!=='string'||user.email.toLowerCase()!==env.OWNER_EMAIL.trim().toLowerCase())return oauthError(origin,'owner');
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
 const sid=getCookie(req,COOKIE);if(!/^[A-Za-z0-9_-]{43}$/.test(sid))bad(401,'Masuk dengan Google terlebih dahulu.');
 const id=await digest(sid);
 const row=await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(id).first();
 if(!row||row.expires_at<=Date.now()){if(row)await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();bad(401,'Sesi berakhir. Masuk kembali.')}
 if(row.token_expires>Date.now()+60000)return {id,token:await unseal(env,row.access_token,id)};
 let t;try{t=await tokenRequest({...credentials(env),refresh_token:await unseal(env,row.refresh_token,id),grant_type:'refresh_token'})}
 catch(e){if(e.status===401)await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();throw e}
 const refresh=t.refresh_token?await seal(env,t.refresh_token,id):row.refresh_token;
 await env.DB.prepare('UPDATE sessions SET refresh_token=?,access_token=?,token_expires=? WHERE id=?').bind(refresh,await seal(env,t.access_token,id),Date.now()+Number(t.expires_in)*1000,id).run();
 return {id,token:t.access_token}
}
async function logout(req,env){const sid=getCookie(req,COOKIE);if(/^[A-Za-z0-9_-]{43}$/.test(sid))await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await digest(sid)).run();return json({ok:true},200,{'set-cookie':cookie(COOKIE,'',0)})}
async function body(req){if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))bad(415,'Format permintaan tidak valid.');const text=await req.text();if(text.length>32768)bad(413,'Data terlalu besar.');try{return JSON.parse(text)}catch{bad(400,'Permintaan tidak valid.')}}
function validatedValues(values){
 if(!Array.isArray(values)||values.length!==6||typeof values[0]!=='number'||typeof values[1]!=='string'||typeof values[2]!=='string'||typeof values[3]!=='number'||typeof values[4]!=='string')bad(400,'Format transaksi tidak valid.');
 try{return rowValues({date:dateFrom(values[0]),category:values[1],detail:values[2],amount:values[3],account:values[4]})}catch(e){bad(400,e.message)}
}
function validatedTarget(target){if(!target||!Number.isSafeInteger(target.row)||target.row<11||!Array.isArray(target.raw)||target.raw.length!==6||!target.raw.every(v=>typeof v==='string'||typeof v==='number'||typeof v==='boolean'||v===null))bad(400,'Data transaksi tidak valid.');return {row:target.row,raw:target.raw}}
async function transactions(req,env){
 const auth=await session(req,env),sheets=new Sheets(env.SPREADSHEET_ID,auth.token);
 try{
 if(req.method==='GET'){const rows=await sheets.read();return json({rows,meta:{title:sheets.meta.title,tableName:sheets.meta.tableName}})}
 const data=await body(req);
 if(req.method==='POST')await sheets.add(validatedValues(data?.values));
 else if(req.method==='PATCH')await sheets.edit(validatedTarget(data?.target),validatedValues(data?.values));
 else if(req.method==='DELETE')await sheets.remove(validatedTarget(data?.target));
 else bad(405,'Metode tidak didukung.');
 return json({ok:true});
 }catch(e){if(e instanceof HttpError)throw e;if(e.status===401){await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(auth.id).run();bad(401,'Izin Google berakhir. Masuk kembali.')}bad(e.status===403?403:409,e.message||'Google Sheets tidak dapat diakses.')}
}
export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname;
 if(!path.startsWith('/api/')&&!path.startsWith('/auth/'))return env.ASSETS.fetch(req);
 try{
  if(!configuration(env))bad(503,'Autentikasi server belum dikonfigurasi.');
  const origin=new URL(env.APP_ORIGIN).origin;if(url.origin!==origin||!origin.startsWith('https://'))bad(403,'Alamat aplikasi tidak valid.');
  if(!['GET','HEAD'].includes(req.method)&&req.headers.get('origin')!==origin)bad(403,'Permintaan lintas situs ditolak.');
  if(path==='/auth/login'&&req.method==='GET')return await login(req,env,origin);
  if(path==='/auth/callback'&&req.method==='GET')return await callback(req,env,origin,url);
  if(path==='/auth/logout'&&req.method==='POST')return await logout(req,env);
  if(path==='/api/transactions'&&['GET','POST','PATCH','DELETE'].includes(req.method))return await transactions(req,env);
  return json({error:'Rute tidak ditemukan.'},404);
 }catch(e){const status=e instanceof HttpError?e.status:503;return json({error:e instanceof HttpError?e.message:'Layanan sementara tidak tersedia.'},status,status===401?{'set-cookie':cookie(COOKIE,'',0)}:{})}
}};
