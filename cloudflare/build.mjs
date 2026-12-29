import {mkdir,rm,copyFile,cp,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'dist');
await rm(dist,{recursive:true,force:true});
await mkdir(dist,{recursive:true});
for(const name of ['styles.css','appearance.js','model.js','category-icons.js','manifest.webmanifest'])await copyFile(path.join(root,name),path.join(dist,name));
for(const name of ['app.js','index.html','sw.js','browser-sheets.js','dropdowns.js','calendar.js','back-navigation.js','attachment-ui.js','drive-picker.js','receipt-parser.js','receipt-scanner.js','receipt-image.js','amount-keypad.js','import-parser.js','import-files.js','import-ui.js','export-model.js','export-ui.js','export-pdf.js'])await copyFile(path.join(root,'cloudflare',name),path.join(dist,name));
// Self-host the pinned OCR engine and language data. Downloaded on first use only.
const ocr=path.join(dist,'ocr'),modules=path.join(root,'node_modules');
await mkdir(path.join(ocr,'core'),{recursive:true});await mkdir(path.join(ocr,'lang'),{recursive:true});
for(const f of ['tesseract.min.js','worker.min.js','tesseract.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'])await copyFile(path.join(modules,'tesseract.js','dist',f),path.join(ocr,f));
for(const f of ['tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js','tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm','tesseract-core-simd-lstm.wasm','tesseract-core.wasm','tesseract-core-simd.wasm','LICENSE'])await copyFile(path.join(modules,'tesseract.js-core',f),path.join(ocr,'core',f));
for(const lang of ['ind','eng'])await copyFile(path.join(modules,'@tesseract.js-data',lang,'4.0.0_best_int',lang+'.traineddata.gz'),path.join(ocr,'lang',lang+'.traineddata.gz'));
const libs=path.join(dist,'import-libs');
await mkdir(libs,{recursive:true});
for(const f of ['pdf.min.mjs','pdf.worker.min.mjs'])await copyFile(path.join(modules,'pdfjs-dist','build',f),path.join(libs,f));
await copyFile(path.join(modules,'pdfjs-dist','LICENSE'),path.join(libs,'PDFJS-LICENSE'));
for(const f of ['cmaps','standard_fonts'])await cp(path.join(modules,'pdfjs-dist',f),path.join(libs,f),{recursive:true});
await copyFile(path.join(modules,'exceljs','dist','exceljs.min.js'),path.join(libs,'exceljs.min.js'));
await copyFile(path.join(modules,'exceljs','LICENSE'),path.join(libs,'EXCELJS-LICENSE'));
const exportLibs=path.join(dist,'export-libs');
await mkdir(exportLibs,{recursive:true});
await copyFile(path.join(modules,'pdf-lib','dist','pdf-lib.min.js'),path.join(exportLibs,'pdf-lib.min.js'));
await copyFile(path.join(modules,'pdf-lib','LICENSE.md'),path.join(exportLibs,'PDF-LIB-LICENSE.md'));
await copyFile(path.join(modules,'@pdf-lib','fontkit','dist','fontkit.umd.min.js'),path.join(exportLibs,'fontkit.umd.min.js'));
for(const f of ['noto-sans-latin-400-normal.woff','noto-sans-latin-700-normal.woff'])await copyFile(path.join(modules,'@fontsource','noto-sans','files',f),path.join(exportLibs,f));
await copyFile(path.join(modules,'@fontsource','noto-sans','LICENSE'),path.join(exportLibs,'NOTO-SANS-LICENSE'));
await cp(path.join(root,'icons'),path.join(dist,'icons'),{recursive:true});
await writeFile(path.join(dist,'_headers'),`/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(), geolocation=()
/sw.js
  Cache-Control: no-cache
`);
console.log('Static frontend built in dist/');
