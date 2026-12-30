import {Sheets} from '../../sheets.js';
import {dateFrom,amountFrom} from '../../model.js';
import {digest,failure} from './security.mjs';
export const sheetIdPattern=/^[\w-]{10,200}$/;
const occupied=r=>(r||[]).some(v=>v!==null&&v!==undefined&&v!=='');
export async function protectSheet(id,env={}){
 if(!sheetIdPattern.test(id||''))throw failure(400,'ID Google Sheets tidak valid.');
 if(id===env.WORKSPACE_PROTECTED_SHEET_ID||id===env.SPREADSHEET_ID||await digest(id)==='Q0c3j3f-5GtML_9_MqsOfLGpsJvlmJAYQGHed-i4iQ4')throw failure(403,'Spreadsheet CatKeu Original dilindungi dan tidak dapat dihubungkan.');
}
export function checkLink(link,id){
 if(!link)return;
 let u;try{u=new URL(link)}catch{throw failure(400,'Tautan Google Sheets tidak valid.')}
 if(u.origin!=='https://docs.google.com'||u.pathname.match(/^\/spreadsheets\/d\/([\w-]+)(?:\/|$)/)?.[1]!==id)throw failure(400,'File yang dipilih harus sama dengan tautan Google Sheets.');
}
export async function inspectExisting({id,workspace,token,env,fetcher=fetch}){
 await protectSheet(id,env);
 const r=await fetcher('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?fields='+encodeURIComponent('id,name,mimeType,ownedByMe,trashed,appProperties,capabilities(canEdit)'),{headers:{authorization:'Bearer '+token}});
 if(!r.ok)throw failure(403,'Pilih file melalui Google Picker dan pastikan Anda pemiliknya.');
 const f=await r.json();
 if(f.id!==id||f.mimeType!=='application/vnd.google-apps.spreadsheet'||f.ownedByMe!==true||f.trashed||f.capabilities?.canEdit!==true||f.appProperties?.catkeuWorkspace&&f.appProperties.catkeuWorkspace!==workspace.id)throw failure(403,'Gunakan Google Sheets milik sendiri yang belum terhubung ke workspace lain.');
 const sheet=new Sheets(id,token,fetcher).useSubcategories();
 let m;
 try{m=await sheet.inspect()}catch(e){
  if(e.status)throw e;
  const info=await sheet.request('?fields='+encodeURIComponent('properties(title),sheets(properties(sheetId,title,gridProperties),tables(tableId,name,range))'));
  const s=info.sheets?.[0];
  if(info.sheets?.length!==1||s.tables?.length||s.properties.gridProperties?.rowCount<11||s.properties.gridProperties?.columnCount<9)throw failure(409,'Format tidak kompatibel. Gunakan template CatKeu atau spreadsheet kosong dengan satu sheet.');
  const values=await sheet.values("'"+String(s.properties.title).replace(/'/g,"''")+"'",'FORMULA');
  if(values.some(occupied))throw failure(409,'File berisi data dengan format berbeda. Gunakan fitur import ke spreadsheet baru; data lama tidak diubah.');
  return {title:String(f.name||info.properties.title),mode:'empty',count:0,missing:0,fingerprint:await digest(JSON.stringify([id,s.properties,values]))};
 }
 if(!Number.isInteger(m.end)||m.end<11||m.end>m.rowCount)throw failure(409,'Batas tabel transaksi tidak valid.');
 const range="'Pengeluaran'!A10:I"+m.end;
 const values=await sheet.values(range),formulas=await sheet.values(range,'FORMULA');
 if(formulas.some(row=>row.some(v=>typeof v==='string'&&v.startsWith('='))))throw failure(409,'Tabel transaksi mengandung rumus. Gunakan salinan berisi nilai tanpa rumus.');
 if(m.end<m.rowCount&&(await sheet.values("'Pengeluaran'!A"+(m.end+1)+":I"+m.rowCount,'FORMULA')).some(occupied))throw failure(409,'Ada data di bawah tabel transaksi. Rapikan dahulu agar data tidak bergeser.');
 const ids=new Set();let count=0,missing=0;
 for(const row of values.slice(1)){
  if(!occupied(row))continue;
  if(!dateFrom(row[0])||!Number.isFinite(amountFrom(row[3]))||amountFrom(row[3])<0||!String(row[1]||'').trim())throw failure(409,'Ada tanggal, kategori, atau nominal transaksi yang tidak valid.');
  const tx=row[7];
  if(tx){if(typeof tx!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tx)||ids.has(tx.toLowerCase()))throw failure(409,'Transaction ID tidak valid atau ganda.');ids.add(tx.toLowerCase())}else missing++;
  count++;
 }
 return {title:String(f.name||m.title),mode:'compatible',count,missing,fingerprint:await digest(JSON.stringify([id,m.sheetId,m.tableId,m.end,values,formulas]))};
}
