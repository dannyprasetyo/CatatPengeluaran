import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import worker,{SheetWriter} from './worker.mjs';
import {serial} from '../model.js';
const db=new DatabaseSync(':memory:');
// Start with the legacy v44 schema to exercise automatic icon migration.
db.exec('CREATE TABLE catkeu_subcategories (category TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY(category,name))');
const sqlTrace=[];
const DB={prepare(sql){sqlTrace.push(sql);const make=(args=[])=>({bind:(...v)=>make(v),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});return make()},async batch(q){return Promise.all(q.map(x=>x.run()))}};
const origin='https://catkeu.test',owner='danny@example.test',member='member@example.test';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const env={DB,GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'mock-secret',OWNER_EMAIL:owner,SPREADSHEET_ID:'test',APP_ORIGIN:origin,SESSION_ENCRYPTION_KEY:Buffer.alloc(32,3).toString('base64'),GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',client_email:'service@example.test',private_key:privateKey.export({type:'pkcs8',format:'pem'})})};
const writer=new SheetWriter({},env);env.WRITER={idFromName:x=>x,get:()=>writer};
const headers=['Tanggal','Kategori','Detail','Nominal','Rekening','Bulan'];
const rows=[[serial('2026-12-01'),'Kantor','Old',12000,'','Desember 2026']];
let width=6,end=15,who=owner,writes=0,reads=0,occupiedG=false,occupiedH=false,occupiedI=false,failSheets=false,failWriteAfterApply=false;
const writeRequests=[];
const json=(x,status=200)=>new Response(JSON.stringify(x),{status});
globalThis.fetch=async (url,options={})=>{
 if(url==='https://oauth2.googleapis.com/token'){
  const p=new URLSearchParams(options.body);
  if(p.get('grant_type')==='urn:ietf:params:oauth:grant-type:jwt-bearer'){assert.equal(p.get('assertion').split('.').length,3);return json({access_token:'service',expires_in:3600});}
  return json({access_token:'user',refresh_token:'refresh',expires_in:3600,scope:'openid email https://www.googleapis.com/auth/spreadsheets'});
 }
 if(url.includes('userinfo'))return json({email:who,email_verified:true});
 assert.ok(url.startsWith('https://sheets.googleapis.com/'));
 if(failSheets)throw new Error('Mock Google offline');
 if(width>=7)assert.equal(options.headers.Authorization,'Bearer service');
 if(options.method==='POST'){writes++;
  for(const req of JSON.parse(options.body).requests){
   writeRequests.push(req);
   if(req.findReplace){const f=req.findReplace;assert.deepEqual(f.range,{sheetId:1,startRowIndex:10,endRowIndex:end,startColumnIndex:1,endColumnIndex:2});assert.ok(f.matchEntireCell&&f.matchCase&&!f.includeFormulas&&!f.searchByRegex);for(const r of rows)if(r[1]===f.find)r[1]=f.replacement;}
   if(req.updateTable){const r=req.updateTable.table.range;width=r.endColumnIndex;end=r.endRowIndex;}
   if(req.updateCells?.fields==='userEnteredValue'){const u=req.updateCells;u.rows.forEach((r,i)=>r.values.forEach((v,j)=>{const row=u.start.rowIndex+i;const dst=row===9?headers:(rows[row-10]??=[]);dst[u.start.columnIndex+j]=v.userEnteredValue?.stringValue??v.userEnteredValue?.numberValue??'';}));}
   if(req.deleteRange){assert.equal(req.deleteRange.range.endColumnIndex,7);rows.splice(req.deleteRange.range.startRowIndex-10,1);end--;}
  }if(failWriteAfterApply){failWriteAfterApply=false;throw new Error('Lost Google write response')};return json({});
 }
 reads++;
 const match=decodeURIComponent(url).match(/!([ABGHI])(\d+):([BFGHI])(\d+)/);
 if(match){const [,a,start,b,stop]=match;if(a==='G'&&occupiedG||a==='H'&&occupiedH||a==='I'&&occupiedI)return json({values:[['Existing data']]});const data=Array.from({length:Number(stop)-Number(start)+1},(_,i)=>{const r=Number(start)+i;return (r===10?headers:rows[r-11]||[]).slice(a.charCodeAt(0)-65,b.charCodeAt(0)-64)});while(data.length&&!data.at(-1).some(v=>v!==null&&v!==undefined&&v!==''))data.pop();return json({values:data});}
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
// Editing a reference also updates every matching historical transaction, without changing other fields.
const originalRows=JSON.stringify(rows),originalWrites=writes;
const patch=(name,newName,icon,cookie=a.cookie)=>call('/api/categories','PATCH',cookie,{name,newName,icon});
assert.equal((await patch('Kantor','Kantor Baru','💼',b.cookie)).status,403);
assert.equal((await patch('Kantor','parkir','💼')).status,409);
assert.equal((await patch('Kantor','','💼')).status,400);
assert.equal((await patch('Kantor','Kantor Baru','<script>')).status,400);
assert.equal((await patch('Kantor','Kantor','💼')).status,200);
const renamed=await patch('Kantor','Kantor Baru','💰');assert.equal(renamed.status,200);
const editedCategory=await renamed.json();assert.ok(editedCategory.categories.includes('Kantor Baru'));assert.ok(!editedCategory.categories.includes('Kantor'));
assert.equal(editedCategory.categoryIcons.find(x=>x.name==='Kantor Baru').icon,'💰');
assert.equal(editedCategory.categoryIcons.find(x=>x.name==='Kantor').icon,'💼');
assert.deepEqual(await (await call('/api/categories','GET',b.cookie)).json(),{categories:editedCategory.categories,categoryIcons:editedCategory.categoryIcons});
assert.equal((await patch('Kantor','Other','💼')).status,409);
assert.equal(editedCategory.rename.count,2);assert.equal(editedCategory.rename.pending,false);
assert.deepEqual(rows,JSON.parse(originalRows).map(r=>r[1]==='Kantor'?r.map((v,i)=>i===1?'Kantor Baru':v):r));assert.equal(writes,originalWrites+1);
assert.equal((await patch('Kantor Baru','Kantor','💼')).status,200);
assert.equal(JSON.stringify(rows),originalRows);assert.equal(writes,originalWrites+2);
console.log('PASS: shared category rename/icon edit, duplicate, invalid and stale requests rejected, member cannot edit, only historical category cells changed.');

assert.equal((await call('/api/categories','POST',b.cookie,{name:'Forbidden'})).status,403);
assert.equal((await call('/api/users','GET',b.cookie)).status,403);
assert.equal((await call('/api/users','PATCH',a.cookie,{email:member,active:false})).status,200);
assert.equal((await call('/api/transactions','GET',b.cookie)).status,401);
assert.equal((await call('/api/transactions','DELETE',a.cookie,{target:{row:12,raw:[...rows[1]]}})).status,200);assert.equal(rows.filter(r=>r[0]).length,1);
console.log('PASS: migration prevents overwrites, preserves old A:F, applies Danny to G, only allowlisted accounts, service identity, creator anti-forgery, per-owner edits, admin restrictions, revocation and admin deletion.');

// D1 staging is explicitly activated by the administrator.
assert.equal((await call('/api/users','PATCH',a.cookie,{email:member,active:true})).status,200);
const memberSession=await login(member);
const beforeStage=rows[0].slice(0,7);
occupiedH=true;assert.equal((await call('/api/staging/activate','POST',a.cookie)).status,409);assert.equal(width,7);
occupiedH=false;assert.equal((await call('/api/staging/activate','POST',memberSession.cookie)).status,403);
assert.equal((await call('/api/staging/activate','POST',a.cookie)).status,200);assert.equal(width,8);assert.equal(headers[7],'Transaction ID');assert.deepEqual(rows[0].slice(0,7),beforeStage);
assert.ok(rows[0][7]);
assert.equal((await call('/api/staging/activate','POST',a.cookie)).status,200);
let data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.ok(data.staging.active);assert.equal(data.rows.length,1);assert.equal(data.identities[0].id,rows[0][7]);
const oldId=data.identities[0].id;
const target=(data,id)=>{const i=data.identities.findIndex(t=>t.id===id);return {...data.identities[i],row:11+i,raw:data.rows[i]}};
const id=crypto.randomUUID(),id2=crypto.randomUUID(),baseWrites=writes,baseReads=reads;
failSheets=true;
let saved=await call('/api/transactions','POST',memberSession.cookie,{id,values:vals});assert.equal(saved.status,200);
data=await saved.json();assert.equal(data.staging.pending,1);assert.equal(data.rows.length,2);assert.equal(data.rows[1][6],'Ayu');
assert.equal((await call('/api/transactions','POST',memberSession.cookie,{id,values:vals})).status,200);
assert.equal((await call('/api/transactions','POST',memberSession.cookie,{id,values:[...vals.slice(0,2),'wrong',...vals.slice(3)]})).status,409);
assert.equal((await call('/api/transactions','DELETE',memberSession.cookie,{target:target(data,oldId)})).status,403);
const newer=[...vals.slice(0,2),'Edited staged',...vals.slice(3)];
saved=await call('/api/transactions','PATCH',memberSession.cookie,{target:target(data,id),values:newer});assert.equal(saved.status,200);data=await saved.json();
assert.equal((await call('/api/transactions','POST',memberSession.cookie,{id:id2,values:vals})).status,200);
data=await (await call('/api/transactions','GET',memberSession.cookie)).json();
saved=await call('/api/transactions','DELETE',memberSession.cookie,{target:target(data,id2)});assert.equal(saved.status,200);
data=await saved.json();assert.equal(data.rows.length,2);assert.equal(data.staging.pending,1);
assert.equal(writes,baseWrites);assert.equal(reads,baseReads);
assert.equal((await call('/api/staging/sync','POST',memberSession.cookie)).status,403);
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.staging.pending,1);assert.ok(data.staging.error);
failSheets=false;failWriteAfterApply=true;
await worker.scheduled({},env);
assert.equal(rows.filter(r=>r[7]===id).length,1);assert.equal(rows.find(r=>r[7]===id)[2],'Edited staged');
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.staging.pending,1);
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.staging.pending,0);assert.equal(rows.filter(r=>r[7]===id).length,1);
// Sheet direct edit + local edit creates a conflict, no automatic overwriting.
const pending=await call('/api/transactions','PATCH',memberSession.cookie,{target:target(data,id),values:vals});assert.equal(pending.status,200);
rows.find(r=>r[7]===id)[2]='Externally edited';
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.staging.conflicts,1);assert.equal(rows.find(r=>r[7]===id)[2],'Externally edited');
const conflict=data.staging.conflictItems[0];
assert.equal((await call('/api/staging/resolve','POST',memberSession.cookie,{id,rev:conflict.rev,choice:'app'})).status,403);
assert.equal((await call('/api/staging/resolve','POST',a.cookie,{id,rev:conflict.rev,choice:'app'})).status,200);
await worker.scheduled({},env);
assert.equal(rows.find(r=>r[7]===id)[2],'New');data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.staging.conflicts,0);
// Import direct spreadsheet additions and external reordering without treating row number as identity.
rows.push([serial('2026-12-04'),'Kantor','Manual',7000,'','Desember 2026','Danny']);
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.rows.length,3);
const manual=rows.find(r=>r[2]==='Manual');assert.ok(manual[7]);
rows.reverse();
assert.equal((await call('/api/transactions','DELETE',memberSession.cookie,{target:target(data,id)})).status,200);
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.equal(data.rows.length,2);assert.equal(data.staging.pending,0);assert.equal(rows.filter(r=>r[7]===id).length,0);assert.deepEqual(rows.find(r=>r[7]===oldId).slice(0,7),beforeStage);assert.equal(rows.find(r=>r[7]===manual[7])[2],'Manual');
console.log('PASS: safe H migration, D1-only CRUD while offline, owner protection, idempotent add, scheduled sync, lost acknowledgement recovery, external edits and conflicts, manual imports, row reorder, safe deletes.');

