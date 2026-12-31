import {createExportUI} from './export-ui.js';
import {createImportUI} from './import-ui.js';
import {createReceiptScanner} from './receipt-scanner.js';
import {createAmountKeypad} from './amount-keypad.js';
import {createBackNavigation} from './back-navigation.js';
import {createCalendars} from './calendar.js';
import {createAttachmentUI} from './attachment-ui.js?v=51';
import {createDropdowns} from './dropdowns.js';
import {ICON_OPTIONS,defaultCategoryIcon,defaultSubcategoryIcon,isCategoryIcon} from './category-icons.js';
import {today,monthLabel,humanDate,rangeFor,inRange,sum,groupBy,trend,comparableRange,countDays,rupiah,parseRows,rowValues,validDate,sameRow} from './model.js';
import {BrowserSheets,requestApi,applyCommittedChange} from './browser-sheets.js';
const $=s=>document.getElementById(s);
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
const set=(id,v)=>$(id).textContent=v;
const colors=Array.from({length:8},(_,i)=>'var(--chart-'+(i+1)+')');

let api=null, authPending=false, historyMonthKey='', historySelection='', items=[], skipped=0, edit=null, page='dashboard', shown=40, timer, installPrompt, working=false, needsSync=false;
let referenceCats=[],historyCategory='',userScope='',historyUserScope='',draftId=null,saveJob=null;
// Exclusion is a local report preference, never a transaction or API mutation.
let excludedCategories=new Set(),exclusionStorageKey='';
const scopeItems=(scope=userScope,reportOnly=false)=>items.filter(t=>(scope===''||t.createdBy===(scope==='self'?api?.me?.name:scope.slice(5)))&&(!reportOnly||!excludedCategories.has(t.category)));
const canEdit=t=>!api?.multiuser||api.me.role==='admin'||t.createdBy===api.me.name;
let activeCategory=null, activeTrend=null, categoryRange=null, categoryShown=40, activeDetail=null, homeScroll=0,trendOverviewRange=null,trendOverviewScope='',trendOverviewScroll=0,drillReturnPage='dashboard',drillScope='';
function toast(msg,error=false,pending=false){clearTimeout(timer);const box=$('toast');box.textContent=msg;box.className=error?'error':pending?'pending':'';box.hidden=false;if($('editor').open){$('formFeedback').textContent=msg;$('formFeedback').hidden=false;$('formFeedback').style.color=error?'var(--feedback-error)':'var(--feedback-success)'}if(!pending)timer=setTimeout(()=>box.hidden=true,6500)}
function busy(value,label='Memuat…',overlay=true){working=value;$('busy').hidden=!value||!overlay;set('busyText',label);if($('editor').open&&value){$('formFeedback').textContent=label;$('formFeedback').hidden=false;$('formFeedback').style.color='var(--accent)'}['sync','syncHistory','syncInsights','save','delete','add','disconnect','closeEditor','scanEntry','amountKeypadTrigger','connectGoogle','retryConnection','addCategory','newCategory','toggleCategoryIcons','cancelCategoryEdit'].forEach(id=>$(id).disabled=value);$('transactionForm').querySelectorAll('input,select,textarea').forEach(n=>n.disabled=value);set('save',value&&$('editor').open&&!overlay?'Menyimpan…':'Simpan transaksi');attachments.setBusy(value);dropdowns.sync();calendars.sync();if(page==='settingsExport')exportUI.refresh()}
function connected(v){$('connection').hidden=v;$('workspace').hidden=!v;$('nav').hidden=!v;$('add').hidden=!v;$('sync').hidden=!v;$('homeHeader').hidden=!v||page!=='dashboard'}
connected(false);
function fail(err){if(err.status===401){clearWorkspace();toast('Sesi Google telah berakhir. Masuk kembali.',true)}else toast(err.message||'Terjadi kesalahan.',true)}
function clearWorkspace(){excludedCategories=new Set();exclusionStorageKey='';$('excludedCategoryOptions').replaceChildren();if($('deleteConfirmation').open)$('deleteConfirmation').close();exportUI.reset();importUI.reset();amountKeypad.cancel();receiptScanner.reset();attachments.reset();dropdowns.close(false);calendars.close(false);saveJob=null;renderSaveNotice();clearTimeout(stageRefreshTimer);refreshGeneration++;clearCategoryDrilldown();api=null;referenceCats=[];items=[];skipped=0;edit=null;connected(false);if($('editor').open)$('editor').close();$('amount').value='';$('detail').value='';$('category').value='';$('account').value='';['historyList','categoriesChart','trend','comparisonBars','categoryList','accountOptions'].forEach(id=>$(id).replaceChildren());updateHomeTotals(0,0);categoryAmountNodes=[];set('topCat','—');set('topAmount','Rp 0');set('dailyAvg','Rp 0');set('compare','—');set('compareDetail','');set('count','0');set('days','');set('periodLabel','');set('historyCount','');historyMonthKey='';historySelection='';historyCategory='';historySubcategory='';userScope=historyUserScope='';$('memberList').replaceChildren();setHistoryFilter(false);setDashboardFilter(false);shown=40;set('connectionInfo','');set('referenceCount','Daftar kategori transaksi');set('categoryCount','0 kategori');set('insightPeriod','');$('search').value='';setHistorySearch(false);resetCategoryForm();expandedSubcategory=editingSubcategory=null;go('dashboard')}

