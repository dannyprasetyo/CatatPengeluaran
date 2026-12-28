import {HEADERS,sameRow,dateFrom,amountFrom} from './model.js';
const root='https://sheets.googleapis.com/v4/spreadsheets/';
export const extractId=s=>{const v=s.trim();return v.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/)?.[1]||(/^[\w-]{20,}$/.test(v)?v:'')};
export class Sheets {
 constructor(id,token,fetcher=(url,options)=>globalThis.fetch(url,options)){this.base=root+encodeURIComponent(id);this.token=token;this.fetcher=fetcher;this.width=6;this.last='F'}
 useCreators(){this.width=7;this.last='G';return this}
 useTransactionIds(){this.width=8;this.last='H';return this}
 useSubcategories(){this.width=9;this.last='I';return this}
 async request(path='',options={}){
  const read=(!options.method||options.method==='GET');
  const headers={Authorization:'Bearer '+this.token,...(options.body!==undefined?{'Content-Type':'application/json'}:{}),...options.headers};
  const request=this.fetcher;
  let res;
  for(let attempt=0;attempt<(read?2:1);attempt++){
   try{res=await request(this.base+path,{...options,cache:'no-store',mode:'cors',credentials:'omit',headers})}
   catch(cause){
    if(read&&attempt===0){await new Promise(resolve=>setTimeout(resolve,600));continue}
    const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
    const detail=cause instanceof Error?cause.message:'Koneksi gagal';
    throw new Error(offline?'HP sedang offline. Aktifkan internet lalu hubungkan ulang.':read?'Google Sheets API tidak bisa dihubungi ('+detail+'). Periksa internet lalu hubungkan ulang.':'Koneksi terputus saat menyimpan ('+detail+'). Muat ulang dan periksa spreadsheet sebelum mencoba kembali.',{cause});
   }
   if(read&&attempt===0&&(res.status===429||res.status>=500)){await new Promise(resolve=>setTimeout(resolve,600));continue}
   break;
  }
  const body=await res.json().catch(()=>({}));
  if(!res.ok){
   const detail=typeof body.error?.message==='string'?body.error.message:'';
   let msg=res.status===401?'Sesi Google berakhir. Hubungkan akun kembali.':res.status===403?'Google Sheets menolak akses. Periksa izin akun, Test user, dan Sheets API.':res.status===404?'Spreadsheet tidak ditemukan. Pastikan tautan dan izin akses benar.':'Google Sheets tidak dapat diakses ('+res.status+').';
   if(detail)msg+=' '+detail;
   const e=new Error(msg);e.status=res.status;throw e;
  }
  return body;
 }
 async values(range,render='UNFORMATTED_VALUE'){return (await this.request('/values/'+encodeURIComponent(range)+'?valueRenderOption='+render+'&dateTimeRenderOption=SERIAL_NUMBER')).values||[]}
 async inspect(){
  const meta=await this.request('?fields='+encodeURIComponent('properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),tables(tableId,name,range))'));
  const s=meta.sheets?.find(x=>x.properties.title==='Pengeluaran');if(!s)throw new Error('Sheet Pengeluaran tidak ditemukan.');
  const header=(await this.values("'Pengeluaran'!A10:"+this.last+"10"))[0]||[];
  if(!(this.width===9?[...HEADERS,"Created By","Transaction ID","Subkategori"]:this.width===8?[...HEADERS,"Created By","Transaction ID"]:this.width===7?[...HEADERS,"Created By"]:HEADERS).every((h,i)=>String(header[i]||'').trim().toLowerCase()===h.toLowerCase()))throw new Error('Header A10:F10 berubah. Aplikasi mengunci penyimpanan untuk melindungi data.');
  const table=s.tables?.find(t=>t.range?.startRowIndex===9&&(t.range.startColumnIndex??0)===0&&t.range.endColumnIndex===this.width);
  if(!table)throw new Error('Tabel transaksi A10:F tidak ditemukan. Aplikasi berhenti agar tidak menimpa data.');
  this.meta={sheetId:s.properties.sheetId,tableId:table.tableId,end:table.range.endRowIndex,rowCount:s.properties.gridProperties?.rowCount,columnCount:s.properties.gridProperties?.columnCount,tableRange:table.range,title:meta.properties.title,tableName:table.name};
  return this.meta;
 }
 async migrateCreators(){
  let m;try{m=await this.inspect()}catch(e){
   this.useCreators();await this.verifyCreators();return;
  }
  const old=m.end>10?await this.values("'Pengeluaran'!A11:F"+m.end):[];
  const target=await this.values("'Pengeluaran'!G10:G"+m.end,"FORMULA");
  if(target.some(r=>r.some(v=>v!==null&&v!==undefined&&v!=='')))throw new Error('Kolom G sudah berisi data. Migrasi dibatalkan agar data tidak tertimpa.');
  const occupied=r=>r.some(v=>v!==null&&v!==undefined&&v!=='');
  for(const r of old){if(occupied(r)&&(!dateFrom(r[0])||!Number.isFinite(amountFrom(r[3]))||amountFrom(r[3])<0))throw new Error('Ada baris lama yang tidak valid. Periksa tabel sebelum migrasi.');}
  const rows=old.map(r=>({values:[occupied(r)?this.cell('Danny'):{}]}));
  const requests=[{updateTable:{table:{tableId:m.tableId,range:{...m.tableRange,endColumnIndex:7}},fields:'range'}},{updateCells:{start:{sheetId:m.sheetId,rowIndex:9,columnIndex:6},rows:[{values:[this.cell('Created By')]},...rows],fields:'userEnteredValue'}}];
  await this.batch(requests);
  this.useCreators();await this.verifyCreators();
 }
 async verifyCreators(){
  const rows=await this.read();for(const r of rows){const occupied=r.slice(0,6).some(v=>v!==null&&v!==undefined&&v!=='');if(occupied&&r[6]!=='Danny'||!occupied&&r[6])throw new Error('Kolom Created By belum valid. Migrasi tidak diaktifkan.');}
 }
 async read(){const m=await this.inspect();return m.end>10?this.values("'Pengeluaran'!A11:"+this.last+m.end):[]}
 async batch(requests){return this.request(':batchUpdate',{method:'POST',body:JSON.stringify({requests})})}
 cell(v){return {userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}}
 // Only column B in the inspected transaction table; never replace text in notes or other sheets.
 async renameCategory(oldName,newName){
  const m=await this.inspect();
  if(m.end<=10)return 0;
  const range="'Pengeluaran'!B11:B"+m.end;
  const values=await this.values(range),entered=await this.values(range,'FORMULA');
  if(values.some((r,i)=>r[0]===oldName&&entered[i]?.[0]!==oldName))throw Object.assign(new Error('Kategori berasal dari rumus. Periksa kolom B sebelum mengubah kategori.'),{status:409});
  const count=values.filter(r=>r[0]===oldName).length;
  if(!count)return 0;
  const current=await this.inspect();
  if(current.sheetId!==m.sheetId||current.tableId!==m.tableId||current.end!==m.end)throw Object.assign(new Error('Struktur spreadsheet berubah. Coba lagi.'),{status:409});
  const result=await this.batch([{findReplace:{find:oldName,replacement:newName,matchCase:true,matchEntireCell:true,searchByRegex:false,includeFormulas:false,range:{sheetId:m.sheetId,startRowIndex:10,endRowIndex:m.end,startColumnIndex:1,endColumnIndex:2}}}]);
  if((await this.values(range)).some(r=>r[0]===oldName))throw Object.assign(new Error('Masih ada kategori lama di spreadsheet. Periksa lalu coba kembali.'),{status:409});
  return result.replies?.[0]?.findReplace?.occurrencesChanged??count;
 }
 async add(values){
  const m=await this.inspect();
  const occupied=r=>(r||[]).some(v=>v!==null&&v!==undefined&&v!=='');
  const existing=m.end>10?await this.values("'Pengeluaran'!A11:"+this.last+m.end,'FORMULA'):[];
  let last=0;
  existing.forEach((row,index)=>{if(occupied(row))last=index+1});
  const row=11+last;
  const requests=[];
  if(row>m.end){
   if(!Number.isInteger(m.rowCount)||row>m.rowCount+1)throw new Error('Batas tabel tidak valid. Periksa Google Sheets.');
   if(row===m.rowCount+1)requests.push({appendDimension:{sheetId:m.sheetId,dimension:'ROWS',length:1}});
   else if(occupied((await this.values("'Pengeluaran'!A"+row+":"+this.last+row,'FORMULA'))[0]))throw new Error('Tabel penuh dan baris di bawahnya berisi data. Perluas tabel di Google Sheets terlebih dahulu.');
   requests.push({updateTable:{table:{tableId:m.tableId,range:{...m.tableRange,sheetId:m.sheetId,endRowIndex:row}},fields:'range'}});
  }else if(occupied((await this.values("'Pengeluaran'!A"+row+":"+this.last+row,'FORMULA'))[0]))throw new Error('Baris tujuan sudah terisi. Muat ulang sebelum menyimpan.');
  const start={sheetId:m.sheetId,rowIndex:row-1,columnIndex:0};
  requests.push({updateCells:{start,rows:[{values:values.map(v=>this.cell(v))}],fields:'userEnteredValue'}});
  requests.push({updateCells:{start,rows:[{values:[{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'d mmmm yyyy'}}}]}],fields:'userEnteredFormat.numberFormat'}});
  requests.push({updateCells:{start:{...start,columnIndex:3},rows:[{values:[{userEnteredFormat:{numberFormat:{type:'CURRENCY',pattern:'"Rp" #,##0'}}}]}],fields:'userEnteredFormat.numberFormat'}});
  return this.batch(requests);
 }
 async checkRow(t){
  const m=await this.inspect();if(!Number.isInteger(t.row)||t.row<11||t.row>m.end)throw new Error('Baris sudah berpindah. Muat ulang data.');
  const range="'Pengeluaran'!A"+t.row+":"+this.last+t.row;
  const actual=(await this.values(range))[0]||[];if(!sameRow(actual,t.raw,this.width))throw new Error('Transaksi sudah berubah di spreadsheet. Muat ulang dan pilih kembali.');
  const entered=(await this.values(range,'FORMULA'))[0]||[];if(entered.some(v=>typeof v==='string'&&v.startsWith('=')))throw new Error('Baris mengandung rumus atau teks berawalan =. Ubah langsung melalui Google Sheets.');
  return {m,range}
 }
 async edit(t,values){const {m}=await this.checkRow(t);let cells=values.map(v=>this.cell(v));cells[0].userEnteredFormat={numberFormat:{type:'DATE',pattern:'d mmmm yyyy'}};cells[3].userEnteredFormat={numberFormat:{type:'CURRENCY',pattern:'"Rp" #,##0'}};return this.batch([{updateCells:{start:{sheetId:m.sheetId,rowIndex:t.row-1,columnIndex:0},rows:[{values:cells}],fields:'userEnteredValue'}},{updateCells:{start:{sheetId:m.sheetId,rowIndex:t.row-1,columnIndex:0},rows:[{values:[{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'d mmmm yyyy'}}}]}],fields:'userEnteredFormat.numberFormat'}}])}
 async remove(t){
  const {m}=await this.checkRow(t);
  // Remove an entire table row (A:F), not the whole spreadsheet row.
  // Do not shift unrelated data located below this table.
  if(!Number.isInteger(m.rowCount)||!Number.isInteger(m.end)||m.end>m.rowCount)throw new Error('Batas tabel tidak valid. Periksa Google Sheets.');
  if(m.end<m.rowCount){
   const below=await this.values("'Pengeluaran'!A"+(m.end+1)+":"+this.last+m.rowCount,'FORMULA');
   if(below.some(row=>row.some(v=>v!==null&&v!==undefined&&v!=='')))throw new Error('Ada data di bawah tabel. Hapus melalui Google Sheets agar data lain tidak bergeser.');
  }
  const range={sheetId:m.sheetId,startRowIndex:t.row-1,endRowIndex:t.row,startColumnIndex:0,endColumnIndex:this.width};
  return this.batch([{deleteRange:{range,shiftDimension:'ROWS'}}]);
 }
}

