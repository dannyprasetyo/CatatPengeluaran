import {HEADERS,sameRow} from './model.js';
const root='https://sheets.googleapis.com/v4/spreadsheets/';
export const extractId=s=>{const v=s.trim();return v.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/)?.[1]||(/^[\w-]{20,}$/.test(v)?v:'')};
export class Sheets {
 constructor(id,token,fetcher=fetch){this.base=root+encodeURIComponent(id);this.token=token;this.fetcher=fetcher}
 async request(path='',options={}){
  let res;try{res=await this.fetcher(this.base+path,{...options,cache:'no-store',headers:{Authorization:'Bearer '+this.token,'Content-Type':'application/json',...options.headers}})}catch{throw new Error('Jaringan tidak dapat dihubungi. Muat ulang sebelum mencoba menyimpan lagi.')}
  const body=await res.json().catch(()=>({}));if(!res.ok){const e=new Error(res.status===401?'Sesi Google berakhir. Hubungkan akun kembali.':res.status===403?'Akses Google Sheets ditolak. Periksa izin dan pengaktifan Sheets API.':body.error?.message||'Google Sheets tidak dapat diakses ('+res.status+').');e.status=res.status;throw e}return body;
 }
 async values(range,render='UNFORMATTED_VALUE'){return (await this.request('/values/'+encodeURIComponent(range)+'?valueRenderOption='+render+'&dateTimeRenderOption=SERIAL_NUMBER')).values||[]}
 async inspect(){
  const meta=await this.request('?fields='+encodeURIComponent('properties(title),sheets(properties(sheetId,title),tables(tableId,name,range))'));
  const s=meta.sheets?.find(x=>x.properties.title==='Pengeluaran');if(!s)throw new Error('Sheet Pengeluaran tidak ditemukan.');
  const header=(await this.values("'Pengeluaran'!A10:F10"))[0]||[];
  if(!HEADERS.every((h,i)=>String(header[i]||'').trim().toLowerCase()===h.toLowerCase()))throw new Error('Header A10:F10 berubah. Aplikasi mengunci penyimpanan untuk melindungi data.');
  const table=s.tables?.find(t=>t.range?.startRowIndex===9&&(t.range.startColumnIndex??0)===0&&t.range.endColumnIndex===6);
  if(!table)throw new Error('Tabel transaksi A10:F tidak ditemukan. Aplikasi berhenti agar tidak menimpa data.');
  this.meta={sheetId:s.properties.sheetId,tableId:table.tableId,end:table.range.endRowIndex,title:meta.properties.title,tableName:table.name};
  return this.meta;
 }
 async read(){const m=await this.inspect();return m.end>10?this.values("'Pengeluaran'!A11:F"+m.end):[]}
 async batch(requests){return this.request(':batchUpdate',{method:'POST',body:JSON.stringify({requests})})}
 cell(v){return {userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}}
 async add(values){const m=await this.inspect();const cells=values.map(v=>this.cell(v));cells[0].userEnteredFormat={numberFormat:{type:'DATE',pattern:'d mmmm yyyy'}};cells[3].userEnteredFormat={numberFormat:{type:'CURRENCY',pattern:'"Rp" #,##0'}};return this.batch([{appendCells:{tableId:m.tableId,rows:[{values:cells}],fields:'userEnteredValue,userEnteredFormat.numberFormat'}}])}
 async checkRow(t){
  const m=await this.inspect();if(!Number.isInteger(t.row)||t.row<11||t.row>m.end)throw new Error('Baris sudah berpindah. Muat ulang data.');
  const range="'Pengeluaran'!A"+t.row+":F"+t.row;
  const actual=(await this.values(range))[0]||[];if(!sameRow(actual,t.raw))throw new Error('Transaksi sudah berubah di spreadsheet. Muat ulang dan pilih kembali.');
  const entered=(await this.values(range,'FORMULA'))[0]||[];if(entered.some(v=>typeof v==='string'&&v.startsWith('=')))throw new Error('Baris mengandung rumus atau teks berawalan =. Ubah langsung melalui Google Sheets.');
  return {m,range}
 }
 async edit(t,values){const {m}=await this.checkRow(t);let cells=values.map(v=>this.cell(v));cells[0].userEnteredFormat={numberFormat:{type:'DATE',pattern:'d mmmm yyyy'}};cells[3].userEnteredFormat={numberFormat:{type:'CURRENCY',pattern:'"Rp" #,##0'}};return this.batch([{updateCells:{start:{sheetId:m.sheetId,rowIndex:t.row-1,columnIndex:0},rows:[{values:cells}],fields:'userEnteredValue'}},{updateCells:{start:{sheetId:m.sheetId,rowIndex:t.row-1,columnIndex:0},rows:[{values:[{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'d mmmm yyyy'}}}]}],fields:'userEnteredFormat.numberFormat'}}])}
 async remove(t){const {range}=await this.checkRow(t);return this.request('/values/'+encodeURIComponent(range)+':clear',{method:'POST',body:'{}'})}
}
