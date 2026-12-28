import {mkdir,rm,copyFile,cp,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'dist');
await rm(dist,{recursive:true,force:true});
await mkdir(dist,{recursive:true});
for(const name of ['styles.css','appearance.js','model.js','category-icons.js','manifest.webmanifest'])await copyFile(path.join(root,name),path.join(dist,name));
for(const name of ['app.js','index.html','sw.js','browser-sheets.js','dropdowns.js','calendar.js','back-navigation.js','attachment-ui.js','drive-picker.js','receipt-parser.js','receipt-scanner.js','receipt-image.js','amount-keypad.js'])await copyFile(path.join(root,'cloudflare',name),path.join(dist,name));
// Self-host the pinned OCR engine and language data. Downloaded on first use only.
const ocr=path.join(dist,'ocr'),modules=path.join(root,'node_modules');
await mkdir(path.join(ocr,'core'),{recursive:true});await mkdir(path.join(ocr,'lang'),{recursive:true});
for(const f of ['tesseract.min.js','worker.min.js','tesseract.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'])await copyFile(path.join(modules,'tesseract.js','dist',f),path.join(ocr,f));
for(const f of ['tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js','tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm','tesseract-core-simd-lstm.wasm','tesseract-core.wasm','tesseract-core-simd.wasm','LICENSE'])await copyFile(path.join(modules,'tesseract.js-core',f),path.join(ocr,'core',f));
for(const lang of ['ind','eng'])await copyFile(path.join(modules,'@tesseract.js-data',lang,'4.0.0_best_int',lang+'.traineddata.gz'),path.join(ocr,'lang',lang+'.traineddata.gz'));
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
