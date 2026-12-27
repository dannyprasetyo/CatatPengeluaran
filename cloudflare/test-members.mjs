import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import worker,{SheetWriter} from './worker.mjs';
import {serial} from '../model.js';
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const make=(args=[])=>({bind:(...v)=>make(v),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});return make()},async batch(q){return Promise.all(q.map(x=>x.run()))}};
const origin='https://catkeu.test',owner='danny@example.test',member='member@example.test';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const env={DB,GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'mock-secret',OWNER_EMAIL:owner,SPREADSHEET_ID:'test',APP_ORIGIN:origin,SESSION_ENCRYPTION_KEY:Buffer.alloc(32,3).toString('base64'),GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',client_email:'service@example.test',private_key:privateKey.export({type:'pkcs8',format:'pem'})})};
const writer=new SheetWriter({},env);env.WRITER={idFromName:x=>x,get:()=>writer};
const headers=['Tanggal','Kategori','Detail','Nominal','Rekening','Bulan'];
const rows=[[serial('2026-12-01'),'Kantor','Old',12000,'','Desember 2026']];
let width=6,end=15,who=owner,writes=0,occupiedG=false;
const json=(x,status=200)=>new Response(JSON.stringify(x),{status});
globalThis.fetch=async (url,options={})=>{
 if(url==='https://oauth2.googleapis.com/token'){
  const p=new URLSearchParams(options.body);
  if(p.get('grant_type')==='urn:ietf:params:oauth:grant-type:jwt-bearer'){assert.equal(p.get('assertion').split('.').length,3);return json({access_token:'service',expires_in:3600});}
  return json({access_token:'user',refresh_token:'refresh',expires_in:3600,scope:'openid email https://www.googleapis.com/auth/spreadsheets'});
 }
 if(url.includes('userinfo'))return json({email:who,email_verified:true});
 assert.ok(url.startsWith('https://sheets.googleapis.com/'));
 if(width===7)assert.equal(options.headers.Authorization,'Bearer service');
 if(options.method==='POST'){writes++;
  for(const req of JSON.parse(options.body).requests){
   if(req.updateTable){const r=req.updateTable.table.range;width=r.endColumnIndex;end=r.endRowIndex;}
   if(req.updateCells?.fields==='userEnteredValue'){const u=req.updateCells;u.rows.forEach((r,i)=>r.values.forEach((v,j)=>{const row=u.start.rowIndex+i;const dst=row===9?headers:(rows[row-10]??=[]);dst[u.start.columnIndex+j]=v.userEnteredValue?.stringValue??v.userEnteredValue?.numberValue??'';}));}
   if(req.deleteRange){assert.equal(req.deleteRange.range.endColumnIndex,7);rows.splice(req.deleteRange.range.startRowIndex-10,1);end--;}
  }return json({});
 }
 const match=decodeURIComponent(url).match(/!([AG])(\d+):([FG])(\d+)/);
 if(match){const [,a,start,b,stop]=match;if(a==='G'&&occupiedG)return json({values:[['Existing data']]});const data=Array.from({length:Number(stop)-Number(start)+1},(_,i)=>{const r=Number(start)+i;return (r===10?headers:rows[r-11]||[]).slice(a==='G'?6:0,b==='G'?7:6)});return json({values:data});}
 return json({properties:{title:'Mock'},sheets:[{properties:{sheetId:1,title:'Pengeluaran',gridProperties:{rowCount:20}},tables:[{name:'Pengeluaran',tableId:'t',range:{sheetId:1,startRowIndex:9,startColumnIndex:0,endColumnIndex:width,endRowIndex:end}}]}]});
};
const call=(path,method='GET',cookie='',body)=>worker.fetch(new Request(origin+path,{method,headers:{cookie,origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env);
async function login(email){who=email;const r=await call('/auth/login');const u=new URL(r.headers.get('location'));const cb=await call('/auth/callback?code=x&state='+u.searchParams.get('state'),'GET',r.headers.getSetCookie()[0].split(';')[0]);return {cookie:cb.headers.getSetCookie().find(c=>c.startsWith('__Host-catat_session='))?.split(';')[0],location:cb.headers.get('location'),scope:u.searchParams.get('scope')}}
const a=await login(owner);assert.ok(a.cookie);
assert.equal((await login(member)).cookie,undefined);
assert.equal((await call('/api/migrate','POST')).status,401);
occupiedG=true;assert.equal((await call('/api/migrate','POST',a.cookie)).status,409);assert.equal(writes,0);
occupiedG=false;assert.equal((await call('/api/migrate','POST',a.cookie)).status,200);assert.equal(width,7);assert.equal(headers[6],'Created By');assert.equal(rows[0][6],'Danny');assert.deepEqual(rows[0].slice(0,6),[serial('2026-12-01'),'Kantor','Old',12000,'','Desember 2026']);
assert.equal((await call('/api/migrate','POST',a.cookie)).status,200);assert.equal(writes,1);
assert.equal((await login(member)).cookie,undefined);
assert.equal((await call('/api/users','POST',a.cookie,{name:'Ayu',email:member})).status,200);
const b=await login(member);assert.ok(b.cookie);assert.equal(b.scope,'openid email');
const info=await (await call('/api/transactions','GET',b.cookie)).json();assert.equal(info.me.name,'Ayu');assert.equal(info.rows[0][6],'Danny');assert.ok(!JSON.stringify(info).includes(owner));
const vals=[serial('2026-12-02'),'Kantor','New',15000,'','Desember 2026'];
assert.equal((await call('/api/transactions','POST',b.cookie,{values:[...vals,'Danny']})).status,400);
assert.equal((await call('/api/transactions','POST',b.cookie,{values:vals,createdBy:'Danny'})).status,200);assert.equal(rows[1][6],'Ayu');
assert.equal((await call('/api/transactions','DELETE',b.cookie,{target:{row:11,raw:[...rows[0]]}})).status,403);
assert.equal((await call('/api/transactions','PATCH',b.cookie,{target:{row:11,raw:[...rows[0].slice(0,6),'Ayu']},values:vals})).status,409);
assert.equal((await call('/api/transactions','PATCH',b.cookie,{target:{row:12,raw:[...rows[1]]},values:[...vals.slice(0,2),'Edited',...vals.slice(3)]})).status,200);assert.equal(rows[1][6],'Ayu');
const oldCategories=(await (await call('/api/categories','GET',a.cookie)).json()).categories;
const created=await call('/api/categories','POST',a.cookie,{name:'Belanja Bulanan',icon:'🛍️'});assert.equal(created.status,200);
const categoryData=await created.json();assert.deepEqual(categoryData.categoryIcons,[{name:'Belanja Bulanan',icon:'🛍️'}]);assert.equal(categoryData.categories.length,oldCategories.length+1);
assert.deepEqual((await (await call('/api/categories','GET',b.cookie)).json()).categoryIcons,categoryData.categoryIcons);
assert.deepEqual((await (await call('/api/transactions','GET',b.cookie)).json()).categoryIcons,categoryData.categoryIcons);
assert.equal((await call('/api/categories','POST',a.cookie,{name:'Invalid icon',icon:'<script>'})).status,400);
assert.equal((await call('/api/categories','POST',a.cookie,{name:'BELANJA BULANAN',icon:'💰'})).status,409);
assert.equal((await call('/api/categories','POST',b.cookie,{name:'Forbidden',icon:'💰'})).status,403);
const removed=await call('/api/categories','DELETE',a.cookie,{name:'Belanja Bulanan'});assert.equal(removed.status,200);const remaining=await removed.json();assert.deepEqual(remaining.categories,oldCategories);assert.deepEqual(remaining.categoryIcons,categoryData.categoryIcons);
console.log('PASS: shared category icon persistence, member reads, validated icons, admin-only changes, historic icons retained.');
assert.equal((await call('/api/categories','POST',b.cookie,{name:'Forbidden'})).status,403);
assert.equal((await call('/api/users','GET',b.cookie)).status,403);
assert.equal((await call('/api/users','PATCH',a.cookie,{email:member,active:false})).status,200);
assert.equal((await call('/api/transactions','GET',b.cookie)).status,401);
assert.equal((await call('/api/transactions','DELETE',a.cookie,{target:{row:12,raw:[...rows[1]]}})).status,200);assert.equal(rows.filter(r=>r[0]).length,1);
console.log('PASS: migration prevents overwrites, preserves old A:F, applies Danny to G, only allowlisted accounts, service identity, creator anti-forgery, per-owner edits, admin restrictions, revocation and admin deletion.');
