// Native values remain the single source of truth; the anchored popover is presentation only.
const TITLES={exportUser:'Data pengguna',exportPeriod:'Periode',exportMonth:'Bulan',exportYear:'Tahun',exportCategory:'Kategori',exportSubcategory:'Subkategori',importCreator:'Pengguna',importEditCategory:'Kategori',importEditSubcategory:'Subkategori',period:'Periode',monthChoice:'Bulan',yearChoice:'Tahun',historyMonthChoice:'Bulan',historyYearChoice:'Tahun',dashUser:'Data pengguna',historyUser:'Data pengguna',insightUser:'Data pengguna',historyCat:'Kategori',category:'Kategori',subcategory:'Subkategori',historySubcategory:'Subkategori'};
const GRID=new Set(['exportMonth','exportYear','monthChoice','yearChoice','historyMonthChoice','historyYearChoice']);
const SEARCH=new Set(['exportUser','exportCategory','exportSubcategory','category','historyCat','subcategory','historySubcategory','account','dashUser','historyUser','insightUser']);
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const normalized=s=>String(s).toLocaleLowerCase('id').trim();
export function visibleOptions(options,query=''){
 const q=normalized(query);return options.filter(o=>!o.disabled&&(!q||normalized(o.label+' '+o.value).includes(q)));
}
// Position against the visible viewport, including when the mobile keyboard changes its height.
export function dropdownGeometry(anchor,viewport,desiredHeight,minWidth=260,minHeight=126){
 const margin=8,gap=6,edgeL=viewport.left+margin,edgeT=viewport.top+margin;
 const edgeR=viewport.left+viewport.width-margin,edgeB=viewport.top+viewport.height-margin;
 const maxWidth=Math.max(1,edgeR-edgeL),maxHeight=Math.max(1,Math.min(430,edgeB-edgeT));
 const width=Math.min(maxWidth,Math.max(minWidth,Math.min(440,anchor.width)));
 const left=Math.max(edgeL,Math.min(anchor.left,edgeR-width));
 const below=Math.max(0,edgeB-Math.max(edgeT,anchor.bottom+gap));
 const above=Math.max(0,Math.min(edgeB,anchor.top-gap)-edgeT);
 const wanted=Math.min(maxHeight,Math.max(1,desiredHeight));
 const side=below>=wanted?'below':above>=wanted?'above':below>=above?'below':'above';
 const room=side==='below'?below:above;
 // Extremely tight space (e.g. the keyboard covers the field): keep the menu usable within the viewport.
 const floating=room<Math.min(minHeight,wanted,maxHeight);
 const height=Math.min(wanted,floating?maxHeight:room);
 const preferredTop=side==='below'?anchor.bottom+gap:anchor.top-gap-height;
 const top=Math.max(edgeT,Math.min(preferredTop,edgeB-height));
 return {left,top,width,maxHeight:Math.max(1,height),side};
}
export function createDropdowns(){
 const entries=new Map();
 if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return {sync(){},close(){},enhance(){}};
 const dialog=node('dialog','choice-sheet');dialog.id='choiceSheet';dialog.setAttribute('aria-labelledby','choiceSheetTitle');
 const handle=node('div','choice-handle');handle.setAttribute('aria-hidden','true');
 const header=node('div','choice-header'),title=node('h2','','Pilih');title.id='choiceSheetTitle';
 const closeBtn=node('button','choice-close','×');closeBtn.type='button';closeBtn.setAttribute('aria-label','Tutup pilihan');
 header.append(title,closeBtn);
 const search=node('input','choice-search');search.type='search';search.placeholder='Cari pilihan…';search.setAttribute('aria-label','Cari pilihan');search.autocomplete='off';
 const list=node('div','choice-list');list.setAttribute('role','group');list.setAttribute('aria-labelledby',title.id);
 dialog.append(handle,header,search,list);document.body.append(dialog);
 let active=null,lastSignature='',positionFrame=0;
 const viewport=()=>{const v=window.visualViewport;return {left:v?.offsetLeft||0,top:v?.offsetTop||0,width:v?.width||window.innerWidth,height:v?.height||window.innerHeight}};
 function position(provisional=false){
  if(!active||(!dialog.open&&!provisional))return;
  const anchor=(active.account?active.trigger.parentElement:active.trigger).getBoundingClientRect(),v=viewport();
  const minWidth=GRID.has(active.source.id)?300:260,minHeight=search.hidden?126:180;
  const probe=dropdownGeometry(anchor,v,430,minWidth,minHeight);
  dialog.style.width=probe.width+'px';dialog.style.maxHeight=Math.min(430,Math.max(1,v.height-16))+'px';
  const fit=provisional?probe:dropdownGeometry(anchor,v,dialog.offsetHeight,minWidth,minHeight);
  dialog.style.left=fit.left+'px';dialog.style.top=fit.top+'px';dialog.style.maxHeight=fit.maxHeight+'px';dialog.dataset.side=fit.side;
 }
 function schedulePosition(){if(active&&!positionFrame)positionFrame=requestAnimationFrame(()=>{positionFrame=0;position()})}
 function optionData(e){
  if(e.account)return Array.from(e.options.options,o=>({value:o.value,label:o.label||o.value,disabled:o.disabled})).filter(o=>o.value);
  return Array.from(e.source.options,o=>({value:o.value,label:o.text,disabled:o.disabled||!!o.closest('optgroup[disabled]')}));
 }
 function signature(e){return JSON.stringify([e.source.value,optionData(e)])}
 function update(e){
  const options=optionData(e);e.trigger.disabled=e.source.disabled||(e.account&&!options.length);
  if(!e.account){
   const current=Array.from(e.source.options).find(o=>o.selected);
   const text=current?.text||'Pilih '+e.title.toLowerCase();
   e.value.textContent=text;
   e.trigger.classList.toggle('choice-placeholder',!current||(!current.value&&current.disabled));
   e.trigger.setAttribute('aria-label',e.title+': '+text);
  }
 }
 function usable(e){return e.trigger.isConnected&&!e.trigger.disabled&&!e.trigger.closest('[hidden],dialog:not([open])')}
 function close(restore=true){
  const e=active;active=null;lastSignature='';
  if(positionFrame){cancelAnimationFrame(positionFrame);positionFrame=0}
  if(e)e.trigger.setAttribute('aria-expanded','false');
  if(dialog.open)dialog.close();
  if(restore&&e&&usable(e))e.trigger.focus({preventScroll:true});
 }
 function selectOption(e,option){
  if(active!==e||!usable(e)||!optionData(e).some(o=>o.value===option.value&&!o.disabled)){close();return}
  // For the optional account field, selecting a suggestion is equivalent to typing it.
  e.source.value=option.value;
  close();
  e.source.dispatchEvent(new Event('input',{bubbles:true}));
  e.source.dispatchEvent(new Event('change',{bubbles:true}));
  sync();
 }
 function render(){
  if(!active)return;
  const e=active,options=optionData(e);lastSignature=signature(e);
  const shown=visibleOptions(options,search.value);
  list.classList.toggle('choice-grid',GRID.has(e.source.id));
  list.replaceChildren(...shown.map(o=>{
   const b=node('button','choice-option');b.type='button';b.dataset.value=o.value;
   const checked=o.value===e.source.value;
   b.setAttribute('aria-pressed',String(checked));
   const check=node('span','choice-check',checked?'✓':'');check.setAttribute('aria-hidden','true');
   b.append(node('span','choice-option-label',o.label),check);
   b.onclick=()=>selectOption(e,o);return b;
  }));
  if(!shown.length)list.append(node('p','choice-empty',search.value?'Tidak ada pilihan yang cocok.':'Belum ada pilihan tersedia.'));
  position();
 }
 function open(e){
  update(e);if(!usable(e))return;
  if(active)close(false);
  active=e;e.trigger.setAttribute('aria-expanded','true');title.textContent='Pilih '+e.title.toLowerCase();
  search.hidden=!(SEARCH.has(e.source.id)||!GRID.has(e.source.id)&&optionData(e).length>=9);search.value='';
  render();
  try{position(true);dialog.showModal();position()}catch{close();return}
  // Focus the selected option instead of activating the mobile keyboard.
  const first=list.querySelector('[aria-pressed="true"]')||list.querySelector('button');
  (first||closeBtn).focus({preventScroll:true});first?.scrollIntoView({block:'nearest'});
 }
 function sync(){
  for(const [id,e] of entries){if(e.source.isConnected===false)entries.delete(id);else update(e);}
  if(active){
   if(!usable(active))close(false);
   else if(signature(active)!==lastSignature)render();
   else schedulePosition();
  }
 }
 function triggerFor(e){
  const trigger=node('button',e.account?'choice-account-trigger':'choice-trigger');
  trigger.type='button';trigger.id=e.source.id+'ChoiceTrigger';trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls',dialog.id);trigger.setAttribute('aria-expanded','false');
  const arrow=node('span','choice-chevron');arrow.setAttribute('aria-hidden','true');
  if(e.account){trigger.setAttribute('aria-label','Pilih rekening dari riwayat');trigger.title='Pilih rekening';trigger.append(arrow)}
  else{e.value=node('span','choice-value');trigger.append(e.value,arrow)}
  e.trigger=trigger;trigger.onclick=()=>open(e);entries.set(e.source.id,e);return trigger;
 }
 function enhance(source,title){
  if(!source.id||entries.get(source.id)?.source===source)return;
  const e={source,title:title||TITLES[source.id]||'Pilihan',account:false};
  const trigger=triggerFor(e),labels=Array.from(source.labels||[]);
  // Hide only after replacement is attached, so the native form and fallback remain intact.
  source.after(trigger);
  for(const label of labels)label.htmlFor=trigger.id;
  source.hidden=true;source.tabIndex=-1;source.setAttribute('aria-hidden','true');
  source.addEventListener('invalid',event=>{event.preventDefault();open(e)});
  source.addEventListener('change',sync);
  update(e);
 }
 for(const source of document.querySelectorAll('select'))enhance(source);
 const account=document.getElementById('account'),options=document.getElementById('accountOptions');
 if(account&&options){
  const e={source:account,title:'Rekening',account:true,options},wrapper=node('div','choice-account-wrap');
  const trigger=triggerFor(e);account.before(wrapper);wrapper.append(account,trigger);account.removeAttribute('list');
  account.addEventListener('input',sync);
 }
 closeBtn.onclick=()=>close();
 window.addEventListener('resize',schedulePosition);
 window.addEventListener('scroll',event=>{if(active&&(!event.target?.nodeType||!dialog.contains(event.target)))schedulePosition()},true);
 window.visualViewport?.addEventListener('resize',schedulePosition);
 window.visualViewport?.addEventListener('scroll',schedulePosition);
 search.addEventListener('input',render);
 dialog.addEventListener('cancel',event=>{event.preventDefault();close()});
 dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();
 });
 // Capture updates to dynamic categories, years, users and disabled state.
 const observer=new MutationObserver(sync);
 for(const e of entries.values()){
  observer.observe(e.source,{attributes:true,attributeFilter:['disabled'],childList:!e.account,subtree:!e.account,characterData:!e.account});
  if(e.account)observer.observe(e.options,{childList:true,subtree:true,attributes:true,characterData:true});
 }
 sync();
 return {sync,close,enhance};
}
