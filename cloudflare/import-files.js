import {parseCSV,parseTable,parsePDFLines,parseReportPage,MAX_ROWS} from './import-parser.js';
import {loadEngine} from './receipt-scanner.js';
let excel;
const base=new URL('./import-libs/',import.meta.url);
function excelEngine(){if(globalThis.ExcelJS)return Promise.resolve(globalThis.ExcelJS);if(!excel)excel=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('exceljs.min.js',base).href;s.onload=()=>globalThis.ExcelJS?resolve(globalThis.ExcelJS):reject(Error('Pembaca Excel tidak tersedia.'));s.onerror=()=>{s.remove();reject(Error('Pembaca Excel gagal dimuat.'));};document.head.append(s);}).catch(e=>{excel=null;throw e});return excel;}
function value(v){if(v==null||typeof v!=='object'||v instanceof Date)return v;if('result' in v)return value(v.result);if(v.richText)return v.richText.map(x=>x.text).join('');return v.text??'';}
function combine(target,part){target.rows.push(...part.rows);target.unread.push(...part.unread);if(target.rows.length>MAX_ROWS)throw Error('Maksimal '+MAX_ROWS+' transaksi per import.');}
export function pdfLines(items){const groups=[];for(const item of items){if(!item.str?.trim())continue;const y=item.transform[5],x=item.transform[4];let row=groups.find(r=>Math.abs(r.y-y)<3);if(!row){row={y,items:[]};groups.push(row);}row.items.push({x,s:item.str});}return groups.sort((a,b)=>b.y-a.y).map(r=>r.items.sort((a,b)=>a.x-b.x).map(i=>i.s).join(' '));}
export async function readImport(file,progress=()=>{},cancel=()=>false){
 if(file.size>20*1024*1024)throw Error('Maksimal ukuran file 20 MB.');
 const output={rows:[],unread:[]},ext=file.name.split('.').at(-1).toLowerCase();
 if(ext==='csv')return parseTable(parseCSV((await file.text()).replace(/^\uFEFF/,'')));
 if(ext==='xlsx'){
  progress('Membaca workbook Excel…');const X=await excelEngine();const book=new X.Workbook();await book.xlsx.load(await file.arrayBuffer());
  for(const sheet of book.worksheets){if(cancel())throw Error('Import dibatalkan.');if(sheet.rowCount>30000||sheet.columnCount>200)throw Error('Ukuran tabel terlalu besar.');const rows=[];sheet.eachRow({includeEmpty:false},r=>rows.push(Array.from({length:sheet.columnCount},(_,i)=>value(r.getCell(i+1).value))));combine(output,parseTable(rows,sheet.name));}return output;
 }
 if(ext!=='pdf')throw Error('Pilih PDF, XLSX, atau CSV.');
 const pdfjs=await import('./import-libs/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
 const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,useSystemFonts:true,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href});
 let worker,reportLayout;
 try{const doc=await task.promise;if(doc.numPages>100)throw Error('Maksimal 100 halaman PDF per import.');
  for(let i=1;i<=doc.numPages;i++){
   if(cancel())throw Error('Import dibatalkan.');progress('Membaca PDF '+i+'/'+doc.numPages+'…');
   const page=await doc.getPage(i);const textItems=(await page.getTextContent()).items;let lines=pdfLines(textItems);
   const report=parseReportPage(textItems,reportLayout,'PDF halaman '+i);if(report){reportLayout=report.layout;combine(output,report);page.cleanup();continue;}
   if(lines.join('').length<30){
    progress('OCR halaman '+i+'/'+doc.numPages+'…');
    if(!worker){const engine=await loadEngine(),ocr=new URL('./ocr/',import.meta.url);worker=await engine.createWorker(['ind','eng'],1,{workerPath:new URL('worker.min.js',ocr).href,corePath:new URL('core',ocr).href,langPath:new URL('lang',ocr).href,workerBlobURL:false});}
    const v=page.getViewport({scale:1}),vp=page.getViewport({scale:Math.min(2.5,2200/Math.max(v.width,v.height))}),canvas=document.createElement('canvas');canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport:vp}).promise;const result=await worker.recognize(canvas);lines=result.data.text.split(/\r?\n/);canvas.width=canvas.height=0;
   }
   if(!lines.length)output.unread.push('PDF halaman '+i+': tidak ada teks terbaca.');
   combine(output,parsePDFLines(lines,'PDF halaman '+i));page.cleanup();
  }
  return output;
 }finally{if(worker)await worker.terminate();await task.destroy();}
}