async function restoreSession(){
 if(working||authPending)return;
 $('retryConnection').hidden=true;api=new BrowserSheets();busy(true,'Memeriksa sesi…');
 try{await load();connected(true);go('dashboard');void attachments.refreshStatus()}
 catch(err){clearWorkspace();if(err.status!==401){$('retryConnection').hidden=false;toast(err.message||'Koneksi belum tersedia.',true)}}
 finally{busy(false)}
}
$('setup').onsubmit=e=>{e.preventDefault();if(working||authPending)return;authPending=true;window.location.assign('./auth/login')};
$('retryConnection').onclick=restoreSession;
function ensureWriteSession(){if(saveJob){toast('Periksa penyimpanan yang belum terkonfirmasi terlebih dahulu.',true);return false}if(needsSync){toast('Tekan Sinkronisasi untuk memastikan data terbaru sebelum mengubah transaksi.',true);return false}return !!api}
async function load(data=null){refreshGeneration++;const raw=data?.rows?api.apply(data):await api.read();const p=parseRows(raw,11,api.multiuser?7:6);items=p.items.map(t=>{const identity=api.staging?.active?api.identities[t.row-11]:null;return identity?{...t,...identity,row:Number.isSafeInteger(identity.seq)?identity.seq+10:t.row}:t});referenceCats=api.categories;skipped=p.skipped;needsSync=false;restoreCategoryExclusions();refresh();set('connectionInfo',api.meta.title+' • '+api.meta.tableName+' • '+items.length+' transaksi terbaca.');set('status',skipped?skipped+' baris dilewati':'Terhubung');$('status').classList.toggle('warn',!!skipped);renderStaging()}
async function sync(){if(working||authPending)return;if(!api)return;if(saveJob){await reviewBackgroundSave();return;}busy(true,'Sinkronisasi…');try{await load();toast(skipped?'Data diperbarui; '+skipped+' baris tidak valid dilewati.':'Data diperbarui.')}catch(err){fail(err)}finally{busy(false)}}
document.querySelectorAll('[data-refresh]').forEach(b=>b.onclick=sync);
$('disconnect').onclick=async()=>{if(importUI.pending()){toast('Konfirmasi import terlebih dahulu.',true);return}if(receiptScanner.pending()){toast('Selesaikan penyimpanan nota terlebih dahulu.',true);return}if(attachments.pending()){toast('Selesaikan upload foto terlebih dahulu sebelum keluar.',true);return}if(saveJob){toast('Periksa penyimpanan yang belum terkonfirmasi sebelum keluar.',true);return}if(working||!confirm('Keluar dari aplikasi? Catatan yang sudah tersimpan tetap aman.'))return;busy(true,'Mengakhiri sesi…');try{await requestApi('./auth/logout',{method:'POST'});clearWorkspace();toast('Berhasil keluar.')}catch(err){fail(err)}finally{busy(false)}};
const syncTime=value=>value?new Intl.DateTimeFormat('id-ID',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Jakarta'}).format(new Date(value))+' WIB':'Belum ada';
function renderStaging(){
 const stage=api?.staging||{},admin=api?.me?.role==='admin';
 $('stagingPanel').hidden=!api?.multiuser;
 $('stagingActivation').hidden=!!stage.active||!admin;
 $('stagingInfo').hidden=!stage.active;
 $('stagingInactive').hidden=!!stage.active||admin;
 $('syncStaging').hidden=!admin;
 if(!stage.active)return;
 set('stagePending',String(stage.pending||0));set('stageConflicts',String(stage.conflicts||0));
 set('stageLast',syncTime(stage.lastSync));set('stageNext',syncTime(stage.nextSync));
 const issue=stage.error||((stage.conflicts||0)?'Ada transaksi konflik. Data di aplikasi tetap aman. Admin perlu memeriksa spreadsheet.':'');
 set('stageError',issue);$('stageError').hidden=!issue;
 const conflicts=$('stageConflictList');conflicts.replaceChildren();
 if(admin)for(const c of stage.conflictItems||[]){
  const box=el('div','stage-conflict'),v=c.data||[];
  box.append(el('strong','',(c.deleted?'Hapus: ':'')+(v[2]||v[1]||'Transaksi')),el('small','muted',[v[1],v[6],typeof v[3]==='number'?rupiah(v[3]):v[3]].filter(Boolean).join(' · ')),el('small','muted',c.error));
  const actions=el('div','stage-actions');
  for(const [choice,label] of [['sheet','Gunakan spreadsheet'],['app','Gunakan aplikasi']]){
   const b=el('button','secondary',label);b.type='button';b.onclick=()=>resolveConflict(c,choice,label);actions.append(b);
  }
  box.append(actions);conflicts.append(box);
 }
 set('status',stage.error||stage.conflicts?'Perlu perhatian':stage.pending?stage.pending+' belum sinkron':'Terhubung');
 $('status').classList.toggle('warn',!!(stage.error||stage.conflicts||stage.pending||skipped));
}
async function resolveConflict(c,choice,label){
 if(working||!confirm(label+' untuk transaksi ini? '+(choice==='app'?'Perubahan aplikasi akan dikirim pada sinkronisasi berikutnya.':'Perubahan lokal yang konflik akan diganti dengan data spreadsheet.')))return;
 busy(true,'Menyelesaikan konflik…');
 try{await requestApi('./api/staging/resolve',{method:'POST',body:{id:c.id,rev:c.rev,choice}});await load();toast('Pilihan disimpan.')}catch(e){fail(e)}finally{busy(false)}
}
$('activateStaging').onclick=async()=>{
 if(working||!confirm('Aktifkan penyimpanan cepat D1? CatKeu akan menambahkan kolom H (Transaction ID) ke tabel Pengeluaran dan menyalin data lama ke D1. Pastikan spreadsheet telah dicadangkan dan tidak sedang diedit.'))return;
 busy(true,'Menyiapkan database transaksi…');
 try{await requestApi('./api/staging/activate',{method:'POST'});await load();toast('Penyimpanan cepat aktif.')}catch(e){fail(e)}finally{busy(false)}
};
$('syncStaging').onclick=async()=>{
 if(saveJob){if(!working)await reviewBackgroundSave();return}
 if(working||!api?.staging?.active)return;
 busy(true,'Sinkronisasi ke Google Sheets…');
 try{const r=await requestApi('./api/staging/sync',{method:'POST'});await load();toast(r.ok?'Sinkronisasi selesai.':'Sinkronisasi belum tuntas. Lihat status di Pengaturan.',!r.ok)}catch(e){fail(e)}finally{busy(false)}
};
function go(p){
 if(page==='settingsImport'&&p!=='settingsImport'&&importUI.pending()){toast('Konfirmasi import terlebih dahulu.',true);return;}
 dropdowns.close(false);calendars.close(false);
 if(p==='categories'&&api?.me?.role!=='admin')return;
 if(page==='categories'&&p!=='categories'){resetCategoryForm();}
 if(p!=='history'){setHistoryFilter(false);if(page==='history')setHistorySearch(false);}
 if(p!=='dashboard')setDashboardFilter(false);
 if(p!=='categoryDetail'&&$('transactionDetail').open)$('transactionDetail').close();
 page=p;$('homeHeader').hidden=p!=='dashboard'||$('workspace').hidden;document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!==p);
 document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.go===(['categories','settingsTheme','settingsUsers','settingsSync','settingsImport','settingsExport'].includes(p)?'settings':['categoryDetail','trendOverview'].includes(p)?'dashboard':p)));
 if(p==='history')renderHistory();
 if(p==='settingsImport')importUI.open();
 if(p==='settingsExport')exportUI.open();
 if(p==='settingsSync')void attachments.refreshStatus();
 if(p==='settingsUsers'&&api?.multiuser&&api.me.role==='admin')loadMembers();
 if(p==='categoryDetail')renderCategoryDetail();
 if(p==='trendOverview')renderTrendOverview();
 window.scrollTo({top:0,behavior:'instant'});
}
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
// Custom icons are stored as presentation metadata; spreadsheet category names remain unchanged.
function categoryIcon(name){
 const key=String(name).trim().toLowerCase(),entry=api?.categoryIcons?.find(r=>typeof r?.name==='string'&&r.name.trim().toLowerCase()===key&&isCategoryIcon(r.icon));
 return entry?.icon||defaultCategoryIcon(name);
}
let selectedCategoryIcon=null, editingCategory=null, expandedSubcategory=null, editingSubcategory=null;
function renderIconPicker(){
 const current=selectedCategoryIcon||defaultCategoryIcon($('newCategory').value);
 set('categoryIconPreview',current);
 set('categoryIconLabel',ICON_OPTIONS.find(x=>x.icon===current)?.label||'Umum');
 $('categoryIconGrid').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.icon===current)));
}
function openIconPicker(open){
 $('categoryIconGrid').hidden=!open;
 $('toggleCategoryIcons').setAttribute('aria-expanded',String(open));
}
for(const {icon,label} of ICON_OPTIONS){
 const button=el('button','category-icon-option',icon);
 button.type='button';button.dataset.icon=icon;button.title=label;button.setAttribute('aria-label',label);
 button.setAttribute('aria-pressed','false');
 button.onclick=()=>{if(working)return;selectedCategoryIcon=icon;renderIconPicker();openIconPicker(false);$('toggleCategoryIcons').focus()};
 $('categoryIconGrid').append(button);
}
$('toggleCategoryIcons').onclick=()=>{if(!working)openIconPicker($('categoryIconGrid').hidden)};
$('newCategory').addEventListener('input',renderIconPicker);
function resetIconPicker(){selectedCategoryIcon=null;renderIconPicker();openIconPicker(false)}
function resetCategoryForm(){
 editingCategory=null;$('newCategory').value='';resetIconPicker();
 set('categoryFormTitle','Tambah kategori');set('addCategory','Tambah kategori');
 $('cancelCategoryEdit').hidden=true;$('categoryEditHint').hidden=true;
}
function startCategoryEdit(name){
 if(working||api?.me?.role!=='admin'||!referenceCats.includes(name))return;
 editingCategory=name;$('newCategory').value=name;selectedCategoryIcon=categoryIcon(name);
 set('categoryFormTitle','Edit kategori');set('addCategory','Simpan perubahan');
 $('cancelCategoryEdit').hidden=false;$('categoryEditHint').hidden=false;
 renderIconPicker();openIconPicker(false);
 $('categoryFormPanel').scrollIntoView({behavior:'smooth',block:'start'});
}
$('cancelCategoryEdit').onclick=()=>{if(!working)resetCategoryForm()};
resetCategoryForm();
function categoryLabel(name){return categoryIcon(name)+'  '+name}
function categoryBadge(name,cls='category-badge'){const icon=el('span',cls,categoryIcon(name));icon.setAttribute('aria-hidden','true');return icon}
const cats=()=>Array.from(new Set([...items.map(t=>t.category),...referenceCats])).filter(Boolean).sort((a,b)=>a.localeCompare(b,'id'));
const accounts=()=>Array.from(new Set(items.map(t=>t.account).filter(Boolean))).sort();
function datalist(id,opts){$(id).replaceChildren(...opts.map(v=>{const x=el('option');x.value=v;return x}))}
function subcategoryNames(category){
 return (api?.subcategories||[]).filter(r=>r.category===category).map(r=>r.name).sort((a,b)=>a.localeCompare(b,'id'));
}
function subcategoryIcon(category,name){
 const refs=(api?.subcategories||[]).filter(r=>(!category||r.category===category)&&r.name===name);
 const icons=[...new Set(refs.map(r=>r.icon).filter(isCategoryIcon))];
 return icons.length===1?icons[0]:defaultSubcategoryIcon(name);
}
function subcategoryLabel(category,name){return subcategoryIcon(category,name)+'  '+name}
function subcategoryBadge(category,name){const badge=el('span','category-badge subcategory-badge',subcategoryIcon(category,name));badge.setAttribute('aria-hidden','true');return badge}
function setSubcategoryOptions(selected=''){
 const category=$('category').value,names=api?.staging?.active?subcategoryNames(category):[],legacy=selected&&!names.includes(selected);
 const sel=$('subcategory');
 sel.replaceChildren(new Option('Tanpa subkategori',''),...names.map(name=>new Option(subcategoryLabel(category,name),name)));
 if(legacy)sel.append(new Option(subcategoryLabel(category,selected)+' (subkategori lama)',selected));
 sel.value=selected||'';
 $('subcategoryField').hidden=false;
 dropdowns.sync();
}
function setCategoryOptions(selected=''){

 const sel=$('category'),placeholder=new Option('Pilih kategori','',false,!selected);placeholder.disabled=true;
 sel.replaceChildren(placeholder,...referenceCats.map(name=>new Option(categoryLabel(name),name)));
 const legacy=selected&&!referenceCats.includes(selected);
 if(legacy){const old=new Option(categoryLabel(selected)+' (kategori lama)',selected);old.disabled=true;sel.append(old)}
 sel.value=selected||'';
 $('legacyCategory').hidden=!legacy;
 if(legacy)set('legacyCategory','Kategori lama dipertahankan untuk transaksi ini. Pilih kategori referensi jika ingin menggantinya.');
 dropdowns.sync();
}
function updateCats(){
 const all=cats();datalist('accountOptions',accounts());const sel=$('historyCat'),prev=sel.value;sel.replaceChildren(new Option('Semua kategori',''),...all.map(x=>new Option(categoryLabel(x),x)));sel.value=all.includes(prev)?prev:'';
 set('referenceCount',referenceCats.length+' kategori');set('categoryCount',referenceCats.length+' kategori');
 const list=$('categoryList');list.replaceChildren(...referenceCats.map(name=>{
  const row=el('div','reference-row'),label=el('strong','',name),editButton=el('button','reference-edit','Edit'),del=el('button','reference-delete','Hapus');
  editButton.type=del.type='button';editButton.setAttribute('aria-label','Edit kategori '+name);editButton.onclick=()=>startCategoryEdit(name);
  del.setAttribute('aria-label','Hapus kategori '+name);del.onclick=()=>{if(working||!api)return;if(confirm('Hapus kategori '+name+' dari referensi? Transaksi lama tidak akan berubah.'))changeCategory(name,'DELETE')};
  const identity=el('div','category-identity'),actions=el('div','reference-actions');identity.append(categoryBadge(name),label);actions.append(editButton,del);row.append(identity,actions);
  if(!api?.staging?.active)return row;
  const wrap=el('div','subcategory-parent'),toggle=el('button','subcategory-expand',subcategoryNames(name).length?subcategoryNames(name).length+' subkategori':'＋ Tambah subkategori');
  toggle.type='button';toggle.setAttribute('aria-expanded',String(expandedSubcategory===name));toggle.setAttribute('aria-label','Kelola subkategori '+name);toggle.onclick=()=>{expandedSubcategory=expandedSubcategory===name?null:name;editingSubcategory=null;updateCats()};
  wrap.append(row,toggle);
  if(expandedSubcategory===name)wrap.append(subcategoryManager(name));
  return wrap;
 }));if(!referenceCats.length)list.append(el('p','empty','Belum ada kategori. Tambahkan kategori terlebih dahulu.'));
}
function subcategoryManager(category){
 const box=el('div','subcategory-manager');
 for(const name of subcategoryNames(category)){
  const row=el('div','subcategory-row'),label=el('span','',name),editButton=el('button','reference-edit','Edit'),del=el('button','reference-delete','Hapus');
  editButton.type=del.type='button';editButton.setAttribute('aria-label','Edit subkategori '+name);del.setAttribute('aria-label','Hapus subkategori '+name);
  editButton.onclick=()=>{if(!working){editingSubcategory=name;updateCats()}};
  del.onclick=()=>{if(!working&&confirm('Hapus subkategori '+name+' dari referensi? Transaksi lama tetap menggunakan nama ini.'))changeSubcategory(category,name,'DELETE')};
  const identity=el('span','subcategory-identity');identity.append(subcategoryBadge(category,name),label);row.append(identity,editButton,del);box.append(row);
 }
 const form=el('form','subcategory-form'),label=el('label','',editingSubcategory?'Edit subkategori':'Tambah subkategori'),input=el('input'),save=el('button','secondary',editingSubcategory?'Simpan':'Tambah');
 input.maxLength=100;input.required=true;input.placeholder='Nama subkategori';input.value=editingSubcategory||'';save.type='submit';label.append(input);
 let selected=editingSubcategory?subcategoryIcon(category,editingSubcategory):null;
 const control=el('div','subcategory-icon-control'),toggle=el('button','category-icon-picker subcategory-icon-picker'),preview=el('span','category-badge subcategory-badge'),copy=el('span','category-icon-copy'),hint=el('small',''),arrow=el('span','category-icon-arrow','⌄'),grid=el('div','category-icon-grid subcategory-icon-grid');
 toggle.type='button';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','subcategoryIconGrid');preview.setAttribute('aria-hidden','true');arrow.setAttribute('aria-hidden','true');copy.append(el('strong','','Pilih ikon'),hint);toggle.append(preview,copy,arrow);
 grid.id='subcategoryIconGrid';grid.hidden=true;grid.setAttribute('role','group');grid.setAttribute('aria-label','Pilihan ikon subkategori');
 const current=()=>selected||defaultSubcategoryIcon(input.value);
 const buttons=ICON_OPTIONS.map(({icon,label})=>{
  const button=el('button','category-icon-option',icon);button.type='button';button.title=label;button.setAttribute('aria-label',label);
  button.onclick=()=>{if(working)return;selected=icon;paint();close();toggle.focus()};return {button,icon};
 });
 function paint(){const icon=current();preview.textContent=icon;hint.textContent=ICON_OPTIONS.find(x=>x.icon===icon)?.label||'Umum';buttons.forEach(b=>b.button.setAttribute('aria-pressed',String(b.icon===icon)))}
 function close(){grid.hidden=true;toggle.setAttribute('aria-expanded','false')}
 toggle.onclick=()=>{if(working)return;grid.hidden=!grid.hidden;toggle.setAttribute('aria-expanded',String(!grid.hidden))};
 input.addEventListener('input',paint);grid.append(...buttons.map(b=>b.button));control.append(toggle,grid);paint();
 const actions=el('div','subcategory-form-actions');actions.append(save);
 if(editingSubcategory){const cancel=el('button','text-btn','Batal');cancel.type='button';cancel.onclick=()=>{editingSubcategory=null;updateCats()};actions.append(cancel)}
 form.append(label,control,actions);
 form.onsubmit=e=>{e.preventDefault();const name=input.value.trim();if(!name||working)return;if(editingSubcategory){if(name!==editingSubcategory&&!confirm('Ganti nama subkategori dan seluruh transaksi terkait?'))return;changeSubcategory(category,editingSubcategory,'PATCH',name,current())}else changeSubcategory(category,name,'POST',undefined,current())};
 box.append(form);return box;
}
async function changeSubcategory(category,name,method,newName,icon){
 if(working||api?.me?.role!=='admin'||!ensureWriteSession())return;
 busy(true,'Menyimpan subkategori…');
 try{
  const result=await api.changeSubcategory(category,name,method,newName,icon);
  editingSubcategory=null;
  if(method==='PATCH'&&name!==newName){
   if(historySubcategory===name&&(!historyCategory||historyCategory===category))historySubcategory=newName;
   try{await load()}catch{needsSync=true;refresh();toast('Referensi tersimpan. Muat ulang transaksi sebelum mengedit.',true);return}
  }else refresh();
  toast(result.rename?.pending?'Subkategori diperbarui. Menunggu sinkronisasi Google Sheets.':method==='DELETE'?'Subkategori dihapus dari referensi.':method==='PATCH'?(name===newName?'Ikon subkategori diperbarui.':'Subkategori dan transaksi diperbarui.'):'Subkategori ditambahkan.');
 }catch(e){fail(e)}finally{busy(false)}
}
async function changeCategory(name,method,icon,newName){
 if(working||api?.me?.role!=='admin')return;
 const renaming=method==='PATCH'&&newName!==name;
 if(renaming&&!ensureWriteSession())return;
 busy(true,renaming?'Memperbarui kategori dan transaksi…':'Menyimpan referensi…');
 try{
  referenceCats=await api.changeCategory(name,method,icon,newName);
  if(method!=='DELETE'||editingCategory===name)resetCategoryForm();
  if(renaming){
   if(expandedSubcategory===name)expandedSubcategory=newName;
   if(historyCategory===name)historyCategory=newName;
   renameExcludedCategory(name,newName);
   const rename=api.categoryRename;
   try{await load();}
   catch(e){needsSync=true;refresh();toast('Kategori diperbarui. Tekan Sinkronisasi untuk memuat ulang transaksi.',true);return}
   toast(rename?.pending?'Kategori dan transaksi diperbarui. Google Sheets menunggu sinkronisasi.':'Kategori dan '+(rename?.count??0)+' transaksi diperbarui di Google Sheets.');
  }else{refresh();toast(method==='PATCH'?'Kategori diperbarui.':method==='POST'?'Kategori ditambahkan.':'Kategori dihapus dari referensi.');}
 }catch(err){fail(err)}finally{busy(false)}
}
$('categoryForm').onsubmit=e=>{
 e.preventDefault();const name=$('newCategory').value.trim();if(!name||working)return;
 const icon=selectedCategoryIcon||defaultCategoryIcon(name);
 if(editingCategory){
  if(name!==editingCategory&&!confirm('Ubah nama kategori '+editingCategory+' menjadi '+name+'? Semua transaksi terkait termasuk di Google Sheets akan mengikuti nama baru. Jangan edit spreadsheet selama proses ini.'))return;
  changeCategory(editingCategory,'PATCH',icon,name);
 }else changeCategory(name,'POST',icon);
};
function period(){const kind=$('period').value;if(kind==='pickMonth'||kind==='pickYear'){const yr=$('yearChoice').value;if(!/^\d{4}$/.test(yr)||Number(yr)<1900)return {start:'',end:'',valid:false};return rangeFor(kind==='pickMonth'?'month':'year',yr+'-'+$('monthChoice').value+'-01','','',items)}return rangeFor(kind,today(),$('start').value,$('end').value,scopeItems())}
function empty(id,msg){$(id).replaceChildren(el('div','empty',msg))}
function closeHistoryMenus(except=null,focus=false){document.querySelectorAll('.tx-options').forEach(w=>{if(w===except)return;const menu=w.querySelector('.tx-menu'),toggle=w.querySelector('.tx-more');if(!menu.hidden){menu.hidden=true;toggle.setAttribute('aria-expanded','false');if(focus)toggle.focus()}})}
document.addEventListener('click',e=>{if(!e.target.closest('.tx-options'))closeHistoryMenus()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeHistoryMenus(null,true)});
function txRow(t,showOptions=false){
 const b=el('button','tx');b.type='button';const icon=categoryBadge(t.category,'tx-icon category-badge');const desc=el('span','tx-description');if(showOptions){desc.append(el('strong','',t.detail||'Tanpa catatan'));if(t.subcategory||t.account||api?.multiuser)desc.append(el('small','',[t.subcategory?subcategoryLabel(t.category,t.subcategory):'',t.account,api?.multiuser?t.createdBy:''].filter(Boolean).join(' · ')));b.setAttribute('aria-label',[t.detail||'Tanpa catatan',t.category,rupiah(t.amount)].join(', '));}else desc.append(el('strong','',t.category),el('small','',[humanDate(t.date),t.detail,t.account].filter(Boolean).join(' · ')));b.append(icon,desc,el('span','tx-amount','−'+rupiah(t.amount)));b.onclick=()=>{closeHistoryMenus();showOptions||!canEdit(t)?openTransactionDetail(t):openEditor(t)};
 if(!showOptions||!canEdit(t))return b;
 const wrap=el('div','tx-wrap'),options=el('div','tx-options'),toggle=el('button','tx-more','⋮'),menu=el('div','tx-menu');
 toggle.type='button';toggle.setAttribute('aria-label','Pilihan transaksi '+t.category+' '+humanDate(t.date));toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','tx-menu-'+t.row);menu.id='tx-menu-'+t.row;menu.hidden=true;menu.setAttribute('role','group');menu.setAttribute('aria-label','Tindakan transaksi');
 toggle.onclick=()=>{if(working)return;const open=menu.hidden;closeHistoryMenus();menu.hidden=!open;toggle.setAttribute('aria-expanded',String(open))};
 const editBtn=el('button','tx-option','Edit'),deleteBtn=el('button','tx-option tx-option-danger','Hapus');
 editBtn.type=deleteBtn.type='button';editBtn.onclick=()=>{closeHistoryMenus();openEditor(t)};deleteBtn.onclick=()=>{closeHistoryMenus();deleteTransaction(t)};
 menu.append(editBtn,deleteBtn);options.append(toggle,menu);wrap.append(b,options);return wrap;
}
function transactions(id,list,filtered=list){
 if(!list.length){empty(id,id==='historyList'?'Belum ada transaksi yang sesuai pada bulan dan tahun ini.':'Belum ada transaksi pada periode ini.');return}
 if(id!=='historyList'){$(id).replaceChildren(...list.map(t=>txRow(t)));return}
 const byDate=new Map(),dailyTotals=new Map();
 // Sum the entire filtered day, even when some of its transactions are below Load more.
 for(const t of filtered)dailyTotals.set(t.date,(dailyTotals.get(t.date)||0)+t.amount);
 for(const t of list){if(!byDate.has(t.date))byDate.set(t.date,[]);byDate.get(t.date).push(t)}
 $(id).replaceChildren(...[...byDate].map(([date,rows])=>{
  const group=el('section','panel history-day'),heading=el('h2','history-day-head');
  const total=el('span','history-day-total','Total '+rupiah(dailyTotals.get(date)||0));
  heading.append(total,el('span','history-day-date',humanDate(date)));
  group.append(heading,...rows.map(t=>txRow(t,true)));return group;
 }));
}
function clearCategoryDrilldown(){
 drillSubcategory=null;
 if($('transactionDetail').open)$('transactionDetail').close();
 activeCategory=null;activeTrend=null;categoryRange=null;categoryShown=40;activeDetail=null;homeScroll=0;
 trendOverviewRange=null;trendOverviewScope='';trendOverviewScroll=0;drillReturnPage='dashboard';drillScope='';
 $('categoryTransactions').replaceChildren();$('detailFields').replaceChildren();$('trend').replaceChildren();
 ['drillTitle','drillPeriod','drillTotal','drillCount','detailAmount','trendPeriod','trendScope'].forEach(id=>set(id,''));
}
let drillSubcategory=null;
function openCategory(name){
 drillSubcategory=null;
 activeCategory=name;activeTrend=null;categoryRange={...period()};categoryShown=40;homeScroll=window.scrollY;
 drillReturnPage='dashboard';drillScope=userScope;
 set('backToDashboard','‹ Beranda');
 go('categoryDetail');$('drillTitle').focus({preventScroll:true});
}
function openTrendOverview(){
 const selected=period();if(!selected.valid)return;
 trendOverviewRange={...selected};trendOverviewScope=userScope;homeScroll=window.scrollY;
 go('trendOverview');$('trendTitle').focus({preventScroll:true});
}
$('openTrendOverview').onclick=openTrendOverview;
$('backFromTrend').onclick=()=>{
 go('dashboard');window.scrollTo({top:homeScroll,behavior:'instant'});$('openTrendOverview').focus({preventScroll:true});
};
function renderTrendOverview(){
 if(!trendOverviewRange)return;
 const r=trendOverviewRange,selected=inRange(scopeItems(trendOverviewScope,true),r);
 set('trendPeriod',r.start===r.end?humanDate(r.start):humanDate(r.start)+' – '+humanDate(r.end));
 const scope=trendOverviewScope;
 $('trendScope').hidden=!api?.multiuser;
 set('trendScope',scope?(scope==='self'?'Data saya · '+(api?.me?.name||''):scope.slice(5)):'Semua data');
 set('trendGranularity',countDays(r.start,r.end)>45?'Pengeluaran bulanan':'Pengeluaran harian');
 bars('trend',selected.length?trend(selected,r):[],openTrend);
}
function openTrend(bucket){
 drillSubcategory=null;
 activeCategory=null;activeTrend=bucket.name;categoryRange={start:bucket.start,end:bucket.end,valid:true};categoryShown=40;
 drillReturnPage='trendOverview';drillScope=trendOverviewScope;trendOverviewScroll=window.scrollY;
 set('backToDashboard','‹ Tren pengeluaran');
 go('categoryDetail');$('drillTitle').focus({preventScroll:true});
}
$('backToDashboard').onclick=()=>{
 const fromTrend=drillReturnPage==='trendOverview';
 go(drillReturnPage);window.scrollTo({top:fromTrend?trendOverviewScroll:homeScroll,behavior:'instant'});
 const buttons=[...$(fromTrend?'trend':'categoriesChart').querySelectorAll('button')];
 buttons.find(b=>fromTrend?b.dataset.trendStart===categoryRange?.start:b.dataset.category===activeCategory)?.focus({preventScroll:true});
};
$('moreCategory').onclick=()=>{categoryShown+=40;renderCategoryDetail()};
function renderCategoryDetail(){
 if(!categoryRange||(activeCategory===null&&activeTrend===null))return;
 const isTrend=activeTrend!==null;
 const whole=inRange(scopeItems(drillScope,true),categoryRange).filter(t=>isTrend||t.category===activeCategory);
 const groups=!isTrend&&whole.some(t=>t.subcategory)?groupBy(whole,t=>t.subcategory||''):[];
 $('drillSubcategories').hidden=!groups.length;
 if(!groups.length||drillSubcategory!==null&&!groups.some(g=>g.name===drillSubcategory))drillSubcategory=null;
 if(groups.length){
  const options=[{name:null,value:sum(whole)},...groups];
  $('drillSubcategoryList').replaceChildren(...options.map(g=>{const b=el('button','subcategory-drill-row');b.type='button';b.setAttribute('aria-pressed',String(drillSubcategory===g.name));const identity=el('span','subcategory-drill-identity');if(g.name)identity.append(subcategoryBadge(activeCategory,g.name));identity.append(el('strong','',g.name===null?'Semua subkategori':g.name||'Tanpa subkategori'));b.append(identity,el('span','',rupiah(g.value)),el('span','drill-chevron','›'));b.onclick=()=>{drillSubcategory=g.name;categoryShown=40;renderCategoryDetail()};return b}));
 }
 const list=drillSubcategory===null?whole:whole.filter(t=>(t.subcategory||'')===drillSubcategory);
 set('drillListTitle',drillSubcategory===null?'Daftar transaksi':drillSubcategory||'Tanpa subkategori');
 if(isTrend){const icon=el('span','category-badge','📅');icon.setAttribute('aria-hidden','true');$('drillTitle').replaceChildren(icon,document.createTextNode(activeTrend))}
 else $('drillTitle').replaceChildren(categoryBadge(activeCategory),document.createTextNode(activeCategory));
 set('drillSummaryLabel',isTrend?'Total pengeluaran periode':'Total pengeluaran kategori');
 set('drillPeriod',categoryRange.start===categoryRange.end?humanDate(categoryRange.start):humanDate(categoryRange.start)+' – '+humanDate(categoryRange.end));
 set('drillTotal',rupiah(sum(whole)));set('drillCount',whole.length+' transaksi');
 const container=$('categoryTransactions');
 if(!list.length)empty('categoryTransactions',isTrend?'Tidak ada transaksi pada periode ini.':'Belum ada transaksi pada kategori dan periode ini.');
 else container.replaceChildren(...list.slice(0,categoryShown).map(t=>{
  const b=el('button','tx drill-tx');b.type='button';
  const desc=el('span','tx-description');desc.append(el('strong','',t.detail||'Tanpa catatan'),el('small','',[isTrend?t.category:'',t.subcategory?subcategoryLabel(t.category,t.subcategory):'',humanDate(t.date),api?.multiuser?t.createdBy:'',t.account].filter(Boolean).join(' · ')));
  const arrow=el('span','drill-chevron','›');arrow.setAttribute('aria-hidden','true');
  b.append(categoryBadge(t.category,'tx-icon category-badge'),desc,el('span','tx-amount','−'+rupiah(t.amount)),arrow);
  b.onclick=()=>openTransactionDetail(t);return b;
 }));
 $('moreCategory').hidden=list.length<=categoryShown;
}
function openTransactionDetail(t){
 if(working||!api)return;activeDetail=t;
 set('detailAmount','−'+rupiah(t.amount));
 const fields=[['Kategori',t.category],...(t.subcategory?[['Subkategori',subcategoryLabel(t.category,t.subcategory)]]:[]),['Tanggal',humanDate(t.date)],['Detail',t.detail||'—'],['Rekening',t.account||'Tidak dicantumkan'],['Bulan',monthLabel(t.date)],...(api.multiuser?[['Dibuat oleh',t.createdBy]]:[])];
 $('detailFields').replaceChildren(...fields.map(([label,value])=>{
  const row=el('div','detail-field');row.append(el('dt','',label),el('dd','',value));return row;
 }));
 $('editFromDetail').hidden=!canEdit(t);$('transactionDetail').showModal();void attachments.showDetail(t);
}
$('closeTransactionDetail').onclick=()=>$('transactionDetail').close();
$('transactionDetail').addEventListener('close',()=>{activeDetail=null});
$('editFromDetail').onclick=()=>{const t=activeDetail;if(!t||working||!api)return;openEditor(t)};
// Home privacy is presentation-only, with independent device-local preferences.
const HOME_PRIVACY_KEYS={total:'catkeu.hideHomeTotal',category:'catkeu.hideHomeCategory'};
const readHomePrivacy=key=>{try{return localStorage.getItem(key)==='1'}catch{return false}};
const homePrivacy={total:readHomePrivacy(HOME_PRIVACY_KEYS.total),category:readHomePrivacy(HOME_PRIVACY_KEYS.category)};
let homeTotal=0,homeAverage=0,categoryAmountNodes=[];
const MASKED_AMOUNT='Rp •••••';
function displayHomeAmount(node,value,hidden){
 const text=hidden?MASKED_AMOUNT:rupiah(value);
 node.textContent=text;node.setAttribute('aria-label',hidden?'Nominal disembunyikan':text);
}
function updateHomeTotals(total,average){
 homeTotal=total;homeAverage=average;
 displayHomeAmount($('total'),total,homePrivacy.total);
 displayHomeAmount($('avg'),average,homePrivacy.total);
}
// Paint exactly one self-contained glyph, even when the PWA has older cached markup or CSS.
function homeEyeIcon(hidden){
 const shape=hidden?'<path d="M4 13Q16 26 28 13M7 17L4 21M16 19.5V25M25 17L28 21" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>':'<path d="M3 16Q16 0 29 16Q16 32 3 16Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="16" cy="16" r="4.5" fill="currentColor"/>';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="27" height="27" aria-hidden="true" focusable="false" fill="none" style="display:block;width:27px;height:27px;opacity:1;visibility:visible;color:inherit">'+shape+'</svg>';
}
function renderHomePrivacy(kind){
 const hidden=homePrivacy[kind],button=$(kind==='total'?'toggleTotalVisibility':'toggleCategoryVisibility');
 button.setAttribute('aria-pressed',String(hidden));
 button.innerHTML=homeEyeIcon(hidden);
 button.setAttribute('aria-label',(hidden?'Tampilkan ':'Sembunyikan ')+(kind==='total'?'total pengeluaran':'nominal per kategori'));
 if(kind==='total')updateHomeTotals(homeTotal,homeAverage);
 else for(const {node,value} of categoryAmountNodes)displayHomeAmount(node,value,hidden);
}
function toggleHomePrivacy(kind){
 homePrivacy[kind]=!homePrivacy[kind];
 try{localStorage.setItem(HOME_PRIVACY_KEYS[kind],homePrivacy[kind]?'1':'0')}catch{}
 renderHomePrivacy(kind);
}
$('toggleTotalVisibility').onclick=()=>toggleHomePrivacy('total');
$('toggleCategoryVisibility').onclick=()=>toggleHomePrivacy('category');
renderHomePrivacy('total');renderHomePrivacy('category');
function donut(groups,total){
 categoryAmountNodes=[];
 if(!groups.length){empty('categoriesChart','Belum ada pengeluaran untuk ditampilkan.');return}
 const top=groups.length>7?[...groups.slice(0,7),{name:'Lainnya',value:groups.slice(7).reduce((a,b)=>a+b.value,0)}]:groups;
 let at=0;const slices=top.map((g,i)=>{const from=at;at+=total?g.value/total*100:0;return colors[i]+' '+from+'% '+at+'%'});
 const wrap=el('div','category-chart-layout'),ring=el('div','donut category-donut');
 const sweep=el('span','donut-slices');sweep.style.background=total?'conic-gradient('+slices.join(',')+')':'var(--line)';
 sweep.setAttribute('aria-hidden','true');ring.append(sweep);
 ring.setAttribute('role','img');ring.setAttribute('aria-label','Grafik proporsi pengeluaran per kategori');
 ring.append(el('span','donut-center',groups.length+' kategori'));
 const legend=el('div','category-drill-list');
 groups.forEach((g,i)=>{
  const b=el('button','category-drill-row');b.type='button';b.dataset.category=g.name;
  const dot=el('span','dot');dot.style.background=colors[Math.min(i,7)];dot.setAttribute('aria-hidden','true');
  const identity=el('span','category-drill-name');identity.append(categoryBadge(g.name),el('strong','',g.name));
  const value=el('span','category-drill-value'),amount=el('strong','category-amount');
  displayHomeAmount(amount,g.value,homePrivacy.category);categoryAmountNodes.push({node:amount,value:g.value});
  value.append(amount,el('small','',Math.round(total?g.value/total*100:0)+'%'));
  const arrow=el('span','drill-chevron','›');arrow.setAttribute('aria-hidden','true');
  b.append(dot,identity,value,arrow);b.onclick=()=>openCategory(g.name);legend.append(b);
 });
 wrap.append(ring,legend);$('categoriesChart').replaceChildren(wrap);
}
function bars(id,data,onSelect=null){
 if(!data.length){empty(id,'Belum ada data.');return}
 const max=Math.max(...data.map(x=>x.value),1),list=el('div','bar-list');
 for(const [index,d] of data.entries()){
  const row=el(onSelect?'button':'div',onSelect?'bar-row trend-drill-row':'bar-row'),label=el('div','bar-label'),track=el('div','track'),fill=el('div','bar-fill');
  const value=el('strong','',rupiah(d.value));label.append(el('span','',d.name),value);
  if(onSelect){row.type='button';row.dataset.trendStart=d.start;row.setAttribute('aria-label','Lihat transaksi '+d.name+', '+rupiah(d.value));const arrow=el('span','drill-chevron','›');arrow.setAttribute('aria-hidden','true');label.append(arrow);row.onclick=()=>onSelect(d)}
  fill.style.width=(d.value/max*100)+'%';fill.style.animationDelay=Math.min(index*22,140)+'ms';track.append(fill);row.append(label,track);list.append(row)
 }
 $(id).replaceChildren(list)
}
function syncDashboardYears(){
 const choice=$('yearChoice'),current=today().slice(0,4),previous=choice.value;
 const observed=[...new Set([current,previous,...items.map(t=>t.date.slice(0,4))].filter(y=>/^\d{4}$/.test(y)&&Number(y)>=1900))].map(Number).sort((a,b)=>b-a);
 const newest=observed[0],oldest=observed.at(-1);
 // Include empty intervening years without creating thousands of options for anomalous dates.
 const years=(newest-oldest<=100?Array.from({length:newest-oldest+1},(_,i)=>newest-i):observed).map(String);
 if(Array.from(choice.options,o=>o.value).join(',')!==years.join(','))choice.replaceChildren(...years.map(y=>new Option(y,y)));
 choice.value=years.includes(previous)?previous:current;
}
// Store per signed-in member and workspace on this device only.
function categoryExclusionKey(workspaceId,memberName){
 return 'catkeu.excludedCategories.v1:'+JSON.stringify([workspaceId||'family',memberName||'']);
}
function restoreCategoryExclusions(){
 const key=categoryExclusionKey(document.querySelector('meta[name="catkeu-workspace"]')?.content,api?.me?.name);
 if(key===exclusionStorageKey)return;
 exclusionStorageKey=key;
 try{const stored=JSON.parse(localStorage.getItem(key)||'[]');excludedCategories=new Set(Array.isArray(stored)?stored.filter(n=>typeof n==='string'&&n):[])}catch{excludedCategories=new Set()}
}
function saveCategoryExclusions(){
 if(exclusionStorageKey)try{localStorage.setItem(exclusionStorageKey,JSON.stringify([...excludedCategories]))}catch{}
}
function renameExcludedCategory(oldName,newName){
 if(excludedCategories.delete(oldName)){excludedCategories.add(newName);saveCategoryExclusions()}
}
function renderExclusionSummary(){
 // Drop selections that no longer exist in either references or historical transactions.
 const names=cats(),valid=new Set(names);
 let changed=false;
 for(const name of excludedCategories)if(!valid.has(name)){excludedCategories.delete(name);changed=true}
 if(changed)saveCategoryExclusions();
 set('excludedCategorySummary',excludedCategories.size?excludedCategories.size+' kategori dikecualikan':'Tidak ada pengecualian');
 $('resetCategoryExclusions').disabled=!excludedCategories.size;
}
function renderExclusionOptions(){
 const names=cats();
 const list=$('excludedCategoryOptions');
 if(!names.length){list.replaceChildren(el('p','muted','Belum ada kategori.'));return}
 list.replaceChildren(...names.map(name=>{
  const row=el('label','exclude-category-option'),control=el('input');
  control.type='checkbox';control.checked=excludedCategories.has(name);
  control.onchange=()=>{
   if(control.checked)excludedCategories.add(name);else excludedCategories.delete(name);
   saveCategoryExclusions();renderDash();
  };
  const text=el('span','exclude-category-name');text.append(categoryBadge(name),el('span','',name));
  row.append(control,text);return row;
 }));
}
function setCategoryExclusionOpen(open,focus=false){
 $('categoryExclusionPanel').hidden=!open;
 $('toggleCategoryExclusion').setAttribute('aria-expanded',String(open));
 if(open)renderExclusionOptions();
 if(focus)$('toggleCategoryExclusion').focus({preventScroll:true});
}
$('toggleCategoryExclusion').onclick=()=>setCategoryExclusionOpen($('categoryExclusionPanel').hidden);
$('resetCategoryExclusions').onclick=()=>{
 excludedCategories.clear();saveCategoryExclusions();renderExclusionOptions();renderDash();
};
function renderDash(){renderExclusionSummary();syncDashboardYears();const r=period(),reportRows=scopeItems(userScope,true),selected=inRange(reportRows,r),total=sum(selected),groups=groupBy(selected,t=>t.category),now=today(),end=r.end>now&&r.start<=now?now:r.end,days=r.valid?countDays(r.start,end):0;const avg=days?total/days:0;const label=r.valid?humanDate(r.start)+' – '+humanDate(r.end):'Pilih rentang tanggal yang valid';set('periodLabel',label);renderDashboardFilterSummary(r);updateHomeTotals(total,avg);set('count',selected.length);set('insightPeriod',label+(excludedCategories.size?' · '+excludedCategories.size+' kategori dikecualikan':''));set('topCat',groups[0]?categoryLabel(groups[0].name):'—');set('topAmount',groups.length?rupiah(groups[0].value):'Rp 0');set('dailyAvg',rupiah(avg));set('days',days+' hari kalender'+(r.end>now&&r.start<=now?' hingga hari ini':''));donut(groups,total);$('openTrendOverview').disabled=!r.valid;
 const kind=$('period').value;const before=comparableRange(kind==='pickMonth'?'month':kind==='pickYear'?'year':kind,r,now);if(before){const cur=sum(inRange(reportRows,{...r,end:before.currentEnd})),old=sum(inRange(reportRows,before)), diff=cur-old;set('compare',old?((diff/old*100)>0?'+':'')+(diff/old*100).toFixed(1).replace('.',',')+'%':cur?'Belum ada pembanding':'Rp 0');set('compareDetail',humanDate(before.start)+' – '+humanDate(before.end)+' dibandingkan periode terpilih hingga '+humanDate(before.currentEnd)+'.');bars('comparisonBars',[{name:'Periode sebelumnya',value:old},{name:'Periode terpilih',value:cur}])}else{set('compare','—');set('compareDetail','Pilih periode tertentu untuk membandingkan.');$('comparisonBars').replaceChildren()}dropdowns.sync()}