// Admin may instead accept a spreadsheet edit; stale client cannot overwrite it.
const manualId=manual[7],staleTarget=target(data,manualId);
const edited=await call('/api/transactions','PATCH',a.cookie,{target:staleTarget,values:[...vals.slice(0,2),'Local alternative',...vals.slice(3)]});assert.equal(edited.status,200);
assert.equal((await call('/api/transactions','PATCH',a.cookie,{target:staleTarget,values:vals})).status,409);
rows.find(r=>r[7]===manualId)[2]='Manual latest';
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();
const c2=data.staging.conflictItems.find(c=>c.id===manualId);assert.ok(c2);
assert.equal((await call('/api/staging/resolve','POST',a.cookie,{id:manualId,rev:c2.rev,choice:'sheet'})).status,200);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(target(data,manualId).raw[2],'Manual latest');assert.equal(data.staging.conflicts,0);
console.log('PASS: stale edit rejected, administrator can adopt spreadsheet version.');

// Realistic initial migration size (same order of magnitude as CatKeu).
db.exec('DELETE FROM catkeu_stage_rows; DELETE FROM catkeu_stage_meta;');
width=7;headers.length=7;end=1263;
rows.splice(0,rows.length,...Array.from({length:1253},(_,i)=>[serial('2023-05-01'),'Kantor','Fixture '+i,i+100,'','Mei 2023',i%2?'Ayu':'Danny']));
const beforeLarge=structuredClone(rows);
assert.equal((await call('/api/staging/activate','POST',a.cookie)).status,200);
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.equal(data.rows.length,1253);assert.equal(new Set(data.identities.map(t=>t.id)).size,1253);
assert.deepEqual(rows.map(r=>r.slice(0,7)),beforeLarge);assert.deepEqual(data.rows,beforeLarge);
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.rows.length,1253);assert.equal(data.staging.error,'');
console.log('PASS: 1,253-row migration with unchanged A:G and unique IDs.');

