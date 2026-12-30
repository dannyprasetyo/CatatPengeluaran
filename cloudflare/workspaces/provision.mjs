import {HEADERS} from '../../model.js';
import {Sheets} from '../../sheets.js';
import {inspectExisting} from './existing-sheet.mjs';
import {failure} from './security.mjs';
const types={spreadsheet:'application/vnd.google-apps.spreadsheet',folder:'application/vnd.google-apps.folder'};
const fields='id,mimeType,trashed,ownedByMe,appProperties,capabilities(canEdit,canAddChildren)';
const fileId=/^[\w-]{10,200}$/;
const root='https://www.googleapis.com/drive/v3/files';
export async function provisionResources({storage,workspace,token,env={},fingerprint,fetcher=fetch}){
 if(!/^[0-9a-f-]{36}$/i.test(workspace.id))throw failure(400,'Workspace tidak valid.');
 const tagged=(file,kind)=>file&&fileId.test(file.id||'')&&file.mimeType===types[kind]&&file.ownedByMe===true&&!file.trashed&&file.appProperties?.catkeuWorkspace===workspace.id&&file.appProperties?.catkeuKind===kind&&(kind==='folder'?file.capabilities?.canAddChildren===true:file.capabilities?.canEdit===true);
 async function request(url,opts={}){
  let response;try{response=await fetcher(url,{...opts,headers:{authorization:'Bearer '+token,...(opts.body?{'content-type':'application/json'}:{})}})}catch{throw failure(502,'Google belum mengonfirmasi perubahan. Coba lagi tanpa membuat duplikat.')}
  if(!response.ok)throw failure(response.status,'Google belum mengonfirmasi izin atau perubahan.');
  return response.json();
 }
 async function ensure(kind){
  const key='resource:'+kind,attempt='attempt:'+kind;
  const saved=await storage.get(key);
  if(saved){
   const file=await request(root+'/'+encodeURIComponent(saved)+'?fields='+encodeURIComponent(fields));
   if(!tagged(file,kind)||file.id!==saved)throw failure(409,'Resource workspace berubah atau izin pemilik tidak valid.');
   return file.id;
  }
  const q="trashed = false and appProperties has { key='catkeuWorkspace' and value='"+workspace.id+"' } and appProperties has { key='catkeuKind' and value='"+kind+"' }";
  const matches=await request(root+'?'+new URLSearchParams({q,fields:'nextPageToken,files('+fields+')',pageSize:'100',spaces:'drive'}));
  const candidates=matches.files||[];
  if(matches.nextPageToken||candidates.length>1||candidates.some(f=>!tagged(f,kind)))throw failure(409,'Resource workspace ganda atau tidak valid. Jangan lanjutkan sebelum pemeriksaan.');
  if(candidates.length===1){await storage.put(key,candidates[0].id);return candidates[0].id}
  if(await storage.get(attempt))throw failure(409,'Pembuatan file sebelumnya belum terkonfirmasi. Coba lagi setelah Drive selesai memproses; tidak ada file kedua yang dibuat.');
  await storage.put(attempt,true);
  let file;try{file=await request(root+'?fields='+encodeURIComponent(fields),{method:'POST',body:JSON.stringify({name:(kind==='folder'?'Lampiran CatKeu — ':'CatKeu — ')+workspace.name,mimeType:types[kind],appProperties:{catkeuWorkspace:workspace.id,catkeuKind:kind}})})}
  catch(e){if([400,401,403,404].includes(e.status))await storage.delete(attempt);throw e}
  if(!tagged(file,kind))throw failure(409,'Google belum mengonfirmasi kepemilikan file.');
  await storage.put(key,file.id);return file.id;
 }
 let spreadsheetId,existingPlan;
 if(workspace.source==='existing'){
  spreadsheetId=workspace.spreadsheetId;
  const plan=existingPlan=await inspectExisting({id:spreadsheetId,workspace,token,env,fetcher});
  if(fingerprint&&plan.fingerprint!==fingerprint)throw failure(409,'Spreadsheet berubah. Periksa ulang sebelum menghubungkan.');
  if(workspace.ready&&plan.mode!=='compatible')throw failure(409,'Spreadsheet aktif tidak kompatibel.');
 }
 const folderId=await ensure('folder');
 if(!spreadsheetId)spreadsheetId=await ensure('spreadsheet');
 const sheet=new Sheets(spreadsheetId,token,fetcher).useSubcategories();
 if(existingPlan){
  const check=await inspectExisting({id:spreadsheetId,workspace,token,env,fetcher});
  if(check.fingerprint!==existingPlan.fingerprint)throw failure(409,'Spreadsheet berubah selama persiapan. Periksa ulang.');
  if(check.mode==='compatible')return {folderId,spreadsheetId};
 }
 try{await sheet.inspect();if(existingPlan)throw failure(409,'Spreadsheet berubah selama persiapan.')}catch(e){
  if(existingPlan&&e.status)throw e;
  const info=await sheet.request('?fields='+encodeURIComponent('properties(title),sheets(properties(sheetId,title,gridProperties),tables(tableId,name,range))'));
  if(info.sheets?.length!==1||info.sheets[0].tables?.length)throw failure(409,'Struktur spreadsheet sudah berubah. Tidak ada data yang ditimpa.');
  const {sheetId,title}=info.sheets[0].properties;
  const existing=await sheet.values("'"+String(title).replace(/'/g,"''")+"'",'FORMULA');
  if(existing.some(row=>row.some(v=>v!==''&&v!=null)))throw failure(409,'Spreadsheet belum kosong. Tidak ada data yang ditimpa.');
  const headers=[...HEADERS,'Created By','Transaction ID','Subkategori'];
  await sheet.batch([
   {updateSheetProperties:{properties:{sheetId,title:'Pengeluaran'},fields:'title'}},
   {updateSpreadsheetProperties:{properties:{locale:'id_ID',timeZone:'Asia/Jakarta'},fields:'locale,timeZone'}},
   {updateCells:{start:{sheetId,rowIndex:9,columnIndex:0},rows:[{values:headers.map(h=>sheet.cell(h))}],fields:'userEnteredValue'}},
   {addTable:{table:{name:'TransaksiPengeluaran',range:{sheetId,startRowIndex:9,endRowIndex:11,startColumnIndex:0,endColumnIndex:9},columnProperties:headers.map((columnName,columnIndex)=>({columnIndex,columnName,columnType:columnIndex===0?'DATE':columnIndex===3?'CURRENCY':'TEXT'}))}}}
  ]);
  await sheet.inspect();
 }
 return {folderId,spreadsheetId};
}
