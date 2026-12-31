const CACHE='catat-private-v53';
const ROOT=new URL('./',self.registration.scope);
const ASSETS=['./','./styles.css','./styles.css?v=53','./appearance.js','./appearance.js?v=51','./app.js','./app.js?v=53','./model.js','./category-icons.js','./browser-sheets.js','./dropdowns.js','./calendar.js','./back-navigation.js','./attachment-ui.js','./attachment-ui.js?v=51','./receipt-scanner.js','./receipt-parser.js','./receipt-image.js','./amount-keypad.js','./import-ui.js','./import-files.js','./import-parser.js','./export-model.js','./export-ui.js','./export-pdf.js','./manifest.webmanifest','./icons/catkeu-launcher-192.png','./icons/catkeu-launcher-512.png'].map(p=>new URL(p,ROOT).href);
const OFFLINE_HTML='<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CatKeu — Koneksi terputus</title><style>body{font:16px system-ui;max-width:420px;margin:15vh auto;padding:24px;color:#173b3d;background:#f2f8f7}a{display:block;text-align:center;background:#00766d;color:white;padding:16px;border-radius:12px;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#0b191b;color:#edf9f6}}</style><h1>Koneksi terputus</h1><p>CatKeu belum bisa terhubung. Periksa internet, lalu coba buka kembali. Data di Google Sheets tidak berubah.</p><a href="./">Coba lagi</a></html>';
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('catat-private-')&&k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
async function fallback(key,navigation){
  try{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(key);
    if(cached&&cached.ok&&!cached.redirected)return cached;
  }catch{}
  return new Response(navigation?OFFLINE_HTML:'Koneksi terputus',{
    status:503,
    headers:{'Content-Type':navigation?'text/html; charset=utf-8':'text/plain; charset=utf-8','Cache-Control':'no-store'}
  });
}
async function networkFirst(request,key,navigation){
  let response;
  try{
    response=await fetch(request,{cache:'no-store'});
  }catch{
    return fallback(key,navigation);
  }
  if(response.status>=500)return fallback(key,navigation);
  if(response.ok&&!response.redirected&&(!navigation||response.headers.get('content-type')?.includes('text/html'))){
    try{
      const cache=await caches.open(CACHE);
      await cache.put(key,response.clone());
    }catch{}
  }
  return response;
}
self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==ROOT.origin||url.pathname.startsWith('/auth/')||url.pathname.startsWith('/api/'))return;
  const navigation=request.mode==='navigate';
  if(navigation){
    if(url.pathname!==ROOT.pathname&&url.pathname!==new URL('index.html',ROOT).pathname)return;
    // Tracking query parameters do not identify a different static app shell.
    event.respondWith(networkFirst(request,ROOT.href,true));
  }else if(ASSETS.includes(url.href)){
    event.respondWith(networkFirst(request,url.href,false));
  }
});