// A warm compact save should not re-read the entire ledger, users, icons or DDL.
const fastId=crypto.randomUUID(),largeBytes=Buffer.byteLength(JSON.stringify(data)),sheetWrites=writes,sheetReads=reads;
sqlTrace.length=0;
const fastResponse=await call('/api/transactions','POST',memberSession.cookie,{id:fastId,values:vals,compact:true});
assert.equal(fastResponse.status,200);
const fastText=await fastResponse.text(),fast=JSON.parse(fastText),fastQueries=sqlTrace.length;
assert.deepEqual(Object.keys(fast).sort(),['change','ok']);assert.equal(fast.change.id,fastId);assert.equal(fast.change.data[6],'Ayu');assert.equal(fast.change.state,'pending');
assert.ok(Buffer.byteLength(fastText)<500);assert.equal(fastQueries,4);assert.ok(!sqlTrace.some(q=>q.includes('ORDER BY seq')||q.includes('CREATE TABLE')));
assert.equal(writes,sheetWrites);assert.equal(reads,sheetReads);
const retry=await (await call('/api/transactions','POST',memberSession.cookie,{id:fastId,values:vals,compact:true})).json();
assert.deepEqual(retry,fast);
const editFast=await call('/api/transactions','PATCH',memberSession.cookie,{target:{...fast.change,raw:fast.change.data},values:newer,compact:true});
assert.equal(editFast.status,200);const changed=(await editFast.json()).change;assert.equal(changed.rev,fast.change.rev+1);assert.equal(changed.data[2],'Edited staged');
assert.equal((await call('/api/transactions','PATCH',memberSession.cookie,{target:{...fast.change,raw:fast.change.data},values:vals,compact:true})).status,409);
const fastDelete=await call('/api/transactions','DELETE',memberSession.cookie,{target:{...changed,raw:changed.data},compact:true});
assert.equal(fastDelete.status,200);assert.equal((await fastDelete.json()).change.data,null);
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.equal(data.rows.length,1253);assert.equal(data.staging.pending,0);
console.log('PASS: warm compact save: '+fastQueries+' database queries, '+Buffer.byteLength(fastText)+' bytes vs '+largeBytes+' bytes full snapshot; retry, edit, delete and stale revision checks.');


