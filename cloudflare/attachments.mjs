import {initReceipts} from './receipts.mjs';
// Photo metadata references existing stable D1 transaction IDs; spreadsheet columns remain untouched.
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRIVE_ID=/^[A-Za-z0-9_-]{10,200}$/;
export const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.file';
export const MAX_PHOTO=2*1024*1024, MAX_COUNT=3;
const schemas=new WeakSet(),stmt=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const error=(status,msg)=>Object.assign(new Error(msg),{status});
export const folderId=env=>DRIVE_ID.test(env.GOOGLE_DRIVE_FOLDER_ID||'')?env.GOOGLE_DRIVE_FOLDER_ID:'';
export function configured(env){return !!(folderId(env)&&env.GOOGLE_PICKER_API_KEY&&env.GOOGLE_CLIENT_ID)}
export async function initAttachments(env){
 if(schemas.has(env.DB))return;
 await initReceipts(env);
 await env.DB.batch([
  env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_drive_auth (id INTEGER PRIMARY KEY CHECK(id=1), refresh_token TEXT NOT NULL, access_token TEXT NOT NULL, expires INTEGER NOT NULL, folder TEXT NOT NULL DEFAULT \'\')'),
  env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_attachments (id TEXT PRIMARY KEY, tx_id TEXT NOT NULL, drive_id TEXT NOT NULL UNIQUE, state TEXT NOT NULL CHECK(state IN (\'pending\',\'ready\')), created INTEGER NOT NULL)'),
  env.DB.prepare('CREATE INDEX IF NOT EXISTS catkeu_attachments_tx ON catkeu_attachments(tx_id)')
 ]);schemas.add(env.DB)
}
export async function driveRecord(env){await initAttachments(env);return env.DB.prepare('SELECT * FROM catkeu_drive_auth WHERE id=1').first()}
export async function saveDriveAuth(env,refresh,access,expires){
 await initAttachments(env);
 await stmt(env,"INSERT INTO catkeu_drive_auth (id,refresh_token,access_token,expires,folder) VALUES (1,?,?,?,'') ON CONFLICT(id) DO UPDATE SET refresh_token=excluded.refresh_token,access_token=excluded.access_token,expires=excluded.expires,folder=''",refresh,access,expires).run()
}
export async function driveRequest(token,path,init={}){
 let response;
 try{response=await fetch('https://www.googleapis.com/'+path,{...init,headers:{...init.headers,authorization:'Bearer '+token}})}
 catch{throw error(502,'Google Drive belum dapat dihubungi. Coba lagi.')}
 if(!response.ok){
  const status=response.status;
  if(status===401||status===403)throw error(409,'Izin Drive atau ruang penyimpanan tidak tersedia. Hubungi admin CatKeu.');
  if(status===404)throw error(404,'Foto atau folder tidak ditemukan di Google Drive.');
  throw error(status===409?409:502,'Google Drive belum mengonfirmasi permintaan. Coba lagi.')
 }
 return response
}
export async function confirmFolder(env,token,id){
 if(!folderId(env)||id!==folderId(env))throw error(400,'Pilih folder Lampiran CatKeu yang telah dikonfigurasi.');
 const f=await (await driveRequest(token,'drive/v3/files/'+encodeURIComponent(id)+'?fields=id,mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true')).json();
 if(f.id!==id||f.mimeType!=='application/vnd.google-apps.folder'||f.trashed||!f.capabilities?.canAddChildren)throw error(409,'Folder tidak dapat digunakan untuk menyimpan lampiran.');
 await stmt(env,'UPDATE catkeu_drive_auth SET folder=? WHERE id=1',id).run();
}
async function liveTransaction(env,auth,id,write=false){
 if(!auth.multi||!ID.test(id||''))throw error(400,'ID transaksi belum valid.');
 const row=await stmt(env,'SELECT data FROM catkeu_stage_rows WHERE id=?',id).first();
 if(!row?.data)throw error(404,'Transaksi tidak ditemukan.');
 const data=JSON.parse(row.data);
 if(write&&auth.user.role!=='admin'&&data[6]!==auth.user.name)throw error(403,'Anda hanya dapat menambahkan lampiran pada transaksi sendiri.');
}
export async function listAttachments(env,auth,tx){
 await initAttachments(env);await liveTransaction(env,auth,tx);
 const {results}=await stmt(env,"SELECT id,created,state FROM catkeu_attachments WHERE tx_id=? AND id NOT IN (SELECT photo_id FROM catkeu_receipt_batches WHERE photo_id IS NOT NULL) UNION ALL SELECT a.id,a.created,a.state FROM catkeu_attachments a JOIN catkeu_receipt_links l ON l.photo_id=a.id WHERE l.tx_id=? ORDER BY created,id",tx,tx).all();
 return results;
}
async function jpeg(req){
 if(req.headers.get('content-type')!=='image/jpeg')throw error(415,'Lampiran harus berupa foto JPEG.');
 if(Number(req.headers.get('content-length'))>MAX_PHOTO)throw error(413,'Foto maksimal 2 MB.');
 const reader=req.body?.getReader();if(!reader)throw error(400,'Foto kosong.');
 let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_PHOTO){await reader.cancel();throw error(413,'Foto maksimal 2 MB.')}chunks.push(value)}}
 finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let n=0;for(const chunk of chunks){bytes.set(chunk,n);n+=chunk.length}
 if(size<4||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw error(400,'File foto JPEG tidak valid.');
 return bytes
}
async function fileMeta(token,id){
 try{return await (await driveRequest(token,'drive/v3/files/'+encodeURIComponent(id)+'?fields=id,mimeType,trashed,parents,appProperties&supportsAllDrives=true')).json()}
 catch(e){if(e.status===404)return null;throw e}
}
function matching(meta,record,folder){return meta?.id===record.drive_id&&meta.mimeType==='image/jpeg'&&!meta.trashed&&meta.parents?.includes(folder)&&meta.appProperties?.catkeuAttachment===record.id&&meta.appProperties?.catkeuTransaction===record.tx_id}
export async function uploadAttachment(env,auth,tx,id,req,token){
 if(!ID.test(id||''))throw error(400,'ID lampiran tidak valid.');
 await initAttachments(env);await liveTransaction(env,auth,tx,true);
 const bytes=await jpeg(req),folder=folderId(env);
 const receipt=await stmt(env,'SELECT primary_tx FROM catkeu_receipt_batches WHERE photo_id=?',id).first();
 if(receipt&&receipt.primary_tx!==tx)throw error(403,'Foto nota hanya dapat diunggah melalui transaksi utama.');
 let record=await stmt(env,'SELECT * FROM catkeu_attachments WHERE id=?',id).first();
 if(record&&record.tx_id!==tx)throw error(409,'ID lampiran sudah digunakan.');
 if(!record){
  const linked=await listAttachments(env,auth,tx);
  if(linked.length>=MAX_COUNT)throw error(409,'Maksimal tiga foto per transaksi.');
  const generated=await (await driveRequest(token,'drive/v3/files/generateIds?count=1&space=drive&type=files')).json(),drive=generated.ids?.[0];
  if(!DRIVE_ID.test(drive||''))throw error(502,'ID penyimpanan foto tidak valid.');
  await stmt(env,"INSERT INTO catkeu_attachments (id,tx_id,drive_id,state,created) SELECT ?,?,?,'pending',? WHERE (SELECT COUNT(*) FROM catkeu_attachments WHERE tx_id=?)<3 ON CONFLICT(id) DO NOTHING",id,tx,drive,Date.now(),tx).run();
  record=await stmt(env,'SELECT * FROM catkeu_attachments WHERE id=?',id).first();
  if(!record||record.tx_id!==tx)throw error(409,'Maksimal tiga foto per transaksi atau ID sudah digunakan.');
 }
 if(record.state==='ready')return {id:record.id,created:record.created};
 let meta=await fileMeta(token,record.drive_id);
 if(!meta){
  const boundary='catkeu_'+crypto.randomUUID(),metadata={id:record.drive_id,name:'CatKeu-'+id+'.jpg',mimeType:'image/jpeg',parents:[folder],appProperties:{catkeuAttachment:id,catkeuTransaction:tx}};
  const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(metadata),'\r\n--'+boundary+'\r\nContent-Type: image/jpeg\r\n\r\n',bytes,'\r\n--'+boundary+'--\r\n']);
  try{meta=await (await driveRequest(token,'upload/drive/v3/files?uploadType=multipart&fields=id,mimeType,trashed,parents,appProperties&supportsAllDrives=true',{method:'POST',headers:{'content-type':'multipart/related; boundary='+boundary},body})).json()}
  catch(e){meta=await fileMeta(token,record.drive_id);if(!meta)throw e}
 }
 if(!matching(meta,record,folder))throw error(409,'Foto tidak cocok dengan folder transaksi. Hubungi admin.');
 await stmt(env,"UPDATE catkeu_attachments SET state='ready' WHERE id=? AND tx_id=?",id,tx).run();
 return {id:record.id,created:record.created}
}
export async function getAttachment(env,auth,tx,id,token){
 await initAttachments(env);await liveTransaction(env,auth,tx);
 if(!ID.test(id||''))throw error(400,'ID foto tidak valid.');
 const record=await stmt(env,"SELECT * FROM catkeu_attachments WHERE id=? AND state='ready' AND ((tx_id=? AND id NOT IN (SELECT photo_id FROM catkeu_receipt_batches WHERE photo_id IS NOT NULL)) OR EXISTS (SELECT 1 FROM catkeu_receipt_links WHERE photo_id=catkeu_attachments.id AND tx_id=?))",id,tx,tx).first();
 if(!record)throw error(404,'Lampiran tidak ditemukan.');
 const meta=await fileMeta(token,record.drive_id);
 if(!matching(meta,record,folderId(env)))throw error(404,'Foto tidak tersedia dalam folder Lampiran CatKeu.');
 const file=await driveRequest(token,'drive/v3/files/'+encodeURIComponent(record.drive_id)+'?alt=media&supportsAllDrives=true');
 return new Response(file.body,{headers:{'content-type':'image/jpeg','cache-control':'private, no-store','x-content-type-options':'nosniff','content-disposition':'inline','cross-origin-resource-policy':'same-origin'}})
}

// Detach from the transaction, but retain the original photo in Danny's Drive.
export async function detachAttachment(env,auth,tx,id){
 await initAttachments(env);await liveTransaction(env,auth,tx,true);
 if(!ID.test(id||''))throw error(400,'ID lampiran tidak valid.');
 const shared=await stmt(env,'SELECT id FROM catkeu_receipt_batches WHERE photo_id=?',id).first();
 if(shared)await stmt(env,'DELETE FROM catkeu_receipt_links WHERE photo_id=? AND tx_id=?',id,tx).run();
 else await stmt(env,'DELETE FROM catkeu_attachments WHERE id=? AND tx_id=?',id,tx).run();
}
