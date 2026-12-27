import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {serial} from '../model.js';

const origin='https://catat-test.workers.dev', rows=new Map();let refreshCount=0,writeCount=0,owner='owner@example.test';
let storedCategories=null;const storedIcons=new Map();
class DB{
 prepare(sql){const make=(args=[])=>({bind:(...a)=>make(a),first:async()=>sql.startsWith('SELECT names FROM category_reference')?(storedCategories===null?null:{names:storedCategories}):rows.get(args[0])||null,all:async()=>({results:[...storedIcons].map(([name,icon])=>({name,icon}))}),run:async()=>{
  if(sql.startsWith('INSERT INTO category_icons')){if(storedCategories===args[2])storedIcons.set(args[0],args[1]);return {meta:{changes:1}}}
  if(sql.startsWith('INSERT OR IGNORE INTO category_reference')){if(storedCategories===null)storedCategories=args[0];return {success:true}}
  if(sql.startsWith('UPDATE category_reference')){if(storedCategories!==args[1])return {meta:{changes:0}};storedCategories=args[0];return {meta:{changes:1}}}
  if(sql.startsWith('INSERT INTO sessions')){const [id,refresh_token,access_token,token_expires,expires_at]=args;rows.set(id,{id,refresh_token,access_token,token_expires,expires_at})}
  else if(sql.startsWith('UPDATE sessions')){const [refresh_token,access_token,token_expires,id]=args;Object.assign(rows.get(id),{refresh_token,access_token,token_expires})}
  else if(sql.startsWith('DELETE FROM sessions WHERE id'))rows.delete(args[0]);
  else if(sql.startsWith('DELETE FROM sessions WHERE expires_at'))for(const [id,row] of rows)if(row.expires_at<=args[0])rows.delete(id);
  return {success:true}
 }});return make()}
 async batch(queries){return Promise.all(queries.map(q=>q.run()))}
}
let sheetRows=[['2026-12-27','Makan','Simulasi',15000,'','Desember 2026'],['2026-12-27','Transportasi','Simulasi',20000,'','Desember 2026'],['2026-12-27','Kantor','Simulasi',10000,'','Desember 2026']];
const env={GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'mock-secret',OWNER_EMAIL:'owner@example.test',SPREADSHEET_ID:'sheet_test',APP_ORIGIN:origin,SESSION_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64'),DB:new DB(),ASSETS:{fetch:()=>new Response('static')}};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
globalThis.fetch=async(input,init={})=>{
 const url=String(input);
 if(url==='https://oauth2.googleapis.com/token'){const data=new URLSearchParams(init.body);assert.equal(data.get('client_secret'),'mock-secret');if(data.get('grant_type')==='refresh_token'){assert.equal(data.get('refresh_token'),'refresh-secret');refreshCount++;return json({access_token:'refreshed-access',expires_in:3600})}
 assert.equal(data.get('redirect_uri'),origin+'/auth/callback');assert.ok(data.get('code_verifier'));return json({access_token:'access-secret',refresh_token:'refresh-secret',expires_in:3600,scope:'openid email https://www.googleapis.com/auth/spreadsheets'})}
 if(url==='https://openidconnect.googleapis.com/v1/userinfo')return json({email:owner,email_verified:true});
 assert.ok(url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/sheet_test'));assert.match(init.headers.Authorization,/^Bearer (access-secret|refreshed-access)$/);
 if(init.method&&init.method!=='GET'){writeCount++;const req=JSON.parse(init.body).requests[0].deleteRange;assert.ok(req);assert.deepEqual(req.range,{sheetId:9,startRowIndex:11,endRowIndex:12,startColumnIndex:0,endColumnIndex:6});assert.equal(req.shiftDimension,'ROWS');sheetRows.splice(req.range.startRowIndex-10,1);return json({ok:true})}
 const u=decodeURIComponent(url);
 if(u.includes('A10:F10'))return json({values:[['Tanggal','Kategori','Detail','Nominal','Rekening','Bulan']]});
 if(u.includes('/values/')){const m=u.match(/A(\d+):F(\d+)/);assert.ok(m);return json({values:sheetRows.slice(Number(m[1])-11,Number(m[2])-10)})}
 return json({properties:{title:'Private Sheet'},sheets:[{properties:{sheetId:9,title:'Pengeluaran',gridProperties:{rowCount:100}},tables:[{tableId:'t',name:'Pengeluaran',range:{startRowIndex:9,startColumnIndex:0,endColumnIndex:6,endRowIndex:10+sheetRows.length}}]}]});
};
const call=(path,{method='GET',cookie='',body,requestOrigin=origin}={})=>worker.fetch(new Request(origin+path,{method,headers:{...(cookie?{cookie}:{}),...(method!=='GET'?{origin:requestOrigin}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
const without=await call('/api/transactions');assert.equal(without.status,401);
const initiate=async()=>{const r=await call('/auth/login');assert.equal(r.status,303);const link=new URL(r.headers.get('location'));assert.equal(link.searchParams.get('access_type'),'offline');assert.equal(link.searchParams.get('code_challenge_method'),'S256');const c=r.headers.getSetCookie()[0];assert.match(c,/Secure; HttpOnly; SameSite=Lax/);return {state:link.searchParams.get('state'),cookie:c.split(';')[0]}};
let flow=await initiate();const mismatch=await call('/auth/callback?state=wrong&code=x',{cookie:flow.cookie});assert.match(mismatch.headers.get('location'),/auth_error=cancelled/);assert.equal(rows.size,0);
owner='outsider@example.test';flow=await initiate();const denied=await call('/auth/callback?state='+flow.state+'&code=x',{cookie:flow.cookie});assert.match(denied.headers.get('location'),/auth_error=owner/);assert.equal(rows.size,0);
owner='owner@example.test';flow=await initiate();const granted=await call('/auth/callback?state='+flow.state+'&code=x',{cookie:flow.cookie});assert.equal(granted.headers.get('location'),origin+'/');const sc=granted.headers.getSetCookie().find(c=>c.startsWith('__Host-catat_session='));assert.ok(sc);assert.match(sc,/Max-Age=7776000; Secure; HttpOnly; SameSite=Lax/);const sid=sc.split(';')[0];assert.equal(rows.size,1);const record=[...rows.values()][0];assert.ok(!JSON.stringify(record).includes('access-secret'));assert.ok(!JSON.stringify(record).includes('refresh-secret'));assert.ok(!JSON.stringify(record).includes(sid.split('=')[1]));
const read=await call('/api/transactions',{cookie:sid});assert.equal(read.status,200);const data=await read.json();assert.equal(data.rows[0][3],15000);assert.ok(!JSON.stringify(data).includes('access-secret'));assert.equal(read.headers.get('cache-control'),'no-store');
// Reload/new tab sends the same HttpOnly cookie. Expiring the access token triggers server-side refresh.
record.token_expires=Date.now()-1;const refreshed=await call('/api/transactions',{cookie:sid});assert.equal(refreshed.status,200);assert.equal(refreshCount,1);
const cross=await call('/api/transactions',{method:'DELETE',cookie:sid,body:{target:{}},requestOrigin:'https://attacker.example'});assert.equal(cross.status,403);
const invalid=await call('/api/transactions',{method:'POST',cookie:sid,body:{values:[1,'x','',-1,'','']}});assert.equal(invalid.status,400);assert.equal(writeCount,0);
assert.equal(data.categories.length,17);assert.ok(data.categories.includes('Makanan Ringan'));assert.ok(!data.categories.includes('Pengiriman'));assert.equal((await call('/api/categories')).status,401);
assert.equal((await call('/api/categories',{method:'POST',cookie:sid,body:{name:'Hobi'},requestOrigin:'https://attacker.example'})).status,403);
let cat=await call('/api/categories',{method:'POST',cookie:sid,body:{name:'Hobi'}});assert.equal(cat.status,200);assert.ok((await cat.json()).categories.includes('Hobi'));
assert.equal((await call('/api/categories',{method:'POST',cookie:sid,body:{name:'hobi'}})).status,409);
cat=await call('/api/categories',{method:'GET',cookie:sid});assert.equal((await cat.json()).categories.length,18);
cat=await call('/api/categories',{method:'DELETE',cookie:sid,body:{name:'Hobi'}});assert.equal(cat.status,200);assert.ok(!(await cat.json()).categories.includes('Hobi'));
cat=await call('/api/categories',{method:'DELETE',cookie:sid,body:{name:'Makanan Ringan'}});assert.equal(cat.status,200);
cat=await call('/api/categories',{method:'GET',cookie:sid});assert.ok(!(await cat.json()).categories.includes('Makanan Ringan'),'deleted initial category must not reappear');
const badCat=await call('/api/transactions',{method:'POST',cookie:sid,body:{values:[serial('2026-12-27'),'Kategori manual','',10000,'','']}});assert.equal(badCat.status,400);assert.equal(writeCount,0);
const removedCat=await call('/api/transactions',{method:'POST',cookie:sid,body:{values:[serial('2026-12-27'),'Makanan Ringan','',10000,'','']}});assert.equal(removedCat.status,400);assert.equal(writeCount,0);
console.log('PASS: seeded 17 references, owner-only categories, persisted add/delete, duplicate rejection, manual and removed category rejected by server.');
const selected=sheetRows[1];const deletion=await call('/api/transactions',{method:'DELETE',cookie:sid,body:{target:{row:12,raw:selected}}});assert.equal(deletion.status,200);assert.equal(writeCount,1);const reread=await call('/api/transactions',{cookie:sid});const remaining=(await reread.json()).rows;assert.deepEqual(remaining.map(row=>row[1]),['Makan','Kantor']);const stale=await call('/api/transactions',{method:'DELETE',cookie:sid,body:{target:{row:12,raw:selected}}});assert.equal(stale.status,409);assert.equal(writeCount,1);console.log('PASS: 3 → 2 rows, non-target transactions preserved, repeated deletion blocked.');
const logout=await call('/auth/logout',{method:'POST',cookie:sid});assert.equal(logout.status,200);assert.equal(rows.size,0);assert.equal((await call('/api/transactions',{cookie:sid})).status,401);
console.log('PASS: PKCE/state, owner-only login, encrypted D1 credentials, persistent HttpOnly cookie, server refresh, cross-origin denial, invalid write blocked, logout, and no real spreadsheet writes.');
