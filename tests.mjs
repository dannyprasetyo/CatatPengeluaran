import test from 'node:test';import assert from 'node:assert/strict';
import {HEADERS,serial,dateFrom,monthLabel,parseRows,rangeFor,inRange,sum,groupBy,trend,comparableRange,rowValues,validDate} from './model.js';
import {Sheets,extractId} from './sheets.js';
const example=[serial('2026-11-01'),'Jajan dan makan','Contoh',10000,'BCA','Oktober - November'];
const second=[serial('2026-11-01'),'Kebutuhan Pribadi','Contoh',5000,'Tabungan','Oktober - November'];
test('tanggal serial dan label bulan tahun',()=>{assert.equal(dateFrom(example[0]),'2026-11-01');assert.equal(dateFrom('1 November 2026'),'2026-11-01');assert.equal(monthLabel('2026-12-26'),'Desember 2026');assert.equal(validDate('2026-02-30'),false)});
test('baris lama tetap terbaca, nomor baris benar, label lama tidak diubah',()=>{let p=parseRows([example,[],second, ['invalid','X','',500]]);assert.equal(p.skipped,1);assert.equal(p.items[0].row,13);assert.equal(sum(p.items),15000);assert.equal(p.items[0].oldMonth,'Oktober - November')});
test('rekening opsional, detail literal, kategori custom, nominal negatif ditolak',()=>{let r=rowValues({date:'2026-12-26',category:'Hobi',detail:'=1+2',amount:50000});assert.deepEqual(r,[serial('2026-12-26'),'Hobi','=1+2',50000,'','Desember 2026']);for(const amount of [0,-1,NaN,'',1.25])assert.throws(()=>rowValues({date:'2026-12-26',category:'Hobi',detail:'Tes',amount}));});
test('filter kalender dan pembanding',()=>{const now='2026-12-26';const items=parseRows([example,second]).items;const y=rangeFor('year',now);assert.equal(y.start,'2026-01-01');assert.equal(y.end,'2026-12-31');assert.equal(sum(inRange(items,y)),15000);assert.equal(sum(inRange(items,rangeFor('month',now))),0);assert.equal(trend(items,y).length,12);assert.equal(groupBy(items,t=>t.category)[0].value,10000);assert.deepEqual(comparableRange('month',rangeFor('month',now),now),{start:'2026-11-01',end:'2026-11-26',valid:true,currentEnd:now})});
test('link spreadsheet',()=>assert.equal(extractId('https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz/edit?usp=drivesdk'),'abcdefghijklmnopqrstuvwxyz'));
function mock({header=HEADERS,current=example,formula=false,target=[],end=30,rowCount=100,below=[]}={}){let calls=[];const fetcher=async(url,opts)=>{const p=decodeURIComponent(url);const body=opts.body?JSON.parse(opts.body):null;calls.push({p,body});let value;if(p.includes('?fields='))value={properties:{title:'Transaksi_Pengeluaran'},sheets:[{properties:{title:'Pengeluaran',sheetId:5,gridProperties:{rowCount}},tables:[{name:'TransaksiPengeluaran',tableId:'table-1',range:{sheetId:5,startRowIndex:9,endRowIndex:end,startColumnIndex:0,endColumnIndex:6}}]}]};else if(p.includes('A10:F10'))value={values:[header]};else if(p.includes(':batchUpdate')||p.includes(':clear'))value={};else if(p.includes('A'+(end+1)+':F'+rowCount))value={values:below};else if(p.includes('A11:F'+end))value={values:[example,second]};else if(p.includes('A13:F13'))value={values:[target]};else if(p.includes('A11:F11'))value={values:[formula&&p.includes('FORMULA')?[...example.slice(0,5),'=MONTH(A11)']:current]};else throw Error(p);return new Response(JSON.stringify(value),{status:200})};return {api:new Sheets('id','token',fetcher),calls}}
test('tambah hanya baris kosong setelah data, memakai sheetId aktual',async()=>{const {api,calls}=mock();await api.add(rowValues({date:'2026-12-26',category:'Baru',amount:2500,detail:'=1+2'}));const a=calls.at(-1).body.requests[0].updateCells;assert.equal(a.start.sheetId,5);assert.equal(a.start.rowIndex,12);assert.equal(a.rows[0].values[2].userEnteredValue.stringValue,'=1+2');assert.equal(a.rows[0].values[4].userEnteredValue.stringValue,'');assert.equal(a.rows[0].values[5].userEnteredValue.stringValue,'Desember 2026')});
test('baris tujuan tidak kosong: dilarang menulis',async()=>{const {api,calls}=mock({target:['ada data']});await assert.rejects(api.add(example),/sudah terisi/);assert.equal(calls.some(x=>x.body),false)});
test('tabel penuh: perluas hanya pada baris kosong',async()=>{const {api,calls}=mock({end:12,rowCount:100});await api.add(example);const r=calls.at(-1).body.requests;assert.equal(r[0].updateTable.table.range.endRowIndex,13);assert.equal(r[1].updateCells.start.rowIndex,12)});
test('tabel mencapai batas sheet: tambah satu baris',async()=>{const {api,calls}=mock({end:12,rowCount:12});await api.add(example);const r=calls.at(-1).body.requests;assert.equal(r[0].appendDimension.length,1);assert.equal(r[1].updateTable.table.range.endRowIndex,13)});
test('schema berubah: operasi tulis dihentikan',async()=>{const {api,calls}=mock({header:['Tanggal','Nama','Detail','Nominal','Rekening','Bulan']});await assert.rejects(api.add(example),/Header/);assert.equal(calls.some(x=>x.body),false)});
test('edit target A-F baris 11; cek konflik dan rumus',async()=>{const t=parseRows([example]).items[0];const {api,calls}=mock();await api.edit(t,[...example.slice(0,3),11000,'','November 2026']);assert.equal(calls.at(-1).body.requests[0].updateCells.start.rowIndex,10);const conflict=mock({current:[...example.slice(0,3),1,'BCA','x']});await assert.rejects(conflict.api.edit(t,example),/sudah berubah/);assert.equal(conflict.calls.some(x=>x.body),false);const formula=mock({formula:true});await assert.rejects(formula.api.remove(t),/rumus/);assert.equal(formula.calls.some(x=>x.body),false)});
test('hapus satu baris tabel A-F, bukan sel kosong atau seluruh sheet',async()=>{const t=parseRows([example]).items[0];const {api,calls}=mock();await api.remove(t);assert.match(calls.at(-1).p,/:batchUpdate$/);assert.deepEqual(calls.at(-1).body,{requests:[{deleteRange:{range:{sheetId:5,startRowIndex:10,endRowIndex:11,startColumnIndex:0,endColumnIndex:6},shiftDimension:'ROWS'}}]});assert.equal(calls.filter(x=>x.body).length,1)});
test('penghapusan ditolak jika terdapat data lain di bawah tabel atau target berubah',async()=>{const t=parseRows([example]).items[0];for(const [options,msg] of [[{below:[['=SUM(D11:D30)']]},/data di bawah tabel/],[{current:second},/sudah berubah/]]){const {api,calls}=mock(options);await assert.rejects(api.remove(t),msg);assert.equal(calls.some(x=>x.body),false)}});
test('hapus baris terakhir sebatas A-F ketika tabel mencapai batas sheet',async()=>{const {api,calls}=mock({end:11,rowCount:11});await api.remove(parseRows([example]).items[0]);assert.equal(calls.at(-1).body.requests[0].deleteRange.range.endRowIndex,11)});

test('native fetch dipanggil dengan konteks global; GET tidak mengirim Content-Type',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=function(url,options){
   assert.equal(this,globalThis);
   assert.equal(options.headers.Authorization,'Bearer token');
   assert.equal(options.headers['Content-Type'],undefined);
   assert.equal(options.mode,'cors');
   return Promise.resolve(new Response(JSON.stringify({ok:true}),{status:200}));
  };
  assert.deepEqual(await new Sheets('id','token').request('?fields=properties'),{ok:true});
 }finally{globalThis.fetch=original}
});
test('gagal jaringan saat baca dicoba ulang, operasi tulis tidak dicoba ulang',async()=>{
 let calls=0;const a=new Sheets('id','token',async()=>{calls++;if(calls===1)throw new TypeError('Failed to fetch');return new Response('{}',{status:200})});
 await a.request();assert.equal(calls,2);
 calls=0;const b=new Sheets('id','token',async()=>{calls++;throw new TypeError('Failed to fetch')});
 await assert.rejects(b.request(':batchUpdate',{method:'POST',body:'{}'}),/periksa spreadsheet/);assert.equal(calls,1);
});
