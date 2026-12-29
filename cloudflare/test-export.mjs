import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {buildReport,exportFilename} from '../dist/export-model.js';
import {generateExportPDF} from '../dist/export-pdf.js';
const mk=(date,detail,category,createdBy,amount,opts={})=>({date,detail,category,createdBy,amount,...opts});
const rows=[mk('2026-12-29','Kambing','Belanja Dapur','Danny',50000),mk('2026-12-29','Telur','Belanja Dapur','Sissy',21000),mk('2026-12-28','Maksi','Kebutuhan Rumah Tangga','Danny',50000),...[[50000,'Des'],[5400,'Ush'],[50000,'Cek'],[50000,'Kambing'],[10000,'Coba'],[50000,'Listrik dan percobaan yg lain']].map(([a,d],i)=>mk('2026-12-27',d,i===2?'Belanja Dapur':i===3||i===5?'Hunian & Tagihan':'Kebutuhan Rumah Tangga','Danny',a)),mk('2026-12-27','Obat','Kesehatan','Sissy',25000)];
const filters={period:'pickMonth',year:'2026',month:'12',user:'all',category:'',subcategory:''},now='2026-12-29';
const all=buildReport(rows,filters,now);assert.equal(all.total,361400);assert.equal(all.rows.length,10);assert.equal(all.days[2].total,240400);assert.deepEqual(all.users.map(g=>[g.name,g.total]),[['Danny',315400],['Sissy',46000]]);
const single=buildReport(rows,{...filters,user:'name:Danny'},now);assert.equal(single.total,315400);assert.equal(single.rows.length,8);
assert.equal(buildReport(rows,{...filters,user:'name:Sissy',category:'Kesehatan'},now).total,25000);
assert.equal(buildReport(rows,{...filters,period:'custom',start:'2026-12-28',end:'2026-12-29'},now).total,121000);
assert.equal(buildReport(rows,{...filters,period:'custom',start:'2026-12-29',end:'2026-12-27'},now).valid,false);
assert.equal(buildReport([...rows,mk('2024-03-05','Lama','Kesehatan','Danny',1000)],{...filters,period:'all'},now).total,362400);
assert.equal(exportFilename(single),'CatKeu_Danny_2026-12-01_2026-12-31.pdf');
const resources={PDFLib,fontkit,regular:readFileSync(new URL('../dist/export-libs/noto-sans-latin-400-normal.woff',import.meta.url)),bold:readFileSync(new URL('../dist/export-libs/noto-sans-latin-700-normal.woff',import.meta.url)),logo:readFileSync(new URL('../dist/icons/catkeu-192.png',import.meta.url))};
async function textOf(bytes){const doc=await getDocument({data:new Uint8Array(bytes),isEvalSupported:false}).promise;let text='';for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);text+=(await page.getTextContent()).items.map(x=>x.str).join(' ')+'\n';}const n=doc.numPages;await doc.destroy();return {text,n};}
const a=await generateExportPDF(all,resources),s=await generateExportPDF(single,resources);
const aa=await textOf(a),ss=await textOf(s);
assert.match(aa.text,/Rp 361\.400/);assert.match(aa.text,/Rp 240\.400/);assert.match(aa.text,/Dibuat oleh/);assert.match(aa.text,/Sissy/);assert.match(ss.text,/Rp 315\.400/);assert.doesNotMatch(ss.text,/Sissy/);assert.match(ss.text,/Rp 215\.400/);
const large=buildReport(Array.from({length:150},(_,i)=>mk('2026-12-27','Transaksi '+String(i+1).padStart(3,'0')+(i===30?' '+('deskripsi panjang '.repeat(40)):'') ,'Transportasi',i%2?'Danny':'Sissy',1000,{subcategory:'Bensin',account:'Tunai'})),filters,now);
const b=await generateExportPDF(large,resources),bb=await textOf(b);assert.ok(bb.n>2);assert.match(bb.text,/Halaman 1 \/ /);assert.match(bb.text,/lanjutan/);assert.match(bb.text,/Rp 150\.000/);assert.match(bb.text,/Rekening: Tunai/);assert.match(bb.text,/Bensin/);for(let i=1;i<=150;i++)assert.equal((bb.text.match(new RegExp('Transaksi '+String(i).padStart(3,'0')+'\\b','g'))||[]).length,1);
if(process.env.EXPORT_TEST_DIR){for(const [name,bytes] of [['all.pdf',a],['single.pdf',s],['large.pdf',b]])writeFileSync(process.env.EXPORT_TEST_DIR+'/'+name,bytes);}
console.log('PASS: PDF all users, per user, filter category, date range, all time, multi-page, full daily subtotal, row integrity, page numbering, account & subcategory.');