// Large category rename: include all users, every year, and pending additions; leave unrelated categories untouched.
rows[0][1]='Parkir';
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();
const staleRenameTarget=target(data,data.identities[1].id),beforeRename=structuredClone(rows);
const renameStart=writeRequests.length;
const largeRename=await patch('Kantor','Keperluan Kantor','💼');
assert.equal(largeRename.status,200);const largeResult=await largeRename.json();
assert.deepEqual(largeResult.rename,{count:1252,pending:false});
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.equal(data.rows.filter(r=>r[1]==='Keperluan Kantor').length,1252);
assert.equal(data.rows.filter(r=>r[1]==='Parkir').length,1);
assert.deepEqual(rows,beforeRename.map(r=>r[1]==='Kantor'?r.map((v,i)=>i===1?'Keperluan Kantor':v):r));
assert.ok(writeRequests.slice(renameStart).every(r=>r.updateCells?.start.columnIndex===1&&r.updateCells.rows[0].values.length===1&&r.updateCells.fields==='userEnteredValue'));
assert.equal((await call('/api/transactions','PATCH',a.cookie,{target:staleRenameTarget,values:vals,compact:true})).status,409);
// A lost Google acknowledgement never undoes the D1 rename; hourly sync verifies applied change.
failWriteAfterApply=true;
const retryRename=await patch('Keperluan Kantor','Operasional Kantor','💼');assert.equal(retryRename.status,200);
assert.deepEqual((await retryRename.json()).rename,{count:1252,pending:true});
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.equal(data.rows.filter(r=>r[1]==='Operasional Kantor').length,1252);assert.equal(data.staging.pending,1252);
await worker.scheduled({},env);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(data.staging.pending,0);
assert.equal(rows.filter(r=>r[1]==='Operasional Kantor').length,1252);
// Failed preflight does not change names or data.
failSheets=true;
assert.equal((await patch('Operasional Kantor','Kantor Offline','💼')).status,409);
assert.ok((await (await call('/api/categories','GET',a.cookie)).json()).categories.includes('Operasional Kantor'));
failSheets=false;
console.log('PASS: 1,252 historical categories renamed atomically in D1 and only B in Sheets; unrelated data and creator/IDs preserved, stale revisions rejected, lost acknowledgement retry and offline preflight safe.');

