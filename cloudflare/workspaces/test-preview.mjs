import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import gateway,{WorkspaceTenant} from './gateway.mjs';
import {createSqlAdapter} from './sql-adapter.mjs';
import {seal,unseal} from './security.mjs';
import {serial,HEADERS} from '../../model.js';
const origin='https://preview.example.test';
function storage(){
 const local=new DatabaseSync(':memory:'),kv=new Map();let alarm=null;
 return {kv,local,async get(k){return kv.get(k)},async put(k,v){kv.set(k,structuredClone(v))},async delete(k){kv.delete(k)},async getAlarm(){return alarm},async setAlarm(v){alarm=v},async deleteAlarm(){alarm=null},async deleteAll(){kv.clear();alarm=null;for(const t of local.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all())local.exec('DROP TABLE "'+t.name.replaceAll('"','""')+'"') },
  sql:{exec(query,...bindings){const stmt=local.prepare(query);const result=stmt.columns().length?stmt.all(...bindings):[...(stmt.run(...bindings),[])];return {toArray:()=>result,one:()=>result[0]}}},
  transactionSync(fn){local.exec('BEGIN');try{const x=fn();local.exec('COMMIT');return x}catch(e){local.exec('ROLLBACK');throw e}}};
}
const registryStorage=storage(),tenants=new Map(),tenantStorage=new Map();
const env={WORKSPACE_PREVIEW:'1',WORKSPACE_REGISTRY_DB:createSqlAdapter(registryStorage),WORKSPACE_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64'),GOOGLE_CLIENT_ID:'123456-test-client',GOOGLE_PICKER_API_KEY:'  test-picker-key  ',GOOGLE_CLIENT_SECRET:'test-client-secret',APP_ORIGIN:origin,ASSETS:{fetch:async()=>new Response('<html><head></head><body>preview shell</body></html>')},WORKSPACE_TENANTS:{idFromName:id=>id,get(id){if(!tenants.has(id)){const s=storage();tenantStorage.set(id,s);tenants.set(id,new WorkspaceTenant({storage:s},env))}return tenants.get(id)}}};
const users={dave:{sub:'dave',email:'dave@example.test',email_verified:true,name:'Dave'},eve:{sub:'eve',email:'eve@example.test',email_verified:true,name:'Eve'},alice:{sub:'alice',email:'alice@example.test',email_verified:true,name:'Alice 李'},bob:{sub:'bob',email:'bob@example.test',email_verified:true,name:'Bob'},carol:{sub:'carol',email:'carol@example.test',email_verified:true,name:'Carol'},recycled:{sub:'other-alice',email:'alice@example.test',email_verified:true,name:'Other Alice'}};
const files=new Map(),sheets=new Map(),media=new Map(),writes=[];let fileCounter=0,loseCreate=false;
const j=(v,status=200)=>Response.json(v,{status});
const ownerFiles=(account)=>[...files.values()].filter(f=>f.account===account);
globalThis.fetch=async(input,options={})=>{
 const url=new URL(input),method=options.method||'GET',headers=new Headers(options.headers),token=headers.get('authorization')?.replace(/^Bearer /i,'');
 if(url.hostname==='oauth2.googleapis.com'){
  const p=new URLSearchParams(options.body),code=p.get('code')||p.get('refresh_token')?.replace('refresh-','');
  assert.ok(users[code]);
  return j({access_token:'access-'+code,refresh_token:'refresh-'+code,expires_in:3600,scope:'openid email profile https://www.googleapis.com/auth/drive.file'});
 }
 const account=token?.replace('access-','');assert.ok(users[account],token);
 if(url.hostname==='openidconnect.googleapis.com')return j(users[account]);
 if(url.hostname==='www.googleapis.com'){
  if(url.pathname==='/drive/v3/files'&&method==='GET'){
   const q=url.searchParams.get('q');return j({files:ownerFiles(account).filter(f=>q?.includes("'"+f.appProperties?.catkeuWorkspace+"'")&&q?.includes("'"+f.appProperties?.catkeuKind+"'"))});
  }
  if(url.pathname==='/drive/v3/files'&&method==='POST'){
   const body=JSON.parse(options.body),id='file-resource-'+(++fileCounter),f={...body,id,account,ownedByMe:true,trashed:false,capabilities:{canEdit:true,canAddChildren:true}};
   files.set(id,f);if(body.mimeType.includes('spreadsheet'))sheets.set(id,{title:body.name,sheetTitle:'Sheet1',headers:[],rows:[],width:0,end:11,account});
   if(loseCreate){loseCreate=false;throw Error('lost ack')};return j(f);
  }
  if(url.pathname==='/drive/v3/files/generateIds')return j({ids:['photo-resource-'+(++fileCounter)]});
  if(url.pathname==='/upload/drive/v3/files'&&method==='POST'){
   const text=await options.body.text(),m=JSON.parse(text.match(/\r\n\r\n(\{[^\r\n]+\})\r\n/)[1]);assert.equal(files.get(m.parents[0]).account,account);
   const f={...m,account,ownedByMe:true,trashed:false};files.set(m.id,f);media.set(m.id,new Uint8Array([255,216,255,217]));return j(f);
  }
  const id=url.pathname.split('/').at(-1),file=files.get(id);
  if(!file||file.account!==account)return j({},404);
  if(url.searchParams.get('alt')==='media')return new Response(media.get(id));
  return j(file);
 }
 assert.equal(url.hostname,'sheets.googleapis.com');
 const id=decodeURIComponent(url.pathname.split('/')[3].split(':')[0]),s=sheets.get(id);
 if(!s||s.account!==account)return j({},403);
 if(method==='POST'){
  writes.push({account,id});
  for(const r of JSON.parse(options.body).requests){
   if(r.updateSheetProperties)s.sheetTitle=r.updateSheetProperties.properties.title;
   if(r.addTable){s.width=r.addTable.table.range.endColumnIndex;s.end=r.addTable.table.range.endRowIndex;s.headers=r.addTable.table.columnProperties.map(c=>c.columnName)}
   if(r.updateTable){s.width=r.updateTable.table.range.endColumnIndex;s.end=r.updateTable.table.range.endRowIndex}
   if(r.updateCells?.fields==='userEnteredValue'){const u=r.updateCells;u.rows.forEach((row,i)=>{const target=u.start.rowIndex+i===9?s.headers:(s.rows[u.start.rowIndex+i-10]??=[]);row.values.forEach((v,col)=>target[u.start.columnIndex+col]=v.userEnteredValue?.stringValue??v.userEnteredValue?.numberValue??'')})}
  }
  return j({});
 }
 if(url.pathname.includes('/values/')){
  const range=decodeURIComponent(url.pathname.split('/values/')[1]);const m=range.match(/!([A-Z])(\d+):([A-Z])(\d+)/);
  if(!m)return j({values:[s.headers,...s.rows].filter(r=>r.some(v=>v!==''&&v!=null))});
  const [,a,start,b,end]=m,values=Array.from({length:Number(end)-Number(start)+1},(_,i)=>{const row=Number(start)+i;return (row===10?s.headers:s.rows[row-11]||[]).slice(a.charCodeAt(0)-65,b.charCodeAt(0)-64)});
  while(values.length&&!values.at(-1).some(v=>v!==''&&v!=null))values.pop();return j({values});
 }
 return j({properties:{title:s.title},sheets:[{properties:{title:s.sheetTitle,sheetId:1,gridProperties:{rowCount:1000,columnCount:26}},tables:s.width?[{name:'TransaksiPengeluaran',tableId:'table',range:{sheetId:1,startRowIndex:9,startColumnIndex:0,endColumnIndex:s.width,endRowIndex:s.end}}]:[]}]});
};
const selectedTabs=new Map();
const call=(path,{method='GET',cookie='',body,headers={}}={})=>gateway.fetch(new Request(origin+path,{method,headers:{cookie,origin,'x-catkeu-workspace':selectedTabs.get(cookie)||'',...(body instanceof URLSearchParams?{'content-type':'application/x-www-form-urlencoded'}:body instanceof Uint8Array?{'content-type':'image/jpeg'}:body?{'content-type':'application/json'}:{}),...headers},...(body?{body:body instanceof URLSearchParams||body instanceof Uint8Array?body:JSON.stringify(body)}:{})}),env);
function cookies(r){return r.headers.getSetCookie().map(x=>x.split(';')[0])}
async function login(account){const r=await call('/auth/login');const oauth=new URL(r.headers.get('location'));assert.equal(oauth.searchParams.get('scope'),'openid email profile');assert.equal(oauth.searchParams.get('code_challenge_method'),'S256');const f=cookies(r)[0];const cb=await call('/auth/callback?code='+account+'&state='+oauth.searchParams.get('state'),{cookie:f});assert.equal(cb.headers.get('location'),'/workspace');return cookies(cb).find(x=>x.startsWith('__Host-catkeu_workspace_session='))}
async function beginSetup(cookie,name){const r=await call('/workspace/create',{cookie,method:'POST',body:new URLSearchParams({name,source:'new'})});assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/workspace');const page=await call('/workspace',{cookie});assert.ok((await page.text()).includes('href="/auth/workspace/setup"'));assert.ok(page.headers.get('content-security-policy').includes("form-action 'self'"));return call('/auth/workspace/setup',{cookie})}
async function setupCallback(r,cookie,account){const u=new URL(r.headers.get('location'));assert.ok(u.searchParams.get('scope').includes('drive.file'));return call('/auth/callback?code='+account+'&state='+u.searchParams.get('state'),{cookie:cookie+'; '+cookies(r)[0]})}
const a=await login('alice'),b=await login('bob');
assert.equal((await call('/api/transactions',{cookie:a})).status,401);
assert.equal(files.size,0);
assert.equal((await call('/auth/workspace/setup',{cookie:a})).status,404);
assert.equal((await call('/auth/workspace/setup')).status,401);
// A no-referrer policy on an HTML form can cause Chromium to send Origin: null.
// Preserve the same-origin form Origin and reject all foreign/null origins.
assert.equal((await call('/workspace',{cookie:a})).headers.get('referrer-policy'),'same-origin');
for(const badOrigin of ['null','https://evil.example.test','']){
 assert.equal((await call('/workspace/create',{cookie:a,method:'POST',headers:{origin:badOrigin},body:new URLSearchParams({name:'Blocked'})})).status,403);
}
for(const fields of [{name:'No choice'},{name:'Invalid',source:'invalid'}]){
 const r=await call('/workspace/create',{cookie:a,method:'POST',body:new URLSearchParams(fields)});
 assert.equal(r.headers.get('location'),'/workspace?error=source');
}
const choiceMarkup=await (await call('/workspace',{cookie:a})).text();
assert.match(choiceMarkup,/type="radio" name="source" value="new" required/);
assert.match(choiceMarkup,/type="radio" name="source" value="existing" required/);
assert.doesNotMatch(choiceMarkup,/name="source"[^>]*checked/);
const notice=await call('/workspace/privacy');assert.equal(notice.status,200);
const noticeText=await notice.text();assert.match(noticeText,/Limited Use/);assert.match(noticeText,/Kebijakan privasi CatKeu/);
assert.equal(files.size,0);
assert.equal(registryStorage.local.prepare('SELECT count(*) AS n FROM workspace_registry').get().n,0);
const begin=await beginSetup(a,'Alice Private');
assert.equal(files.size,0);
assert.equal((await setupCallback(begin,a,'bob')).headers.get('location'),'/workspace?error=account');
assert.equal(files.size,0);
const first=await beginSetup(a,'Alice Private');loseCreate=true;
assert.equal((await setupCallback(first,a,'alice')).headers.get('location'),'/workspace?error=provision');
assert.equal(files.size,1);
const retry=await call('/auth/workspace/setup',{cookie:a});
assert.equal((await setupCallback(retry,a,'alice')).headers.get('location'),'/');
assert.equal(files.size,2);
assert.equal((await setupCallback(await beginSetup(b,'Bob Private'),b,'bob')).headers.get('location'),'/');
assert.equal(files.size,4);
const wa=registryStorage.local.prepare('SELECT * FROM workspace_registry WHERE owner_sub=?').get('alice'),wb=registryStorage.local.prepare('SELECT * FROM workspace_registry WHERE owner_sub=?').get('bob');
assert.notEqual(wa.id,wb.id);assert.notEqual(wa.spreadsheet_id,wb.spreadsheet_id);
selectedTabs.set(a,wa.id);selectedTabs.set(b,wb.id);
assert.ok((await (await call('/',{cookie:a})).text()).includes('content="'+wa.id+'"'));
assert.equal((await call('/api/transactions',{cookie:a,headers:{'x-catkeu-workspace':wb.id}})).status,409);
assert.equal((await call('/api/transactions',{cookie:a})).status,200);
assert.equal((await call('/api/transactions',{cookie:b})).status,200);
const get=async cookie=>(await (await call('/api/transactions',{cookie})).json());
assert.deepEqual((await get(a)).rows,[]);assert.deepEqual((await get(b)).rows,[]);
const id=crypto.randomUUID(),tx=[serial('2026-12-30'),'Kantor','Alice private transaction',25000,'','Desember 2026'];
const added=await call('/api/transactions',{cookie:a,method:'POST',body:{id,values:tx,compact:true}});assert.equal(added.status,200,await added.clone().text());
const change=(await added.json()).change;assert.equal(change.data[6],'Alice 李');assert.equal((await get(a)).rows.length,1);assert.equal((await get(b)).rows.length,0);
assert.equal((await call('/workspace/select',{cookie:b,method:'POST',body:new URLSearchParams({id:wa.id})})).headers.get('location'),'/workspace?error=denied');
assert.equal((await call('/api/transactions',{cookie:b,headers:{'x-catkeu-internal-identity':JSON.stringify({sub:'alice',email:'alice@example.test',email_verified:true,name:'Alice'}),'x-workspace-id':wa.id}})).status,200);
assert.equal((await get(b)).rows.length,0);
const target={id,rev:change.rev,raw:change.data,row:11};
assert.equal((await call('/api/transactions',{cookie:b,method:'DELETE',body:{target}})).status,409);
assert.equal((await call('/api/categories',{cookie:a,method:'POST',body:{name:'Alice only',icon:'🧺'}})).status,200);
assert.ok((await get(a)).categories.includes('Alice only'));assert.ok(!(await get(b)).categories.includes('Alice only'));
const photoId=crypto.randomUUID(),photo=new Uint8Array([255,216,255,217]);
assert.equal((await call('/api/attachments?transaction='+id+'&id='+photoId,{cookie:a,method:'POST',body:photo})).status,200);
assert.equal((await call('/api/attachments/file?transaction='+id+'&id='+photoId,{cookie:b})).status,404);
assert.equal((await call('/api/attachments/file?transaction='+id+'&id='+photoId,{cookie:a})).status,200);
assert.equal((await call('/api/staging/sync',{cookie:a,method:'POST'})).status,200);
assert.equal(sheets.get(wa.spreadsheet_id).rows[0][2],'Alice private transaction');assert.equal(sheets.get(wb.spreadsheet_id).rows.length,0);
assert.ok(tenantStorage.get(wa.id).kv.get('owner-tokens').includes('.'));assert.ok(!tenantStorage.get(wa.id).kv.get('owner-tokens').includes('refresh-alice'));
assert.equal((await call('/api/users',{cookie:a,method:'POST',body:{name:'Carol',email:users.carol.email}})).status,200);
const c=await login('carol');selectedTabs.set(c,wa.id);assert.equal((await call('/workspace/select',{cookie:c,method:'POST',body:new URLSearchParams({id:wa.id})})).headers.get('location'),'/');
assert.equal((await get(c)).me.name,'Carol');assert.equal((await get(c)).rows.length,1);
assert.equal((await setupCallback(await beginSetup(c,'Carol Private'),c,'carol')).headers.get('location'),'/');
const wc=registryStorage.local.prepare('SELECT * FROM workspace_registry WHERE owner_sub=?').get('carol');
assert.equal((await call('/api/transactions',{cookie:c})).status,409); // old tab pinned to Alice
assert.equal((await call('/api/transactions',{cookie:c,method:'POST',body:{id:crypto.randomUUID(),values:tx}})).status,409);
selectedTabs.set(c,wc.id);assert.deepEqual((await get(c)).rows,[]);
assert.equal((await call('/workspace/select',{cookie:c,method:'POST',body:new URLSearchParams({id:wa.id})})).headers.get('location'),'/');selectedTabs.set(c,wa.id);
assert.equal((await call('/api/users',{cookie:c,method:'POST',body:{name:'Bob',email:users.bob.email}})).status,403);
assert.equal((await call('/api/users',{cookie:a,method:'PATCH',body:{email:users.carol.email,active:false}})).status,200);
assert.equal((await call('/api/transactions',{cookie:c})).status,403);
assert.equal((await call('/api/transactions',{cookie:a,method:'POST',headers:{origin:'https://evil.example.test'},body:{id:crypto.randomUUID(),values:tx}})).status,403);
assert.equal((await gateway.fetch(new Request(origin+'/api/transactions'),{...env,DB:env.WORKSPACE_REGISTRY_DB})).status,503);
const aStorage=tenantStorage.get(wa.id),credentials=await unseal(env,aStorage.kv.get('owner-tokens'),'workspace:'+wa.id);
await aStorage.put('owner-tokens',await seal(env,{...credentials,expires:0},'workspace:'+wa.id));
await tenants.get(wa.id).alarm();
await call('/api/attachments/file?transaction='+id+'&id='+photoId,{cookie:a});
assert.ok((await unseal(env,aStorage.kv.get('owner-tokens'),'workspace:'+wa.id)).expires>Date.now());assert.ok(await tenantStorage.get(wa.id).getAlarm());
assert.ok(writes.every(w=>sheets.get(w.id).account===w.account));
console.log('PASS: two verified accounts, explicit limited Drive consent, lost create acknowledgement recovery, isolated Google files and ledger, scoped categories, cross-workspace denied, attachments and sync, encrypted owner tokens, invitations and revocation, CSRF and production binding guards.');

// Existing file: consent alone must not create or mutate any Drive file.
const d=await login('dave'),e=await login('eve');
async function existingStart(cookie,account){
 await call('/workspace/create',{cookie,method:'POST',body:new URLSearchParams({name:account+' existing',source:'existing'})});
 const before=files.size,cb=await setupCallback(await call('/auth/workspace/setup',{cookie}),cookie,account);
 assert.equal(cb.headers.get('location'),'/workspace/picker');
 assert.equal(files.size,before);
 const pickerPage=await call('/workspace/picker',{cookie});
 assert.equal(pickerPage.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
 assert.ok((await pickerPage.text()).includes('Pilih dari Google Drive'));
}
await existingStart(d,'dave');await existingStart(e,'eve');
const dr=registryStorage.local.prepare('SELECT * FROM workspace_registry WHERE owner_sub=?').get('dave');
const existingId='manual-spreadsheet-dave',badId='bad-spreadsheet-dave',blankId='blank-spreadsheet-eve';
function seed(id,account,rows,width=9,headers=[...HEADERS,'Created By','Transaction ID','Subkategori']){
 files.set(id,{id,name:id,mimeType:'application/vnd.google-apps.spreadsheet',account,ownedByMe:true,trashed:false,capabilities:{canEdit:true}});
 sheets.set(id,{title:id,sheetTitle:width?'Pengeluaran':'Sheet1',headers,rows,width,end:Math.max(11,10+rows.length),account});
}
seed(existingId,'dave',[[serial('2026-12-30'),'Kantor','Saved before CatKeu',20000,'','Desember 2026','Dave',crypto.randomUUID(),'']]);
seed(badId,'dave',[['existing incompatible data']],0,[]);
seed(blankId,'eve',[],0,[]);
const validate=(cookie,id,link='')=>call('/workspace/validate-sheet',{cookie,method:'POST',body:{id,link}});
const attach=(cookie,id,fingerprint,confirmed=true)=>call('/workspace/attach-sheet',{cookie,method:'POST',body:{id,fingerprint,confirmed}});
const pickerConfig=await call('/workspace/picker-config',{cookie:d,method:'POST',body:{}});
assert.equal(pickerConfig.status,200);
assert.equal((await pickerConfig.json()).developerKey,'test-picker-key');
const before=files.size,writesBefore=writes.length;
assert.equal((await validate(d,badId)).status,409);
assert.equal((await validate(d,blankId)).status,403);
assert.equal((await validate(d,existingId,'https://docs.google.com/spreadsheets/d/'+badId+'/edit')).status,400);
assert.equal((await validate(d,wa.spreadsheet_id)).status,403);
let plan=await (await validate(d,existingId)).json();assert.equal(plan.count,1);assert.equal(plan.mode,'compatible');
assert.equal(files.size,before);assert.equal(writes.length,writesBefore);
assert.equal((await attach(d,existingId,plan.fingerprint,false)).status,400);
sheets.get(existingId).rows[0][2]='Updated outside CatKeu';
assert.equal((await attach(d,existingId,plan.fingerprint)).status,409);
plan=await (await validate(d,existingId)).json();
const original=structuredClone(sheets.get(existingId).rows);
const attached=await attach(d,existingId,plan.fingerprint);assert.equal(attached.status,200,await attached.clone().text());
assert.equal(files.size,before+1);assert.deepEqual(sheets.get(existingId).rows,original);
selectedTabs.set(d,dr.id);assert.equal((await get(d)).rows[0][2],'Updated outside CatKeu');
assert.equal((await validate(d,badId)).status,403);
assert.equal((await setupCallback(await call('/auth/workspace/setup',{cookie:d}),d,'dave')).headers.get('location'),'/');
assert.equal(files.size,before+1);
const ep=await (await validate(e,blankId)).json();assert.equal(ep.mode,'empty');
assert.equal((await attach(e,blankId,ep.fingerprint)).status,200);
assert.equal(sheets.get(blankId).width,9);
assert.equal(files.size,before+2);
console.log('PASS: existing sheet selection, no premature writes, cross-account and link mismatch rejection, incompatible data preserved, stale confirmation blocked, existing rows preserved, reconnect idempotent, empty sheet initialization.');


// Owner-only deletion; fresh Google identity, exact confirmation, no Drive mutation.
const deleteForm=(cookie,w,confirm='HAPUS',headers={})=>call('/workspace/delete',{cookie,method:'POST',body:new URLSearchParams({id:w.id,confirm}),headers});
async function verifyDelete(cookie,account){
 const start=await call('/auth/workspace/delete',{cookie});
 assert.equal(start.status,303);
 const u=new URL(start.headers.get('location'));assert.equal(u.searchParams.get('scope'),'openid email profile');
 return call('/auth/callback?code='+account+'&state='+u.searchParams.get('state'),{cookie:cookie+'; '+cookies(start)[0]});
}
assert.equal((await deleteForm(b,wa)).status,400);
assert.equal((await deleteForm(a,wa,'not-confirmed')).status,400);
assert.equal((await deleteForm(a,wa,'HAPUS',{origin:'https://evil.example.test'})).status,403);
assert.equal((await deleteForm(a,wa)).headers.get('location'),'/workspace/delete'); // no fresh verification
assert.equal((await verifyDelete(a,'bob')).headers.get('location'),'/workspace?error=account');
assert.equal((await verifyDelete(a,'alice')).headers.get('location'),'/workspace/delete');
const pendingId=crypto.randomUUID();assert.equal((await call('/api/transactions',{cookie:a,method:'POST',body:{id:pendingId,values:tx}})).status,200);
const refused=await deleteForm(a,wa);assert.match(await refused.text(),/belum dilakukan/);
assert.equal((await get(a)).rows.length,2);
assert.equal((await deleteForm(a,wa)).headers.get('location'),'/workspace/delete'); // challenge consumed
assert.equal((await call('/api/staging/sync',{cookie:a,method:'POST'})).status,200);
assert.equal((await verifyDelete(a,'alice')).headers.get('location'),'/workspace/delete');
registryStorage.local.prepare('UPDATE workspace_delete_challenges SET expires_at=0 WHERE workspace_id=?').run(wa.id);
assert.equal((await deleteForm(a,wa)).headers.get('location'),'/workspace/delete');
const pendingPhoto=crypto.randomUUID();
aStorage.local.prepare("INSERT INTO catkeu_attachments (id,tx_id,drive_id,state,created) VALUES (?,?,?,'pending',?)").run(pendingPhoto,id,'pending-photo-resource',Date.now());
assert.equal((await verifyDelete(a,'alice')).headers.get('location'),'/workspace/delete');
assert.match(await (await deleteForm(a,wa)).text(),/lampiran yang belum selesai/);
aStorage.local.prepare('DELETE FROM catkeu_attachments WHERE id=?').run(pendingPhoto);
const oldSetup=await call('/auth/workspace/setup',{cookie:a});
assert.equal((await verifyDelete(a,'alice')).headers.get('location'),'/workspace/delete');
const preserved=structuredClone(sheets.get(wa.spreadsheet_id)),fileCount=files.size,writeCount=writes.length;
const done=await deleteForm(a,wa);assert.match(await done.text(),/Workspace telah dihapus/);
assert.equal((await call('/api/transactions',{cookie:a})).status,401);
assert.equal(registryStorage.local.prepare('SELECT count(*) AS n FROM workspace_registry WHERE id=?').get(wa.id).n,0);
assert.equal(registryStorage.local.prepare('SELECT count(*) AS n FROM workspace_sessions WHERE subject=?').get('alice').n,0);
for(const table of ['workspace_closing','workspace_invites','workspace_members','workspace_setup_choices','workspace_delete_challenges'])assert.equal(registryStorage.local.prepare('SELECT count(*) AS n FROM '+table+' WHERE workspace_id=?').get(wa.id).n,0);
assert.equal(aStorage.kv.size,0);assert.equal(await aStorage.getAlarm(),null);
assert.equal(aStorage.local.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n,0);
assert.deepEqual(sheets.get(wa.spreadsheet_id),preserved);assert.equal(files.size,fileCount);assert.equal(writes.length,writeCount);
assert.equal((await call('/api/transactions',{cookie:b})).status,200);
assert.equal((await call('/api/transactions',{cookie:c})).status,401); // shared session selection cleared
const stale=await tenants.get(wa.id).fetch(new Request('https://workspace.internal/provision',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workspace:{id:wa.id,name:wa.name,owner_sub:'alice',source:'new'},identity:users.alice,tokens:{access_token:'access-alice',refresh_token:'refresh-alice',expires_in:3600,scope:'openid email profile https://www.googleapis.com/auth/drive.file'}})}));
assert.equal(stale.status,409);assert.equal(aStorage.kv.size,0);assert.equal(files.size,fileCount);
assert.equal((await setupCallback(oldSetup,a,'alice')).headers.get('location'),'/workspace?error=provision');
const anew=await login('alice');assert.match(await (await call('/workspace',{cookie:anew})).text(),/Pilih sumber data/);
console.log('PASS: fresh owner verification, confirmation, CSRF, single-use challenge, pending-data guard, SQL/KV/token/session removal, preserved Google files, other workspace unaffected, stale provisioning denied.');

