/* Apply the chosen skin and separate light/dark preference before the first paint. */
(()=>{
 const root=document.documentElement;
 const MODE_KEY='catat.theme', SKIN_KEY='catat.skin';
 const SKINS=Object.freeze({teal:{light:'#f2f8f7',dark:'#0b191b'},classic:{light:'#f5f7fc',dark:'#101421'},blue:{light:'#f3f6ff',dark:'#0a1225'}});
 const read=key=>{try{return localStorage.getItem(key)}catch{return null}};
 const write=(key,value)=>{try{localStorage.setItem(key,value)}catch{}};
 const normalizeSkin=value=>Object.hasOwn(SKINS,value)?value:'teal';
 let skin=normalizeSkin(read(SKIN_KEY)),mode=read(MODE_KEY)==='dark'?'dark':'light';
 function apply(){
  root.dataset.skin=skin;root.dataset.theme=mode;
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta)meta.content=SKINS[skin][mode];
  const dark=document.getElementById('darkMode');
  if(dark){if(dark.getAttribute('role')==='switch')dark.setAttribute('aria-checked',String(mode==='dark'));else dark.setAttribute('aria-pressed',String(mode==='dark'));dark.title=mode==='dark'?'Aktifkan mode terang':'Aktifkan mode gelap';}
  const summary=document.getElementById('settingsThemeValue');
  if(summary)summary.textContent={teal:'Hijau Toska',classic:'Ungu',blue:'Biru'}[skin];
  document.querySelectorAll('input[name="skin"]').forEach(input=>{input.checked=input.value===skin});
 }
 function bind(){
  apply();
  const dark=document.getElementById('darkMode');
  if(dark)dark.addEventListener('click',()=>{mode=mode==='dark'?'light':'dark';write(MODE_KEY,mode);apply()});
  document.querySelectorAll('input[name="skin"]').forEach(input=>input.addEventListener('change',()=>{if(!input.checked)return;skin=normalizeSkin(input.value);write(SKIN_KEY,skin);apply()}));
 }
 apply();
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();
 window.addEventListener('storage',event=>{
  if(event.key===SKIN_KEY||event.key===null){skin=normalizeSkin(read(SKIN_KEY));apply()}
  if(event.key===MODE_KEY||event.key===null){mode=read(MODE_KEY)==='dark'?'dark':'light';apply()}
 });
})();