// Optional subcategories: preserve physical H identities, add I only when safe.
const subPath='/api/subcategories',parent='Operasional Kantor';
const subcall=(method,body,cookie=a.cookie)=>call(subPath,method,cookie,body);
assert.equal((await subcall('POST',{category:parent,name:'ATK'},memberSession.cookie)).status,403);
assert.equal((await subcall('POST',{category:'Tidak ada',name:'ATK'})).status,400);
assert.equal((await subcall('POST',{category:parent,name:'ATK',icon:'✏️'})).status,200);
assert.equal((await subcall('POST',{category:parent,name:'atk'})).status,409);
assert.equal((await subcall('POST',{category:'Parkir',name:'ATK'})).status,200);
assert.equal((await subcall('POST',{category:'Parkir',name:'Mobil'})).status,200);
const beforeI=structuredClone(rows);
occupiedI=true;let writesBeforeI=writes;
await worker.scheduled({},env);
assert.equal(width,8);assert.equal(writes,writesBeforeI);
assert.deepEqual(rows,beforeI);
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.match(data.staging.error,/Kolom I/);
occupiedI=false;
await worker.scheduled({},env);
assert.equal(width,9);assert.equal(headers[7],'Transaction ID');assert.equal(headers[8],'Subkategori');
assert.deepEqual(rows.map(r=>r.slice(0,8)),beforeI);
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.equal(data.staging.error,'');assert.equal(data.rows.length,beforeI.length);
assert.ok(data.rows.every(r=>r.length===7));assert.equal(data.subcategories.length,3);
const subId=crypto.randomUUID(),subVals=[serial('2026-12-29'),parent,'Pulpen',17000,'','Desember 2026'];
assert.equal((await call('/api/transactions','POST',memberSession.cookie,{id:subId,values:subVals,subcategory:'Mobil',compact:true})).status,400);
const newSub=await call('/api/transactions','POST',memberSession.cookie,{id:subId,values:subVals,subcategory:'ATK',compact:true});
assert.equal(newSub.status,200);const newChange=(await newSub.json()).change;
assert.equal(newChange.data[6],'Ayu');assert.equal(newChange.data[7],'ATK');
assert.equal((await call('/api/transactions','POST',memberSession.cookie,{id:subId,values:subVals,subcategory:'ATK',compact:true})).status,200);
await worker.scheduled({},env);
assert.deepEqual(rows.find(r=>r[7]===subId),[...subVals,'Ayu',subId,'ATK']);
data=await (await call('/api/transactions','GET',a.cookie)).json();assert.equal(target(data,subId).raw[7],'ATK');
assert.equal((await subcall('PATCH',{category:parent,name:'ATK',newName:'Perlengkapan'})).status,200);
assert.equal(rows.find(r=>r[7]===subId)[8],'Perlengkapan');
assert.equal((await (await subcall('GET')).json()).subcategories.find(x=>x.category===parent&&x.name==='Perlengkapan').icon,'✏️');
assert.equal(rows.find(r=>r[7]===subId)[6],'Ayu');
assert.ok((await (await subcall('GET')).json()).subcategories.some(x=>x.category==='Parkir'&&x.name==='ATK'));
assert.equal((await patch(parent,'Kantor Akhir','💼')).status,200);
data=await (await call('/api/transactions','GET',a.cookie)).json();
assert.ok(data.subcategories.some(x=>x.category==='Kantor Akhir'&&x.name==='Perlengkapan'&&x.icon==='✏️'));
assert.deepEqual(rows.find(r=>r[7]===subId).slice(6),['Ayu',subId,'Perlengkapan']);
const subTarget=target(data,subId);
assert.equal((await subcall('DELETE',{category:'Kantor Akhir',name:'Perlengkapan'})).status,200);
const legacyEdit=await call('/api/transactions','PATCH',memberSession.cookie,{target:subTarget,values:[...subVals.slice(0,1),'Kantor Akhir','Pulpen baru',...subVals.slice(3)],subcategory:'Perlengkapan',compact:true});
assert.equal(legacyEdit.status,200);const legacyChange=(await legacyEdit.json()).change;
assert.equal(legacyChange.data[7],'Perlengkapan');
const cleared=await call('/api/transactions','PATCH',memberSession.cookie,{target:{...legacyChange,raw:legacyChange.data},values:[...subVals.slice(0,1),'Kantor Akhir','Pulpen baru',...subVals.slice(3)],subcategory:'',compact:true});
assert.equal(cleared.status,200);assert.equal((await cleared.json()).change.data.length,7);
await worker.scheduled({},env);
assert.equal(rows.find(r=>r[7]===subId)[8],'');
console.log('PASS: safe I migration, occupied column protection, optional legacy rows, scoped references, member checks, idempotence, syncing H/I, subcategory rename, parent rename, historical deletion and clearing.');
// Scanned receipts accept only ref-validated subcategories and preserve the actor.
const parkVals=[serial('2026-12-29'),'Parkir','Parkir dari nota',5000,'','Desember 2026'];
const scanId=crypto.randomUUID(),scanTx=crypto.randomUUID(),badScan={id:scanId,rows:[{id:scanTx,values:parkVals,subcategory:'Bensin'}]};
assert.equal((await call('/api/receipts','POST',memberSession.cookie,badScan)).status,400);
const okScan={...badScan,rows:[{id:scanTx,values:parkVals,subcategory:'Mobil'}]};
assert.equal((await call('/api/receipts','POST',memberSession.cookie,okScan)).status,200);
assert.equal((await call('/api/receipts','POST',memberSession.cookie,okScan)).status,200);
await worker.scheduled({},env);
assert.deepEqual(rows.find(r=>r[7]===scanTx),[...parkVals,'Ayu',scanTx,'Mobil']);
console.log('PASS: receipt subcategory validation, atomic/idempotent insertion and I sync.');

