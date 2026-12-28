// Atomic, idempotent receipt writes through the existing single writer.
import {validateSubcategory} from './subcategories.mjs';
import {stageMeta} from './staging.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const error=(status,message)=>Object.assign(new Error(message),{status});
const schemas=new WeakSet();
export async function initReceipts(env){
 if(schemas.has(env.DB))return;
 await env.DB.batch([
  env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_receipt_batches (id TEXT PRIMARY KEY, creator TEXT NOT NULL, payload TEXT NOT NULL, primary_tx TEXT NOT NULL, photo_id TEXT UNIQUE)'),
  env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_receipt_links (photo_id TEXT NOT NULL, tx_id TEXT NOT NULL, PRIMARY KEY(photo_id,tx_id))'),
  env.DB.prepare('CREATE INDEX IF NOT EXISTS receipt_links_tx ON catkeu_receipt_links(tx_id)')
 ]);schemas.add(env.DB);
}
export async function saveReceipt(env,auth,d,validate,checkCategory){
 if(!auth.multi||!await stageMeta(env))throw error(409,'Scan nota membutuhkan penyimpanan cepat D1.');
 if(typeof d?.id!=='string'||!uuid.test(d.id)||!Array.isArray(d.rows)||d.rows.length<1||d.rows.length>50||d.rows.some(r=>typeof r?.id!=='string'||!uuid.test(r.id))||new Set(d.rows.map(r=>r.id)).size!==d.rows.length||d.photoId!=null&&(typeof d.photoId!=='string'||!uuid.test(d.photoId)))throw error(400,'Data nota tidak valid (maksimal 50 transaksi).');
 const records=d.rows.map(r=>({id:r.id,data:[...validate(r.values),auth.user.name,...(r.subcategory!==undefined&&r.subcategory!==''?[r.subcategory]:[])]})),payload=JSON.stringify({records,photoId:d.photoId||null});
 await initReceipts(env);
 const prior=await env.DB.prepare('SELECT * FROM catkeu_receipt_batches WHERE id=?').bind(d.id).first();
 if(prior){if(prior.creator!==auth.user.name||prior.payload!==payload)throw error(409,'ID nota sudah digunakan.');return {ok:true,count:records.length,primaryTx:prior.primary_tx,photoId:prior.photo_id};}
 if(d.photoId){
  const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='catkeu_attachments'").first();
  if(table&&await env.DB.prepare('SELECT id FROM catkeu_attachments WHERE id=?').bind(d.photoId).first())throw error(400,'ID foto sudah digunakan.');
  if(await env.DB.prepare('SELECT id FROM catkeu_receipt_batches WHERE photo_id=?').bind(d.photoId).first())throw error(400,'ID foto sudah digunakan.');
 }
 const categories=new Set();
 for(const r of records){if(!categories.has(r.data[1])){await checkCategory(r.data);categories.add(r.data[1]);}if(r.data.length>7)await validateSubcategory(env,r.data[1],r.data[7]);}
 // One SQLite batch: either ALL rows, links and the idempotency marker commit, or none.
 const q=[
  env.DB.prepare('INSERT INTO catkeu_receipt_batches (id,creator,payload,primary_tx,photo_id) VALUES (?,?,?,?,?)').bind(d.id,auth.user.name,payload,records[0].id,d.photoId||null),
  env.DB.prepare("INSERT INTO catkeu_stage_rows (id,data,base,state) SELECT json_extract(value,'$.id'),json_extract(value,'$.data'),NULL,'pending' FROM json_each(?)").bind(JSON.stringify(records))
 ];
 if(d.photoId)q.push(env.DB.prepare("INSERT INTO catkeu_receipt_links (photo_id,tx_id) SELECT ?,json_extract(value,'$.id') FROM json_each(?)").bind(d.photoId,JSON.stringify(records)));
 await env.DB.batch(q);
 return {ok:true,count:records.length,primaryTx:records[0].id,photoId:d.photoId||null};
}