$('period').onchange=()=>{const k=$('period').value;$('custom').hidden=k!=='custom';$('calendarChoice').hidden=k!=='pickMonth'&&k!=='pickYear';$('monthField').hidden=k==='pickYear';renderDash()};$('monthChoice').value=today().slice(5,7);syncDashboardYears();$('monthChoice').onchange=$('yearChoice').onchange=renderDash;$('start').value=today().slice(0,7)+'-01';$('end').value=today();$('start').onchange=$('end').onchange=renderDash;
function setDashboardFilter(open,focus=false){
 if(!open)setCategoryExclusionOpen(false);
 $('dashboardFilterPanel').hidden=!open;
 $('toggleDashboardFilter').setAttribute('aria-expanded',String(open));
 if(focus)$('toggleDashboardFilter').focus();
 dropdowns.sync();
}
function renderDashboardFilterSummary(r){
 const kind=$('period').value;
 let label=({today:'Hari ini',week:'Minggu ini',custom:'Rentang khusus',all:'Semua periode'})[kind]||'Periode';
 if(!r.valid)label='Periode belum valid';
 else if(kind==='month'||kind==='pickMonth')label=monthLabel(r.start);
 else if(kind==='year'||kind==='pickYear')label='Tahun '+r.start.slice(0,4);
 const scope=api?.multiuser?(userScope==='self'?'Data saya':userScope.startsWith('name:')?userScope.slice(5):'Semua data'):'';
 set('dashboardFilterSummary',[label,scope,excludedCategories.size?excludedCategories.size+' kategori dikecualikan':''].filter(Boolean).join(' · '));
}
$('toggleDashboardFilter').onclick=()=>setDashboardFilter($('dashboardFilterPanel').hidden);
$('closeDashboardFilter').onclick=()=>setDashboardFilter(false,true);
function setHistorySearch(open,focus=false){
 const panel=$('historySearchPanel'),button=$('toggleHistorySearch'),input=$('search');
 panel.hidden=!open;button.setAttribute('aria-expanded',String(open));
 const label=open?'Tutup pencarian':'Cari transaksi';button.setAttribute('aria-label',label);button.title=label;
 if(open){setHistoryFilter(false);if(focus)input.focus({preventScroll:true})}
 else{const hadQuery=!!input.value;input.value='';if(hadQuery){shown=40;renderHistory()}if(focus)button.focus({preventScroll:true})}
}
let historySubcategory='';
function setHistorySubcategoryOptions(selected=''){
 const cat=$('historyCat').value,names=[...new Set([...(api?.subcategories||[]).filter(x=>!cat||x.category===cat).map(x=>x.name),...items.filter(t=>!cat||t.category===cat).map(t=>t.subcategory).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'id'));
 const sel=$('historySubcategory');sel.replaceChildren(new Option('Semua subkategori',''),...names.map(n=>new Option(subcategoryLabel(cat,n),n)));sel.value=names.includes(selected)?selected:'';
 $('historyScopeSubcategory').hidden=!names.length;dropdowns.sync();
}
function setHistoryFilter(open){
 if(open)setHistorySearch(false);
 $('historyFilterPanel').hidden=!open;$('toggleHistoryFilter').setAttribute('aria-expanded',String(open));
 if(open){
  $('historyMonthChoice').value=historySelection.slice(5,7);
  $('historyYearChoice').value=historySelection.slice(0,4);
  $('historyCat').value=historyCategory;$('historyUser').value=historyUserScope;setHistorySubcategoryOptions(historySubcategory);
  $('historyFilterSearchHint').hidden=!$('search').value.trim();
 }
 dropdowns.sync();
}
function renderHistory(){
 const now=today(),current=now.slice(0,7);
 // Follow a new month only when the last selection was the previous current month.
 if(!historySelection||(historySelection===historyMonthKey&&historyMonthKey!==current)){historySelection=current;shown=40}
 historyMonthKey=current;
 const monthChoice=$('historyMonthChoice'),yearChoice=$('historyYearChoice'),categoryChoice=$('historyCat');
 const year=historySelection.slice(0,4),month=historySelection.slice(5,7),filterOpen=!$('historyFilterPanel').hidden;
 const draftYear=yearChoice.value,draftMonth=monthChoice.value;
 const years=[...new Set([current.slice(0,4),year,...items.map(t=>t.date.slice(0,4))])].sort((a,b)=>Number(b)-Number(a));
 if(Array.from(yearChoice.options,o=>o.value).join(',')!==years.join(','))yearChoice.replaceChildren(...years.map(y=>new Option(y,y)));
 yearChoice.value=filterOpen&&years.includes(draftYear)?draftYear:year;
 monthChoice.value=filterOpen&&validDate(yearChoice.value+'-'+draftMonth+'-01')?draftMonth:month;
 if(historyCategory&&!Array.from(categoryChoice.options,o=>o.value).includes(historyCategory))historyCategory='';
 if(!filterOpen)categoryChoice.value=historyCategory;
 const date=historySelection+'-01',r=rangeFor('month',date);
 const words=$('search').value.trim().toLocaleLowerCase('id').split(/\s+/).filter(Boolean),searching=words.length>0;
 set('historyMonth',(searching?'Semua periode':monthLabel(date))+(historyUserScope?(historyUserScope==='self'?' · Data saya':' · '+historyUserScope.slice(5)):''));
 $('historySearchScope').hidden=!searching;$('historyFilterSearchHint').hidden=!searching;
 // Search spans all data and does not inherit month/category filters.
 const filtered=searching?scopeItems(historyUserScope).filter(t=>{
  const formattedDate=t.date.split('-').reverse().join('/');
  const haystack=[t.category,t.subcategory,t.detail,t.account,t.date,humanDate(t.date),formattedDate,monthLabel(t.date),t.oldMonth,t.createdBy,String(t.amount),rupiah(t.amount)].join(' ').toLocaleLowerCase('id');
  return words.every(word=>haystack.includes(word));
 }):inRange(scopeItems(historyUserScope),r).filter(t=>(!historyCategory||t.category===historyCategory)&&(!historySubcategory||t.subcategory===historySubcategory));
 set('historyCount',filtered.length+' transaksi');
 if(searching&&!filtered.length)empty('historyList','Tidak ada transaksi yang cocok di seluruh data.');
 else transactions('historyList',filtered.slice(0,shown),filtered);
 $('more').hidden=filtered.length<=shown;
 dropdowns.sync();
}
$('historyCat').onchange=()=>setHistorySubcategoryOptions();
$('toggleHistorySearch').onclick=()=>setHistorySearch($('historySearchPanel').hidden,true);
$('toggleHistoryFilter').onclick=()=>setHistoryFilter($('historyFilterPanel').hidden);
$('applyHistoryFilter').onclick=()=>{
 const month=$('historyMonthChoice').value,year=$('historyYearChoice').value;
 if(!validDate(year+'-'+month+'-01'))return;
 historySelection=year+'-'+month;historyCategory=$('historyCat').value;historySubcategory=$('historySubcategory').value;historyUserScope=$('historyUser').value;$('search').value='';shown=40;setHistoryFilter(false);renderHistory();
};
$('search').addEventListener('input',()=>{setHistoryFilter(false);shown=40;renderHistory()});
$('more').onclick=()=>{shown+=40;renderHistory()};
$('clearFilters').onclick=()=>{$('search').value='';historyCategory='';historySubcategory='';historyUserScope='';historySelection=today().slice(0,7);shown=40;setHistoryFilter(false);renderHistory()};
function refresh(){if(!$('categoryExclusionPanel').hidden)renderExclusionOptions();if($('transactionDetail').open)$('transactionDetail').close();updateCats();renderUserFields();renderDash();renderHistory();if(page==='categoryDetail')renderCategoryDetail();if(page==='trendOverview')renderTrendOverview();if(page==='settingsExport')exportUI.refresh()}
function openEditor(t=null){if(saveJob){toast('Masih ada penyimpanan yang perlu dikonfirmasi.',true);return}if(!api||working||authPending||t&&!canEdit(t))return;if(!t&&!referenceCats.length){if(api.me.role==='admin')go('categories');toast('Kategori belum tersedia. Hubungi admin.',true);return}edit=t;draftId=t?null:crypto.randomUUID();$('formFeedback').hidden=true;set('editorTitle',t?'Edit transaksi':'Tambah transaksi');$('delete').hidden=!t;$('scanEntry').hidden=!!t;$('amount').value=t?new Intl.NumberFormat('id-ID').format(t.amount):'';setCategoryOptions(t?.category||'');setSubcategoryOptions(t?.subcategory||'');$('date').value=t?.date||today();$('account').value=t?.account||'';$('detail').value=t?.detail||'';set('monthPreview','Periode otomatis: '+monthLabel($('date').value));attachments.prepareEditor(t);$('editor').showModal();dropdowns.sync();calendars.sync()}
$('category').onchange=()=>setSubcategoryOptions();
$('add').onclick=()=>{if(ensureWriteSession())openEditor()};$('closeEditor').onclick=()=>{if(!working)$('editor').close()};$('editor').addEventListener('cancel',e=>{if(working)e.preventDefault()});$('editor').addEventListener('close',()=>{amountKeypad.cancel();dropdowns.sync()});$('date').onchange=()=>set('monthPreview',validDate($('date').value)?'Periode otomatis: '+monthLabel($('date').value):'');
$('amount').addEventListener('input',e=>{const raw=e.target.value.replace(/\./g,'');if(/^\d*$/.test(raw))e.target.value=raw.replace(/\B(?=(\d{3})+(?!\d))/g,'.');else toast('Masukkan angka Rupiah tanpa tanda negatif atau desimal.',true)});
function writeError(e){if(e.status===401){fail(e);return}toast('Belum dapat memastikan penyimpanan: '+e.message+' Periksa riwayat dan muat ulang sebelum mengulang.',true)}
// A background job stays in memory until confirmed or reviewed. Success is never shown before D1 acknowledges.
function renderSaveNotice(){
 const notice=$('saveNotice');notice.hidden=!saveJob;
 if(!saveJob)return;
 const uncertain=saveJob.status==='uncertain';
 notice.classList.toggle('save-uncertain',uncertain);
 set('saveNoticeTitle',uncertain?'Penyimpanan belum terkonfirmasi':'Sedang menyimpan…');
 set('saveNoticeText',uncertain?'Periksa data atau coba lagi dengan transaksi yang sama.': 'Proses berlangsung di latar belakang. Jangan tutup aplikasi sebelum selesai.');
 $('saveNoticeActions').hidden=!uncertain;
 $('retryBackgroundSave').disabled=working;
 $('reviewBackgroundSave').disabled=working;
 $('reopenBackgroundSave').hidden=!uncertain||!saveJob.reviewed||!saveJob.hadEditor||saveJob.kind==='delete';
 $('reopenBackgroundSave').disabled=working;
}
function updateAfterCommit(){
 try{
  updateCats();renderUserFields();renderDash();if(page==='history')renderHistory();if(page==='categoryDetail')renderCategoryDetail();if(page==='trendOverview')renderTrendOverview();
  set('connectionInfo',api.meta.title+' • '+api.meta.tableName+' • '+items.length+' transaksi terbaca.');renderStaging();
 }catch{/* D1 already committed; the view is refreshed in the background. */}
 queueStageRefresh();
}
function jobExpected(job){return job.kind==='delete'?null:[...job.values.slice(0,6),job.kind==='add'?job.actor:job.target.createdBy,...(job.values[6]?[job.values[6]]:[])]}
function jobId(job){return job.kind==='add'?job.id:job.target.id}
function jobMatches(job,actual){const expected=jobExpected(job);return expected===null?actual===null:Array.isArray(actual)&&sameRow(actual,expected,8)}
function finishBackgroundSave(job){
 if(saveJob!==job)return;
 saveJob=null;needsSync=false;edit=null;draftId=null;renderSaveNotice();busy(false);
 toast(job.success+' Sinkronisasi otomatis.');updateAfterCommit();if(job.kind!=='delete'&&job.files?.length)attachments.enqueue(jobId(job),job.files,job.client);
}
function sendBackgroundSave(kind,target,values,id,success){
 if(working||saveJob||!api?.staging?.active)return;
 // Capture the submitted values and UUID before closing the form.
 const job={kind,target,values:values?[...values]:null,id,success,client:api,actor:api.me.name,hadEditor:$('editor').open,status:'sending',files:kind==='delete'?[]:attachments.capture()};
 saveJob=job;runBackgroundSave(job);
}
async function runBackgroundSave(job){
 if(saveJob!==job||api!==job.client||working)return;
 if(!api.staging?.active){toast('Penyimpanan D1 belum aktif. Jangan kirim ulang sebelum memeriksa konfigurasi.',true);return}
 const priorUncertain=job.status==='uncertain';
 job.reviewed=false;job.status='sending';needsSync=true;refreshGeneration++;
 clearTimeout(stageRefreshTimer);
 // Close immediately, without waiting on fetch or the D1 database.
 if($('editor').open)$('editor').close();
 if($('transactionDetail').open)$('transactionDetail').close();
 busy(true,'Menyimpan…',false);renderSaveNotice();
 toast('Sedang menyimpan di latar belakang…',false,true);
 try{
  const result=await (job.kind==='add'?job.client.add(job.values,job.id):job.kind==='edit'?job.client.edit(job.target,job.values):job.client.remove(job.target));
  if(saveJob!==job||api!==job.client)return;
  if(result?.ok&&result.change){
   if(result.change.id!==jobId(job)||!jobMatches(job,result.change.data))throw new Error('Konfirmasi transaksi tidak sesuai.');
   const merged=applyCommittedChange(items,result.change);items=merged.items;
   api.staging.pending=Math.max(0,(api.staging.pending||0)+merged.pendingDelta);
  }else{
   // Compatibility with older server snapshots.
   await load(result);
   if(!api.staging?.active||!jobMatches(job,items.find(t=>t.id===jobId(job))?.raw??null))throw new Error('Konfirmasi transaksi tidak sesuai.');
  }
  finishBackgroundSave(job);
 }catch(e){
  if(saveJob!==job||api!==job.client)return;
  if(e.status===401){fail(e);toast('Sesi berakhir. Masuk kembali dan periksa riwayat sebelum mengulang transaksi.',true);return}
  busy(false);
  if(e.status===400&&job.hadEditor&&!priorUncertain){
   // Explicit validation failure: restore the untouched submitted form for correction.
   saveJob=null;needsSync=false;renderSaveNotice();$('editor').showModal();toast(e.message,true);return;
  }
  job.status='uncertain';renderSaveNotice();
  toast('Penyimpanan belum terkonfirmasi. Periksa data atau coba lagi.',true);
 }finally{if(saveJob===job||!saveJob){busy(false);renderSaveNotice()}}
}
async function reviewBackgroundSave(){
 const job=saveJob;if(!job||working||job.status!=='uncertain'||api!==job.client)return;
 busy(true,'Memeriksa transaksi…',false);renderSaveNotice();
 try{
  await load();
  if(saveJob!==job||api!==job.client)return;
  if(!api.staging?.active)throw new Error('Penyimpanan D1 tidak aktif.');
  const current=items.find(t=>t.id===jobId(job));
  if(jobMatches(job,current?.raw??null)){
   finishBackgroundSave(job);return;
  }
  if(job.kind==='add'&&!current){
   // Reuse the UUID even if the original response was lost or the request was delayed.
   needsSync=true;job.reviewed=true;toast('Belum ditemukan di D1. Coba lagi atau buka draft.');return;
  }
  if(job.kind!=='add'&&current&&current.rev===job.target.rev&&sameRow(current.raw,job.target.raw,8)){
   needsSync=true;job.reviewed=true;toast('Perubahan belum diterapkan. Tekan Coba lagi.');return;
  }
  // The row was independently modified or the ID is already occupied. Never overwrite newer data.
  saveJob=null;needsSync=false;edit=null;draftId=null;renderSaveNotice();toast('Data telah berubah. Silakan periksa riwayat sebelum mencatat ulang.',true);
 }catch(e){
  if(e.status===401)fail(e);else{needsSync=true;toast('Pemeriksaan belum berhasil. Periksa koneksi dan coba lagi.',true)}
 }finally{busy(false);renderSaveNotice()}
}
$('retryBackgroundSave').onclick=()=>{if(saveJob?.status==='uncertain')runBackgroundSave(saveJob)};
$('reviewBackgroundSave').onclick=reviewBackgroundSave;
$('reopenBackgroundSave').onclick=()=>{
 const job=saveJob;if(working||!job?.reviewed||!job.hadEditor||job.kind==='delete')return;
 // Continue using the same UUID / revision, also if a delayed request eventually arrives.
 saveJob=null;needsSync=false;edit=job.target;draftId=job.id;renderSaveNotice();
 $('editor').showModal();toast('Draft dibuka kembali.');
};
window.addEventListener('beforeunload',e=>{if(saveJob||attachments.pending()||receiptScanner.pending()||importUI.pending()){e.preventDefault();e.returnValue=''}});
async function mutate(action,success){
 needsSync=true;refreshGeneration++;clearTimeout(stageRefreshTimer);
 busy(true,'Menyimpan ke Google Sheets…');
 try{
  const result=await action();$('editor').close();edit=null;
  try{await load(result);toast(success)}
  catch(e){toast('Perubahan dikirim, tetapi data terbaru belum dapat diverifikasi. Tekan Sinkronisasi sebelum melanjutkan.',true);if(e.status===401)clearWorkspace()}
 }catch(e){writeError(e)}finally{busy(false)}
}
$('transactionForm').onsubmit=e=>{e.preventDefault();if(working||authPending||!api)return;if(!$('detail').value.trim()){toast('Deskripsi wajib diisi.',true);$('detail').focus();return}if(!attachments.canSubmit())return;let values;try{const selected=$('category').value;if(!referenceCats.includes(selected)&&!(edit&&edit.raw[1]===selected))throw new Error('Pilih kategori dari Referensi Data.');const a=$('amount').value.replace(/\./g,'');if(!/^\d+$/.test(a))throw new Error('Nominal harus angka Rupiah positif.');values=rowValues({amount:Number(a),date:$('date').value,category:$('category').value,account:$('account').value,detail:$('detail').value});if(api.staging?.active)values.push($('subcategoryField').hidden?'':$('subcategory').value)}catch(err){toast(err.message,true);return}if(!ensureWriteSession())return;const target=edit,id=draftId,success=target?'Perubahan disimpan.':'Transaksi tersimpan.';if(api.staging?.active)sendBackgroundSave(target?'edit':'add',target,values,id,success);else mutate(()=>target?api.edit(target,values):api.add(values,id),success)};
// Keep the user's choice inside CatKeu rather than an OS/browser confirm prompt.
function confirmDeleteTransaction(t){
 const dialog=$('deleteConfirmation');
 set('deleteConfirmCategory',t.category);
 set('deleteConfirmAmount',rupiah(t.amount));
 set('deleteConfirmDate',humanDate(t.date));
 set('deleteConfirmDescription',t.detail||'');
 $('deleteConfirmDescription').hidden=!t.detail;
 set('deleteConfirmNote',api.staging?.active?'Data akan dihapus dari Google Sheets saat sinkronisasi.':'Baris transaksi akan dihapus dari Google Sheets.');
 return new Promise(resolve=>{
  dialog.returnValue='';
  dialog.addEventListener('close',()=>resolve(dialog.returnValue==='delete'),{once:true});
  dialog.showModal();
 });
}
async function deleteTransaction(t){
 if(working||authPending||!t||!api||!canEdit(t)||$('deleteConfirmation').open)return;
 if(!ensureWriteSession())return;
 const client=api,staging=!!api.staging?.active;
 if(!await confirmDeleteTransaction(t))return;
 // A confirmation must never delete data from a session that changed while open.
 if(working||authPending||api!==client||!!api.staging?.active!==staging||!canEdit(t)||!ensureWriteSession())return;
 if(staging)sendBackgroundSave('delete',t,null,null,'Transaksi dihapus.');
 else mutate(()=>api.remove(t),'Transaksi dihapus.');
}
$('delete').onclick=()=>deleteTransaction(edit);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false});$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true}};window.addEventListener('appinstalled',()=>{$('install').hidden=true});
window.addEventListener('offline',()=>{if(api){set('status','Offline');$('status').classList.add('warn')}toast('Tidak ada internet. Penyimpanan membutuhkan koneksi.',true)});window.addEventListener('online',()=>{if(api){set('status','Perlu sinkronisasi');$('status').classList.add('warn')}});
let lastStageRefresh=0,refreshGeneration=0,stageRefreshTimer,stageRefreshInFlight=false;
function mayRefreshStage(){return !$('deleteConfirmation').open&&!!api?.staging?.active&&!saveJob&&!working&&!needsSync&&!document.hidden&&!$('editor').open&&!receiptScanner.open()&&!$('transactionDetail').open}
function queueStageRefresh(delay=2500){
 clearTimeout(stageRefreshTimer);
 stageRefreshTimer=setTimeout(()=>{
  if(!api?.staging?.active)return;
  if(mayRefreshStage()&&!stageRefreshInFlight)refreshStageSnapshot();
  else if(!document.hidden)queueStageRefresh(2500);
 },delay)
}
function refreshStageSnapshot(){
 if(!mayRefreshStage()||stageRefreshInFlight)return;
 lastStageRefresh=Date.now();stageRefreshInFlight=true;
 const current=api,generation=refreshGeneration;
 requestApi('./api/transactions').then(data=>{
  if(api===current&&mayRefreshStage()&&generation===refreshGeneration)return load(data);
 }).catch(()=>{}).finally(()=>{stageRefreshInFlight=false});
}
function checkCurrentSession(){
 if(api&&historyMonthKey!==today().slice(0,7))renderHistory();
 if(Date.now()-lastStageRefresh>60000)refreshStageSnapshot();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkCurrentSession()});window.addEventListener('pageshow',checkCurrentSession);setInterval(()=>{if(!document.hidden)checkCurrentSession()},60000);
