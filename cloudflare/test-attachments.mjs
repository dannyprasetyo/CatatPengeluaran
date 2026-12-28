import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker,{SheetWriter} from './worker.mjs';
import {initMembers} from './members.mjs';
import {initStage} from './staging.mjs';
import {DRIVE_SCOPE} from './attachments.mjs';
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const make=(args=[])=>({bind:(...a)=>make(a),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});return make()},async batch(q){return Promise.all(q.map(x=>x.run()))}};
const origin='https://catkeu.test',owner='owner@example.test',member='sissy@example.test',folder='private-folder-ID';
const env={DB,GOOGLE_SERVICE_ACCOUNT_JSON:'mock-service',GOOGLE_CLIENT_ID:'12345-mock.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'secret-mock',OWNER_EMAIL:owner,SPREADSHEET_ID:'test',APP_ORIGIN:origin,SESSION_ENCRYPTION_KEY:Buffer.alloc(32,5).toString('base64'),GOOGLE_DRIVE_FOLDER_ID:folder,GOOGLE_PICKER_API_KEY:'mock-key'};
const writer=new SheetWriter({},env);env.WRITER={idFromName:x=>x,get:()=>writer};
await initMembers(env);await initStage(env);
db.exec("INSERT INTO catkeu_multiuser VALUES(1); INSERT INTO catkeu_stage_meta VALUES(1,'T','Pengeluaran',0,0,'');");
db.prepare('INSERT INTO catkeu_members VALUES(?,?,1)').run(member,'Sissy');
const tx=crypto.randomUUID(),otherTx=crypto.randomUUID();
db.prepare("INSERT INTO catkeu_stage_rows (id,data,base,state) VALUES(?,?,NULL,'pending')").run(tx,JSON.stringify([1,'Kantor','Fixture',20000,'','','Sissy']));
db.prepare("INSERT INTO catkeu_stage_rows (id,data,base,state) VALUES(?,?,NULL,'pending')").run(otherTx,JSON.stringify([1,'Parkir','Fixture',10000,'','','Danny']));
let who=owner,files=new Map(),seq=0,uploadCount=0,loseResponse=false;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
globalThis.fetch=async(url,opts={})=>{
 if(url==='https://oauth2.googleapis.com/token'){
  const p=new URLSearchParams(opts.body),drive=p.get('redirect_uri')?.endsWith('/auth/drive/callback')||p.get('grant_type')==='refresh_token';
  return json({access_token:drive?'drive-access':'identity-access',refresh_token:'drive-refresh-secret',expires_in:3600,scope:drive?'openid email '+DRIVE_SCOPE:'openid email'})
 }
 if(url.includes('userinfo'))return json({email:who,email_verified:true});
 assert.ok(url.startsWith('https://www.googleapis.com/'));assert.equal(opts.headers.authorization,'Bearer drive-access');
 const u=new URL(url);
 if(u.pathname.endsWith('generateIds'))return json({ids:['generated-file-'+(++seq)]});
 if(u.pathname==='/upload/drive/v3/files'){
  uploadCount++;const body=await opts.body.text(),meta=JSON.parse(body.split('\r\n\r\n')[1].split('\r\n--')[0]);assert.deepEqual(meta.parents,[folder]);assert.equal(meta.mimeType,'image/jpeg');
  files.set(meta.id,meta);if(loseResponse){loseResponse=false;throw Error('lost acknowledgement')}return json(meta)
 }
 const id=u.pathname.split('/').at(-1);
 if(id===folder)return json({id,mimeType:'application/vnd.google-apps.folder',trashed:false,capabilities:{canAddChildren:true}});
 if(!files.has(id))return json({},404);
 if(u.searchParams.get('alt')==='media')return new Response(new Uint8Array([255,216,255,217]));
 return json(files.get(id))
};
const call=(path,{method='GET',cookie='',body,type='application/json',requestOrigin=origin}={})=>worker.fetch(new Request(origin+path,{method,headers:{cookie,origin:requestOrigin,'content-type':type},...(body!==undefined?{body:type==='application/json'?JSON.stringify(body):body}:{})}),env);
async function login(email){who=email;const r=await call('/auth/login'),u=new URL(r.headers.get('location'));const cb=await call('/auth/callback?code=x&state='+u.searchParams.get('state'),{cookie:r.headers.getSetCookie()[0].split(';')[0]});return cb.headers.getSetCookie().find(c=>c.startsWith('__Host-catat_session=')).split(';')[0]}
const a=await login(owner),b=await login(member);
assert.equal((await call('/api/attachments/status')).status,401);
assert.equal((await call('/auth/drive/login',{cookie:b})).status,403);
assert.equal((await call('/api/attachments/picker',{method:'POST',cookie:b,body:{}})).status,403);
assert.equal((await (await call('/api/attachments/status',{cookie:a})).json()).ready,false);
const auth=await call('/auth/drive/login',{cookie:a}),u=new URL(auth.headers.get('location'));assert.equal(u.searchParams.get('scope'),'openid email '+DRIVE_SCOPE);
const flow=auth.headers.getSetCookie()[0].split(';')[0],cbPath='/auth/drive/callback?code=x&state='+u.searchParams.get('state');who=owner;
assert.match((await call(cbPath,{cookie:b+'; '+flow})).headers.get('location'),/drive_result=/);
assert.match((await call(cbPath,{cookie:a+'; '+flow})).headers.get('location'),/auth\/drive\/picker$/);
assert.ok(!JSON.stringify(db.prepare('SELECT * FROM catkeu_drive_auth').get()).includes('drive-refresh-secret'));
assert.equal((await call('/api/attachments/folder',{method:'POST',cookie:a,body:{id:'wrong-folder'}})).status,400);
assert.equal((await call('/api/attachments/folder',{method:'POST',cookie:a,body:{id:folder}})).status,200);
assert.equal((await (await call('/api/attachments/status',{cookie:b})).json()).ready,true);
const id=crypto.randomUUID(),path=(transaction,id='')=>'/api/attachments?transaction='+transaction+(id?'&id='+id:'');
const post=(transaction,id,cookie=b,bytes=new Uint8Array([255,216,255,217]))=>call(path(transaction,id),{method:'POST',cookie,body:bytes,type:'image/jpeg'});
assert.equal((await post(otherTx,id)).status,403);
assert.equal((await post(tx,id,b,new Uint8Array([1,2,3,4]))).status,400);
loseResponse=true;assert.equal((await post(tx,id)).status,200);assert.equal(uploadCount,1);
assert.equal((await post(tx,id)).status,200);assert.equal(uploadCount,1);
const list=await (await call(path(tx),{cookie:a})).json();assert.equal(list.attachments.length,1);assert.equal(list.attachments[0].id,id);assert.ok(!JSON.stringify(list).includes('generated-file'));
const photo=await call('/api/attachments/file?transaction='+tx+'&id='+id,{cookie:b});assert.equal(photo.status,200);assert.equal(photo.headers.get('cache-control'),'private, no-store');
assert.equal((await call('/api/attachments/file?transaction='+otherTx+'&id='+id,{cookie:b})).status,404);
assert.equal((await post(tx,crypto.randomUUID())).status,200);assert.equal((await post(tx,crypto.randomUUID())).status,200);
assert.equal((await post(tx,crypto.randomUUID())).status,409);
assert.equal((await call(path(tx,id),{method:'DELETE',cookie:a,requestOrigin:'https://other.test'})).status,403);
assert.equal((await call(path(tx,id),{method:'DELETE',cookie:a})).status,200);assert.equal(files.size,3);
db.prepare('UPDATE catkeu_stage_rows SET data=NULL WHERE id=?').run(tx);assert.equal((await call(path(tx),{cookie:a})).status,404);
const scanTx=crypto.randomUUID(),scanTx2=crypto.randomUUID(),shared=crypto.randomUUID(),batch=crypto.randomUUID();
const values=[46200,'Kantor','Nota uji',10000,'','Desember 2026'];
const rows=[scanTx,scanTx2].map(id=>({id,values}));
const receipt=await call('/api/receipts',{method:'POST',cookie:b,body:{id:batch,photoId:shared,rows}});
assert.equal(receipt.status,200);assert.equal((await receipt.json()).count,2);
assert.equal((await post(scanTx2,shared)).status,403);
const before=uploadCount;assert.equal((await post(scanTx,shared)).status,200);assert.equal(uploadCount,before+1);
for(const transaction of [scanTx,scanTx2]){const r=await (await call(path(transaction),{cookie:b})).json();assert.equal(r.attachments[0].id,shared);assert.equal((await call('/api/attachments/file?transaction='+transaction+'&id='+shared,{cookie:b})).status,200);}
assert.equal((await call(path(scanTx,shared),{method:'DELETE',cookie:b})).status,200);
assert.equal((await (await call(path(scanTx),{cookie:b})).json()).attachments.length,0);
assert.equal((await (await call(path(scanTx2),{cookie:b})).json()).attachments[0].id,shared);
console.log('PASS: receipt API + shared upload once, both rows can view photo, unlink preserves other row.');
console.log('PASS: owner-only folder consent, limited scope, encrypted tokens, same-origin checks, private attachment stream, own-transaction upload, idempotent lost response, limit, detach retains Drive, deleted ledger row inaccessible.');
