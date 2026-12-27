import {mkdir,rm,copyFile,cp,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'dist');
await rm(dist,{recursive:true,force:true});
await mkdir(dist,{recursive:true});
for(const name of ['styles.css','appearance.js','model.js','category-icons.js','manifest.webmanifest'])await copyFile(path.join(root,name),path.join(dist,name));
for(const name of ['app.js','index.html','sw.js','browser-sheets.js','dropdowns.js','calendar.js','back-navigation.js','attachment-ui.js','drive-picker.js'])await copyFile(path.join(root,'cloudflare',name),path.join(dist,name));
await cp(path.join(root,'icons'),path.join(dist,'icons'),{recursive:true});
await writeFile(path.join(dist,'_headers'),`/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/sw.js
  Cache-Control: no-cache
`);
console.log('Static frontend built in dist/');