function renderUserFields(){
 const multi=api?.multiuser,admin=api?.me?.role==='admin';
 for(const [id,scope] of [['dashUser',userScope],['insightUser',userScope],['historyUser',historyUserScope]]){
  $(id+'Field').hidden=!multi;
  $(id).replaceChildren(new Option('Semua data',''),new Option('Data saya','self'),...([...new Set([...(api?.users||[]).map(u=>u.name),...items.map(t=>t.createdBy)])].filter(Boolean).map(n=>new Option(n,'name:'+n))));
  $(id).value=scope;
 }
 const identity=api?.me?.name?api.me.name+' • '+(admin?'Admin':'Anggota'):'Akun Google';
 $('memberIdentity').textContent=identity;
 $('settingsMemberValue').textContent=identity;
 $('activationPanel').hidden=!admin||!api?.canActivate;
 $('memberAdmin').hidden=!multi||!admin;
 $('referencePanel').hidden=!admin;
 dropdowns.sync();
}
function changeScope(value){userScope=value;$('dashUser').value=value;$('insightUser').value=value;renderDash();}
$('dashUser').onchange=()=>changeScope($('dashUser').value);
$('insightUser').onchange=()=>changeScope($('insightUser').value);
async function loadMembers(){
 if(!api?.multiuser||api.me.role!=='admin')return;
 try{const data=await requestApi('./api/users');if(!api||api.me.role!=='admin')return;const list=$('memberList');list.replaceChildren(...data.users.map(u=>{
  const row=el('div','reference-row'),identity=el('div','member-identity');identity.append(el('strong','',u.name+(u.role==='admin'?' (Admin)':'')),el('small','muted',u.email),el('small','muted',u.active?'Aktif':'Nonaktif'));row.append(identity);
  if(u.role!=='admin'){const b=el('button','secondary',u.active?'Nonaktifkan':'Aktifkan');b.type='button';b.onclick=()=>{if(!working&&confirm((u.active?'Nonaktifkan ':'Aktifkan ')+u.name+'?'))manageMember('PATCH',{email:u.email,active:!u.active})};row.append(b);}return row;
 }));}catch(e){fail(e)}
}
async function manageMember(method,body){
 if(working)return;busy(true,'Menyimpan pengguna…');try{await requestApi('./api/users',{method,body});$('memberForm').reset();await load();await loadMembers();toast('Pengguna diperbarui.')}catch(e){fail(e)}finally{busy(false)}
}
$('memberForm').onsubmit=e=>{e.preventDefault();manageMember('POST',{name:$('memberName').value,email:$('memberEmail').value})};
$('refreshMembers').onclick=loadMembers;
$('activateMulti').onclick=async()=>{
 if(working||!confirm('Aktifkan multi-user? Kolom G akan ditambahkan dan transaksi lama ditandai sebagai Danny. Pastikan tidak ada yang sedang mengedit spreadsheet.'))return;
 busy(true,'Memeriksa dan memigrasikan tabel…');try{await requestApi('./api/migrate',{method:'POST'});await load();await loadMembers();toast('Multi-user aktif.')}catch(e){fail(e)}finally{busy(false)}
};
const dropdowns=createDropdowns();
const calendars=createCalendars();
const attachments=createAttachmentUI(()=>api,toast,canEdit);
const amountKeypad=createAmountKeypad({input:$('amount'),dialog:$('amountKeypadDialog'),expressionEl:$('calcExpression'),resultEl:$('calcResult'),hintEl:$('calcHint'),doneBtn:$('calcDone'),canOpen:()=>!!api&&!working&&!authPending&&$('editor').open});
$('amountKeypadTrigger').onclick=amountKeypad.open;
const receiptScanner=createReceiptScanner({
 categories:()=>referenceCats,subcategoryNames,subcategoryLabel,categoryLabel,photoReady:()=>attachments.isReady(),refreshPhoto:()=>attachments.refreshStatus(),enhanceSelect:select=>dropdowns.enhance(select,select.getAttribute('aria-label')||'Kategori'),syncPickers:()=>{dropdowns.sync();calendars.sync()},
 canOpen:()=>{if(working||authPending||!api||edit||!$('editor').open||!ensureWriteSession())return false;if(!api.staging?.active){toast('Aktifkan penyimpanan cepat D1 untuk scan nota.',true);return false}if(!referenceCats.length){toast('Tambahkan kategori terlebih dahulu.',true);return false}return true},
 save:async job=>{
  if(!api?.staging?.active)throw new Error('Penyimpanan cepat D1 belum aktif.');
  const client=api;needsSync=true;refreshGeneration++;clearTimeout(stageRefreshTimer);
  const result=await requestApi('./api/receipts',{method:'POST',body:job.payload});
  if(!result.ok||result.count!==job.payload.rows.length||result.primaryTx!==job.payload.rows[0].id||result.photoId!==job.payload.photoId)throw new Error('Konfirmasi nota belum sesuai. Coba lagi dengan nota yang sama.');
  if($('editor').open)$('editor').close();
  if(job.blob&&result.photoId)attachments.enqueue(result.primaryTx,[{id:result.photoId,blob:job.blob,preview:job.preview}],client);
  try{await load();toast(result.count+' transaksi nota tersimpan. Sinkronisasi otomatis.')}
  catch(e){toast(result.count+' transaksi tersimpan. Tekan Sinkronisasi untuk memperbarui tampilan.',true)}
 }
});
const importUI=createImportUI({
 context:()=>({ready:!!api?.multiuser&&!!api?.staging?.active,me:api?.me,users:api?.users||[],categories:referenceCats,subs:api?.subcategories||[],items}),
 categoryLabel,subcategoryLabel,enhanceSelect:(select,title)=>dropdowns.enhance(select,title),syncPickers:()=>{dropdowns.sync();calendars.sync()},toast,
 save:async job=>{if(!api?.staging?.active||working||!ensureWriteSession())throw Error('Koneksi belum siap. Coba lagi.');busy(true,'Menyimpan import…');const client=api;refreshGeneration++;clearTimeout(stageRefreshTimer);try{const result=await requestApi('./api/import',{method:'POST',body:job});try{if(api===client)await load()}catch{toast('Import tersimpan. Muat ulang untuk melihat data.',true)}return result;}finally{busy(false)}}
});
const exportUI=createExportUI({
 context:()=>({ready:!!api,working,unsaved:!!saveJob||needsSync,items,categories:referenceCats,subcategories:api?.subcategories||[],users:api?.users||[],me:api?.me,skipped}),
 categoryLabel,subcategoryLabel,syncPickers:()=>{dropdowns.sync();calendars.sync()},toast
});
const authError=new URL(location.href).searchParams.get('auth_error');
if(authError){const messages={cancelled:'Login Google dibatalkan atau telah kedaluwarsa.',identity:'Identitas Google belum dapat diperiksa.',owner:'Akun Google ini belum diizinkan oleh admin.',permission:'Izin Google Sheets belum lengkap.',unavailable:'Login belum dapat diselesaikan. Periksa konfigurasi server.'};history.replaceState(null,'',location.pathname);toast(messages[authError]||'Login belum berhasil.',true)}
const driveResult=new URL(location.href).searchParams.get('drive_result');
if(driveResult){history.replaceState(null,'',location.pathname);toast(driveResult==='ready'?'Folder Lampiran CatKeu berhasil dihubungkan.':'Drive belum terhubung. Periksa izin di Pengaturan.',driveResult!=='ready')}
// Android Back: dismiss the topmost overlay, then drill up one page with scroll preserved.
function backNeeded(){
 return !!api&&!$('workspace').hidden&&(page!=='dashboard'||$('deleteConfirmation').open||receiptScanner.open()||$('editor').open||$('transactionDetail').open||$('photoViewer').open||$('choiceSheet')?.open||$('calendarDialog')?.open||!$('dashboardFilterPanel').hidden||!$('historyFilterPanel').hidden||!!document.querySelector('.tx-menu:not([hidden])')||working||!!saveJob||attachments.pending())
}
function backOne(){
 if($('deleteConfirmation').open){$('deleteConfirmation').close();return}
 if(importUI.editing()&&!$('choiceSheet')?.open&&!$('calendarDialog')?.open){importUI.closeEdit();return}
 if($('photoViewer').open){$('closePhotoViewer').click();return}
 if($('calendarDialog')?.open){calendars.close();return}
 if($('choiceSheet')?.open){dropdowns.close();return}
 if($('editorPhotoMenu').open){attachments.closeMenu();return}
 if($('amountKeypadDialog').open){amountKeypad.dismiss();return}
 if($('receiptDialog').open){receiptScanner.close();return}
 if($('editor').open){if(!working)$('editor').close();return}
 if($('transactionDetail').open){$('transactionDetail').close();return}
 if(document.querySelector('.tx-menu:not([hidden])')){closeHistoryMenus(null,true);return}
 if(page==='categories'){const picker=document.querySelector('.subcategory-icon-picker[aria-expanded="true"]');if(picker){picker.click();return}}
 if(page==='categories'&&!$('categoryIconGrid').hidden){openIconPicker(false);return}
 if(page==='categories'&&editingCategory){if(!working)resetCategoryForm();return}
 if(page==='history'&&!$('historyFilterPanel').hidden){setHistoryFilter(false);return}
 if(page==='history'&&!$('historySearchPanel').hidden){setHistorySearch(false,true);return}
 if(page==='dashboard'&&!$('dashboardFilterPanel').hidden){if(!$('categoryExclusionPanel').hidden){setCategoryExclusionOpen(false,true);return}setDashboardFilter(false,true);return}
 if(page==='categoryDetail'){$('backToDashboard').click();return}
 if(page==='trendOverview'){$('backFromTrend').click();return}
 if(['categories','settingsTheme','settingsUsers','settingsSync','settingsImport','settingsExport'].includes(page)){go('settings');return}
 if(page!=='dashboard'){go('dashboard');return}
 if(working||saveJob||attachments.pending())toast('Tunggu proses penyimpanan atau upload foto selesai sebelum keluar.',true)
}
const backNavigation=createBackNavigation({needsBack:backNeeded,backOne});
$('busy').classList.add('launching');
restoreSession().finally(()=>$('busy').classList.remove('launching'));
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