// Lost response after a completed purge: workspace remains inaccessible and can
// be reclaimed only after the retry delay, without recreating or touching files.
const we=registryStorage.local.prepare('SELECT * FROM workspace_registry WHERE owner_sub=?').get('eve');
selectedTabs.set(e,we.id);const et=tenants.get(we.id),efetch=et.fetch.bind(et);
et.fetch=async req=>{const v=await efetch(req);if(new URL(req.url).pathname==='/purge'&&v.ok)throw Error('simulated lost purge response');return v};
assert.equal((await verifyDelete(e,'eve')).headers.get('location'),'/workspace/delete');
assert.equal((await deleteForm(e,we)).status,503);
assert.equal((await call('/api/transactions',{cookie:e})).status,403);
assert.equal((await call('/auth/workspace/setup',{cookie:e})).status,404);
assert.equal((await verifyDelete(e,'eve')).headers.get('location'),'/workspace/delete');
assert.match(await (await deleteForm(e,we)).text(),/sedang diproses/);
et.fetch=efetch;registryStorage.local.prepare('UPDATE workspace_closing SET started_at=0 WHERE workspace_id=?').run(we.id);
assert.equal((await verifyDelete(e,'eve')).headers.get('location'),'/workspace/delete');
assert.match(await (await deleteForm(e,we)).text(),/Workspace telah dihapus/);
assert.equal(files.size,fileCount);assert.equal(writes.length,writeCount);
console.log('PASS: expired proof and pending attachment refused; interrupted deletion stays closed and retries safely after delay.');
