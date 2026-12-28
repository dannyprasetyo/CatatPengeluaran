import {stageMeta} from './staging.mjs';
import {members} from './members.mjs';
import {readSubcategories} from './subcategories.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const error=(status,message)=>Object.assign(new Error(message),{status});
export async function saveImport(env,auth,d,validate,checkCategory){
 if(!auth.multi||!await stageMeta(env))throw error(409,'Import membutuhkan penyimpanan cepat D1 aktif.');
 if(!uuid.test(d?.id||'')||typeof d.creator!=='string'||!Array.isArray(d.rows)||d.rows.length<1||d.rows.length>2000||d.rows.some(r=>typeof r?.id!=='string'||!uuid.test(r.id)||typeof (r.subcategory??'')!=='string')||new Set(d.rows.map(r=>r.id)).size!==d.rows.length)throw error(400,'Format import tidak valid (maksimal 2000 transaksi).');
 if(d.creator!==auth.user.name&&(auth.user.role!=='admin'||!(await members(env)).some(u=>u.active===1&&u.name===d.creator)))throw error(403,'Pengguna tujuan tidak aktif atau tidak diizinkan.');
 const records=d.rows.map(r=>({id:r.id,data:[...validate(r.values),d.creator,...(r.subcategory?[r.subcategory]:[])]}));
 const payload=JSON.stringify(records),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))),b=>b.toString(16).padStart(2,'0')).join('');
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_import_batches (id TEXT PRIMARY KEY, actor TEXT NOT NULL, hash TEXT NOT NULL, count INTEGER NOT NULL)').run();
 const prior=await env.DB.prepare('SELECT * FROM catkeu_import_batches WHERE id=?').bind(d.id).first();
 if(prior){if(prior.actor!==auth.user.email||prior.hash!==hash)throw error(409,'ID import sudah digunakan.');return {ok:true,count:prior.count,id:d.id};}
 const refs=await readSubcategories(env),cats=new Set();
 for(const r of records){const c=r.data[1],sub=r.data[7];if(!cats.has(c)){await checkCategory(r.data);cats.add(c);}if(sub&&!refs.some(s=>s.category===c&&s.name===sub))throw error(400,'Subkategori tidak tersedia dalam Referensi Data.');}
 const q=[env.DB.prepare('INSERT INTO catkeu_import_batches (id,actor,hash,count) VALUES (?,?,?,?)').bind(d.id,auth.user.email,hash,records.length)];
 for(let i=0;i<records.length;i+=50)q.push(env.DB.prepare("INSERT INTO catkeu_stage_rows (id,data,base,state) SELECT json_extract(value,'$.id'),json_extract(value,'$.data'),NULL,'pending' FROM json_each(?)").bind(JSON.stringify(records.slice(i,i+50))));
 await env.DB.batch(q);
 return {ok:true,count:records.length,id:d.id};
}