// Icon-only changes are reference metadata, never transaction or spreadsheet changes.
const rowBeforeIcon=structuredClone(rows),ledgerBeforeIcon=db.prepare('SELECT * FROM catkeu_stage_rows ORDER BY seq').all(),writesBeforeIcon=writes,readsBeforeIcon=reads;
assert.equal((await subcall('PATCH',{category:'Parkir',name:'Mobil',icon:'🚗'},memberSession.cookie)).status,403);
assert.equal((await subcall('PATCH',{category:'Parkir',name:'Mobil',icon:'<script>'})).status,400);
assert.equal((await subcall('POST',{category:'Parkir',name:'Motor',icon:'<script>'})).status,400);
assert.equal((await subcall('PATCH',{category:'Parkir',name:'Mobil',icon:'🚙'})).status,400);
assert.equal((await subcall('PATCH',{category:'Parkir',name:'Mobil',icon:'🏍️'})).status,200);
const visibleIcons=(await (await subcall('GET',undefined,memberSession.cookie)).json()).subcategories;
assert.equal(visibleIcons.find(x=>x.category==='Parkir'&&x.name==='Mobil').icon,'🏍️');
assert.deepEqual(rows,rowBeforeIcon);assert.deepEqual(db.prepare('SELECT * FROM catkeu_stage_rows ORDER BY seq').all(),ledgerBeforeIcon);
assert.equal(writes,writesBeforeIcon);assert.equal(reads,readsBeforeIcon);
assert.equal((await (await call('/api/transactions','GET',memberSession.cookie)).json()).subcategories.find(x=>x.name==='Mobil').icon,'🏍️');
console.log('PASS: legacy icon schema upgrade, shared custom icon, rename preservation, validation, permission and no transaction/Sheet modifications.');
// A real v44 reference already present before upgrade remains unchanged.
const legacyDb=new DatabaseSync(':memory:');
legacyDb.exec("CREATE TABLE catkeu_subcategories (category TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY(category,name)); INSERT INTO catkeu_subcategories VALUES ('Transportasi','Bensin')");
const legacyEnv={DB:{prepare(sql){return {run:async()=>legacyDb.prepare(sql).run(),all:async()=>({results:legacyDb.prepare(sql).all()})}}}};
const {readSubcategories}=await import('./subcategories.mjs');
assert.deepEqual(await readSubcategories(legacyEnv),[{category:'Transportasi',name:'Bensin',icon:'⛽'}]);
assert.deepEqual(await readSubcategories(legacyEnv),[{category:'Transportasi',name:'Bensin',icon:'⛽'}]);
assert.equal(legacyDb.prepare('SELECT COUNT(*) AS n FROM catkeu_subcategories').get().n,1);
legacyDb.close();
console.log('PASS: existing v44 reference preserved and receives an automatic default icon.');
