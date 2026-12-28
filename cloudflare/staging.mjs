// D1 is the live ledger. H contains stable row identities; never rewrite A:G on activation.
// All staging mutations and sync jobs use the existing single-writer Durable Object.
import {Sheets} from '../sheets.js';
import {sameRow} from '../model.js';
import {serviceToken} from './members.mjs';
import {hasSubcategories,validateSubcategory} from './subcategories.mjs';

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const occupied=r=>(r||[]).some(v=>v!==null&&v!==undefined&&v!=='');
const normalize=r=>[...Array.from({length:7},(_,i)=>r[i]??''),...(r[8]!=null&&r[8]!==''?[String(r[8])]:[])];
const ledgerRow=(values,creator,sub)=>[...values,creator,...(sub?[sub]:[])];
const sheetRow=(data,id,width)=>[...data.slice(0,7),id,...(width===9?[data[7]??'']:[])];
const equal=(a,b)=>a===null||b===null?a===b:sameRow(a,b,8);
const onlyColumn=(a,b,index)=>!!a&&!!b&&(a[index]??'')!==(b[index]??'')&&Array.from({length:8},(_,i)=>i).every(i=>i===index||(a[i]??'')===(b[i]??''));
const decode=r=>({...r,data:r.data===null?null:JSON.parse(r.data),base:r.base===null?null:JSON.parse(r.base)});
const encode=r=>r===null?null:JSON.stringify(r);
const err=(status,message)=>Object.assign(new Error(message),{status});
const stmt=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const initialized=new WeakSet();
export async function initStage(env){
 if(initialized.has(env.DB))return;
 await env.DB.batch([
  env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_stage_meta (id INTEGER PRIMARY KEY CHECK(id=1), title TEXT NOT NULL, table_name TEXT NOT NULL, last_sync INTEGER NOT NULL, last_attempt INTEGER NOT NULL, error TEXT NOT NULL)'),
  env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_stage_rows (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, data TEXT, base TEXT, rev INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL CHECK(state IN (\'synced\',\'pending\',\'conflict\')), error TEXT NOT NULL DEFAULT \'\')')
 ]);initialized.add(env.DB);
}
export async function stageMeta(env){await initStage(env);return env.DB.prepare('SELECT * FROM catkeu_stage_meta WHERE id=1').first()}
async function records(env){return (await env.DB.prepare('SELECT * FROM catkeu_stage_rows ORDER BY seq').all()).results.map(decode)}
async function sheet(env){return new Sheets(env.SPREADSHEET_ID,await serviceToken(env)).useCreators().useTransactionIds()}
const metadata=m=>({title:m.title,tableName:m.table_name});
function stageInfo(m,rows){return {active:true,pending:rows.filter(r=>r.state==='pending').length,conflicts:rows.filter(r=>r.state==='conflict').length,lastSync:m.last_sync,lastAttempt:m.last_attempt,error:m.error,conflictItems:rows.filter(r=>r.state==='conflict').map(r=>({id:r.id,rev:r.rev,data:r.data||r.base,deleted:r.data===null,error:r.error})),nextSync:(Math.floor(Date.now()/3600000)+1)*3600000}}
export async function readStage(env,m){
 const rows=await records(env),visible=rows.filter(r=>r.data!==null);
 return {rows:visible.map(r=>r.data),identities:visible.map(r=>({id:r.id,seq:r.seq,rev:r.rev,state:r.state})),meta:metadata(m),staging:stageInfo(m,rows)};
}
function insert(env,id,data,base,state){return stmt(env,'INSERT INTO catkeu_stage_rows (id,data,base,state) VALUES (?,?,?,?)',id,encode(data),encode(base),state)}
function update(env,r,data,base,state,error=''){return stmt(env,'UPDATE catkeu_stage_rows SET data=?,base=?,state=?,error=?,rev=rev+1 WHERE id=? AND rev=?',encode(data),encode(base),state,error,r.id,r.rev)}
async function batch(env,requests){if(requests.length)await env.DB.batch(requests)}
function validId(id){return typeof id==='string'&&ID.test(id)}
const delta=r=>({id:r.id,seq:r.seq,rev:r.rev,state:r.state,data:r.data});
// On retry, a unique client-generated ID makes inserts idempotent. A tombstone is retained.
export async function stageWrite(env,auth,method,d,validate,checkCategory){
 if(method==='POST'){
  if(!validId(d?.id))throw err(400,'ID transaksi belum valid. Muat ulang CatKeu.');
  const values=await checkCategory(validate(d.values));
  const data=ledgerRow(values,auth.user.name,await validateSubcategory(env,values[1],d.subcategory));
  const created=await stmt(env,"INSERT INTO catkeu_stage_rows (id,data,base,state) VALUES (?,?,NULL,'pending') ON CONFLICT(id) DO NOTHING RETURNING seq,id,data,base,rev,state",d.id,encode(data)).first();
  if(created)return delta(decode(created));
  const old=await stmt(env,'SELECT * FROM catkeu_stage_rows WHERE id=?',d.id).first();
  if(old){const r=decode(old);if(equal(r.data,data)&&r.data?.[6]===auth.user.name)return delta(r);}
  throw err(409,'ID transaksi sudah digunakan. Muat ulang dan periksa riwayat.');
 }
 const target=d?.target;
 if(!validId(target?.id)||!Number.isSafeInteger(target.rev))throw err(409,'Versi aplikasi atau transaksi sudah berubah. Muat ulang.');
 const found=await stmt(env,'SELECT * FROM catkeu_stage_rows WHERE id=?',target.id).first();
 if(!found)throw err(409,'Transaksi sudah berubah. Muat ulang.');
 const r=decode(found);
 if(!r.data)throw err(409,'Transaksi telah dihapus.');
 if(auth.user.role!=='admin'&&r.data[6]!==auth.user.name)throw err(403,'Anda hanya dapat mengubah transaksi sendiri.');
 if(r.rev!==target.rev||!Array.isArray(target.raw)||!equal(r.data,target.raw))throw err(409,'Transaksi sudah berubah. Muat ulang.');
 if(r.state==='conflict')throw err(409,'Transaksi konflik dengan spreadsheet. Admin perlu menyelesaikan konflik terlebih dahulu.');
 const values=method==='DELETE'?null:await checkCategory(validate(d.values),{raw:r.data});
 const data=values===null?null:ledgerRow(values,r.data[6],await validateSubcategory(env,values[1],d.subcategory,r.data));
 const state=equal(data,r.base)?'synced':'pending';
 const changed=await update(env,r,data,r.base,state).run();
 if(changed.meta?.changes!==1)throw err(409,'Transaksi sudah berubah. Muat ulang.');
 return delta({...r,data,state,rev:r.rev+1});
}

// Read both effective values and formulas. Refuse IDs with formulas, duplicate IDs or
// IDs on empty rows. Direct additions without IDs are assigned a UUID at sync.
async function snapshot(s,wantSub=false){
 let m;
 try{m=await s.inspect()}catch(e){if(s.width!==8)throw e;s.useSubcategories();m=await s.inspect()}
 if(wantSub&&s.width===8){
  const before=await s.values("'Pengeluaran'!A10:H"+m.end,'FORMULA');
  const hasColumn=!Number.isInteger(m.columnCount)||m.columnCount>=9;
  const target="'Pengeluaran'!I10:I"+m.end;
  if(hasColumn&&(await s.values(target,'FORMULA')).some(occupied))throw err(409,'Kolom I sudah berisi data. Subkategori tidak disinkronkan sebelum kolom I dikosongkan dengan aman.');
  const check=await s.inspect();
  if(check.tableId!==m.tableId||check.sheetId!==m.sheetId||check.end!==m.end||JSON.stringify(before)!==JSON.stringify(await s.values("'Pengeluaran'!A10:H"+m.end,'FORMULA'))||hasColumn&&(await s.values(target,'FORMULA')).some(occupied))throw err(409,'Spreadsheet sedang berubah. Migrasi subkategori ditunda.');
  const requests=[];
  if(!hasColumn)requests.push({appendDimension:{sheetId:m.sheetId,dimension:'COLUMNS',length:9-m.columnCount}});
  requests.push({updateTable:{table:{tableId:m.tableId,range:{...m.tableRange,endColumnIndex:9}},fields:'range'}},cellRequest(s,m,10,8,['Subkategori']));
  await s.batch(requests);
  s.useSubcategories();m=await s.inspect();
 }
 const range="'Pengeluaran'!A11:"+s.last+m.end;
 const values=m.end>10?await s.values(range):[],formulas=m.end>10?await s.values(range,'FORMULA'):[];
 const entries=[],ids=new Set();
 for(let i=0;i<Math.max(values.length,formulas.length);i++){
  const r=values[i]||[],f=formulas[i]||[],data=normalize(r),id=r[7]??'';
  if(!occupied(data.slice(0,7))&&!occupied(f.slice(0,7))&&(occupied(data.slice(7))||occupied(f.slice(8,9))))throw err(409,'Ada subkategori tanpa transaksi di baris '+(11+i)+'. Periksa spreadsheet.');
  if(!occupied(data)&&!occupied(f.slice(0,7))&&!occupied(f.slice(8,9))){if(id||f[7])throw err(409,'Ada ID tanpa transaksi di baris '+(11+i)+'. Periksa spreadsheet.');continue;}
  if(id!==''&&(!validId(id)||ids.has(id)||f[7]!==id))throw err(409,'ID transaksi tidak valid, ganda, atau berupa rumus di baris '+(11+i)+'.');
  if(id)ids.add(id);
  entries.push({row:11+i,id,data,formula:f.some(v=>typeof v==='string'&&v.startsWith('=')),categoryFormula:typeof f[1]==='string'&&f[1].startsWith('='),subFormula:typeof f[8]==='string'&&f[8].startsWith('=')});
 }
 return {m,entries,values,formulas};
}
function cellRequest(s,m,row,col,values){return {updateCells:{start:{sheetId:m.sheetId,rowIndex:row-1,columnIndex:col},rows:[{values:values.map(v=>v===null?{}:s.cell(v))}],fields:'userEnteredValue'}}}
function formatRequest(m,row,col,numberFormat){return {updateCells:{start:{sheetId:m.sheetId,rowIndex:row-1,columnIndex:col},rows:[{values:[{userEnteredFormat:{numberFormat}}]}],fields:'userEnteredFormat.numberFormat'}}}
async function ensureSame(s,previous){
 const current=await snapshot(s);
 if(JSON.stringify([current.m.sheetId,current.m.end,current.values,current.formulas])!==JSON.stringify([previous.m.sheetId,previous.m.end,previous.values,previous.formulas]))
  throw err(409,'Spreadsheet sedang berubah. Sinkronisasi ditunda agar data aman.');
}
async function assignMissing(s,snap,known=[]){
 const present=new Set(snap.entries.filter(e=>e.id).map(e=>e.id));
 const missing=snap.entries.filter(e=>!e.id);
 // An existing ID that disappeared while a matching unlabelled row remains is ambiguous.
 if(missing.some(e=>known.some(r=>r.base&&!present.has(r.id)&&equal(r.base,e.data))))throw err(409,'ID transaksi lama hilang. Pulihkan kolom ID sebelum sinkronisasi.');
 if(!missing.length)return snap;
 if(missing.some(e=>e.formula))throw err(409,'Baris tanpa ID memiliki rumus. Periksa spreadsheet sebelum melanjutkan.');
 await ensureSame(s,snap);
 await s.batch(missing.map(e=>cellRequest(s,snap.m,e.row,7,[crypto.randomUUID()])));
 const next=await snapshot(s);
 if(next.entries.some(e=>!e.id))throw err(409,'Masih ada transaksi tanpa ID. Coba sinkronkan lagi.');
 return next;
}
export async function activateStage(env){
 if(await stageMeta(env))return;
 const s=await sheet(env);
 // If migration succeeded but D1 import was interrupted, the H schema can be resumed.
 try{await s.inspect()}catch{
  try{await s.useSubcategories().inspect()}catch{
  s.useTransactionIds();
  const old=new Sheets(env.SPREADSHEET_ID,s.token).useCreators(),m=await old.inspect();
  const h=await old.values("'Pengeluaran'!H10:H"+m.end,'FORMULA');
  if(h.some(occupied))throw err(409,'Kolom H berisi data. Aktivasi dihentikan tanpa menimpa data.');
  const oldRows=await old.values("'Pengeluaran'!A11:G"+m.end);
  const oldForm=await old.values("'Pengeluaran'!A11:G"+m.end,'FORMULA');
  if(JSON.stringify(oldRows)!==JSON.stringify(await old.values("'Pengeluaran'!A11:G"+m.end))||JSON.stringify(h)!==JSON.stringify(await old.values("'Pengeluaran'!H10:H"+m.end,'FORMULA')))throw err(409,'Spreadsheet sedang diedit. Coba lagi.');
  const requests=[{updateTable:{table:{tableId:m.tableId,range:{...m.tableRange,endColumnIndex:8}},fields:'range'}},cellRequest(old,m,10,7,['Transaction ID'])];
  const rows=Array.from({length:Math.max(oldRows.length,oldForm.length)},(_,i)=>({values:[occupied(oldRows[i])||occupied(oldForm[i])?old.cell(crypto.randomUUID()):{}]}));
  if(rows.length)requests.push({updateCells:{start:{sheetId:m.sheetId,rowIndex:10,columnIndex:7},rows,fields:'userEnteredValue'}});
  await old.batch(requests);
  }
 }
 const snap=await assignMissing(s,await snapshot(s));
 const now=Date.now();
 const imports=[];
 for(let i=0;i<snap.entries.length;i+=200){
  const payload=JSON.stringify(snap.entries.slice(i,i+200).map(e=>({id:e.id,data:e.data})));
  imports.push(stmt(env,"INSERT INTO catkeu_stage_rows (id,data,base,state) SELECT json_extract(value,'$.id'),json_extract(value,'$.data'),json_extract(value,'$.data'),'synced' FROM json_each(?)",payload));
 }
 await batch(env,[...imports,stmt(env,'INSERT INTO catkeu_stage_meta (id,title,table_name,last_sync,last_attempt,error) VALUES (1,?,?,?,?,?)',snap.m.title,snap.m.tableName,now,now,'')]);
}

// Check a stable ID against the last confirmed Sheet version, not a movable row number.
// Never overwrite conflicting or formula rows. Retry an ambiguous write by reading H first.
export async function synchronizeStage(env,{renameFrom,renameSub}={}){
 const meta=await stageMeta(env);if(!meta)return null;
 const now=Date.now();await stmt(env,'UPDATE catkeu_stage_meta SET last_attempt=? WHERE id=1',now).run();
 try{
  const s=await sheet(env),local=await records(env);
  let snap=await assignMissing(s,await snapshot(s,local.some(r=>r.data?.[7]||r.base?.[7])||await hasSubcategories(env)),local);
  if(renameFrom!==undefined&&snap.entries.some(e=>e.data[1]===renameFrom&&e.categoryFormula))throw err(409,'Kategori berasal dari rumus. Periksa kolom B sebelum mengubah kategori.');
  if(renameSub&&snap.entries.some(e=>e.data[1]===renameSub.category&&e.data[7]===renameSub.name&&e.subFormula))throw err(409,'Subkategori berasal dari rumus. Periksa kolom I.');
  const remote=new Map(snap.entries.map(e=>[e.id,e])),known=new Set(local.map(r=>r.id));
  const changes=[],planned=[],adds=[],confirmedRows=[];
  for(const r of local){
   const e=remote.get(r.id),actual=e?.data??null;
   if(r.state==='synced'){
    if(!equal(actual,r.data))changes.push(update(env,r,actual,actual,'synced'));
    continue;
   }
   if(equal(actual,r.data)){confirmedRows.push(r);continue;}
   const onlyCategory=onlyColumn(r.data,r.base,1),onlySub=onlyColumn(r.data,r.base,7);
   if(!equal(actual,r.base)||(e?.formula&&!(onlyCategory&&!e.categoryFormula||onlySub&&!e.subFormula))){
    if(r.state!=='conflict')changes.push(update(env,r,r.data,r.base,'conflict',e?.formula?'Baris memiliki rumus.':'Data spreadsheet berubah.'));
    continue;
   }
   if(!e&&r.data!==null){adds.push(r);continue;}
   if(e)planned.push({r,row:e.row,onlyCategory:onlyCategory||onlySub,request:onlyCategory?cellRequest(s,snap.m,e.row,1,[r.data[1]]):onlySub?cellRequest(s,snap.m,e.row,8,[r.data[7]??'']):cellRequest(s,snap.m,e.row,0,r.data===null?Array(s.width).fill(null):sheetRow(r.data,r.id,s.width))});
  }
  for(const e of snap.entries)if(!known.has(e.id))changes.push(insert(env,e.id,e.data,e.data,'synced'));
  // Append only after last occupied table row; do not shift or overwrite unrelated cells.
  const m=snap.m,requests=planned.flatMap(p=>p.r.data===null||p.onlyCategory?[p.request]:[p.request,formatRequest(m,p.row,0,{type:'DATE',pattern:'d mmmm yyyy'}),formatRequest(m,p.row,3,{type:'CURRENCY',pattern:'"Rp" #,##0'})]);
  let row=Math.max(10,...snap.entries.map(e=>e.row))+1;
  if(adds.length){
   const last=row+adds.length-1;
   if(last>m.end&&m.end<m.rowCount){
    const end=Math.min(last,m.rowCount),below=await s.values("'Pengeluaran'!A"+(m.end+1)+":"+s.last+end,'FORMULA');
    if(below.some(occupied))throw err(409,'Ada data di bawah tabel. Perluas tabel secara aman sebelum sinkronisasi.');
   }
   if(last>m.rowCount)requests.push({appendDimension:{sheetId:m.sheetId,dimension:'ROWS',length:last-m.rowCount}});
   if(last>m.end)requests.push({updateTable:{table:{tableId:m.tableId,range:{...m.tableRange,endRowIndex:last}},fields:'range'}});
   for(const r of adds){requests.push(cellRequest(s,m,row,0,sheetRow(r.data,r.id,s.width)),formatRequest(m,row,0,{type:'DATE',pattern:'d mmmm yyyy'}),formatRequest(m,row,3,{type:'CURRENCY',pattern:'"Rp" #,##0'}));row++;}
  }
  if(requests.length){
   await ensureSame(s,snap);
   await s.batch(requests);
   const verified=await snapshot(s),confirmed=new Map(verified.entries.map(e=>[e.id,e.data]));
   for(const r of [...planned.map(p=>p.r),...adds]){
    const actual=confirmed.get(r.id)??null;
    if(equal(actual,r.data))confirmedRows.push(r);
    else changes.push(update(env,r,r.data,r.base,'conflict','Hasil sinkronisasi berbeda dari data lokal.'));
   }
  }
  // Bulk-confirm matching revisions to keep large category renames within D1 query limits.
  for(let i=0;i<confirmedRows.length;i+=200){
   const payload=JSON.stringify(confirmedRows.slice(i,i+200).map(r=>({id:r.id,rev:r.rev})));
   changes.push(stmt(env,"UPDATE catkeu_stage_rows SET base=data,state='synced',error='',rev=rev+1 WHERE EXISTS (SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.id')=catkeu_stage_rows.id AND json_extract(j.value,'$.rev')=catkeu_stage_rows.rev)",payload));
  }
  await batch(env,[...changes,stmt(env,'UPDATE catkeu_stage_meta SET title=?,table_name=?,last_sync=?,error=? WHERE id=1',m.title,m.tableName,Date.now(),'')]);
 }catch(e){
  // Avoid leaking raw API messages or credentials into a shared status panel.
  await stmt(env,'UPDATE catkeu_stage_meta SET error=? WHERE id=1',e.status===409?e.message:'Sinkronisasi gagal. Data tetap tersimpan di D1; akan dicoba kembali.').run();
 }
 return readStage(env,await stageMeta(env));
}

// Explicit admin decision is required for a genuine two-sided conflict.
export async function resolveStage(env,d){
 if(!validId(d?.id)||!Number.isSafeInteger(d.rev)||!['sheet','app'].includes(d.choice))throw err(400,'Pilihan konflik tidak valid.');
 const found=await stmt(env,'SELECT * FROM catkeu_stage_rows WHERE id=?',d.id).first();
 if(!found)throw err(409,'Konflik sudah berubah. Muat ulang.');
 const r=decode(found);
 if(r.rev!==d.rev||r.state!=='conflict')throw err(409,'Konflik sudah berubah. Muat ulang.');
 const s=await sheet(env),snap=await snapshot(s),e=snap.entries.find(e=>e.id===r.id),actual=e?.data??null;
 if(snap.entries.some(e=>!e.id))throw err(409,'Sinkronkan atau periksa transaksi tanpa ID terlebih dahulu.');
 if(d.choice==='app'&&e?.formula)throw err(409,'Baris berisi rumus. Ubah langsung di spreadsheet atau pilih data spreadsheet.');
 const data=d.choice==='sheet'?actual:r.data;
 await update(env,r,data,actual,equal(data,actual)?'synced':'pending').run();
}
