import {today,monthLabel,humanDate,rangeFor,inRange,sum,groupBy,trend,comparableRange,countDays,rupiah,parseRows,rowValues,validDate} from './model.js';
import {Sheets,extractId} from './sheets.js';
const DEFAULT_CLIENT_ID='1035714089741-l8cb7178oeh5ql4n1f90dufo6qrni088.apps.googleusercontent.com';
const $=s=>document.getElementById(s);
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
const set=(id,v)=>$(id).textContent=v;
const colors=Array.from({length:8},(_,i)=>'var(--chart-'+(i+1)+')');
const THEME_KEY='catat.theme';
let currentTheme='light';
try{if(localStorage.getItem(THEME_KEY)==='dark')currentTheme='dark'}catch{}
function applyTheme(theme,persist=false){
 currentTheme=theme==='dark'?'dark':'light';
 document.documentElement.dataset.theme=currentTheme;
 document.querySelector('meta[name="theme-color"]').content=currentTheme==='dark'?'#101421':'#f5f7fc';
 $('darkMode')?.setAttribute('aria-checked',String(currentTheme==='dark'));
 if(persist){try{localStorage.setItem(THEME_KEY,currentTheme)}catch{}}
}
applyTheme(currentTheme);
if($('darkMode'))$('darkMode').onclick=()=>applyTheme(currentTheme==='dark'?'light':'dark',true);
window.addEventListener('storage',e=>{if(e.key===THEME_KEY)applyTheme(e.newValue)});

let settings={};try{settings=JSON.parse(localStorage.getItem('catat.settings')||'{}')}catch{}
let api=null, token='', tokenExpires=0, authPending=false, historyMonthKey='', historySelection='', items=[], skipped=0, edit=null, page='dashboard', shown=40, timer, installPrompt, working=false, needsSync=false;
let customCats=[];function restoreCats(){try{customCats=JSON.parse(localStorage.getItem('catat.categories.'+settings.id)||'[]');if(!Array.isArray(customCats))customCats=[]}catch{customCats=[]}}
restoreCats();
const SESSION_KEY='catat.google.session.v1', SCOPE='https://www.googleapis.com/auth/spreadsheets', EXPIRY_MARGIN=30000;
function storedSession(){
 try{const session=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null');
 if(session&&session.client===settings.client&&session.id===settings.id&&typeof session.token==='string'&&session.token&&Number.isFinite(session.expiresAt)&&session.expiresAt>Date.now()+EXPIRY_MARGIN)return session;
 sessionStorage.removeItem(SESSION_KEY);
 }catch{}return null;
}
function clearSession(){try{sessionStorage.removeItem(SESSION_KEY)}catch{}}
function cacheSession(){if(!token||!Number.isFinite(tokenExpires)||tokenExpires<=Date.now()+EXPIRY_MARGIN){clearSession();return}
 try{sessionStorage.setItem(SESSION_KEY,JSON.stringify({client:settings.client,id:settings.id,token,expiresAt:tokenExpires}))}catch{}
}
function hasActiveToken(){return !!token&&(tokenExpires===Infinity||tokenExpires>Date.now()+EXPIRY_MARGIN)}
function expireToken(){token='';tokenExpires=0;clearSession();if(api){set('status','Sesi berakhir');$('status').classList.add('warn')}}
function updateConnectControls(){if($('connectGoogle'))$('connectGoogle').textContent=settings.id?'Hubungkan kembali':'Hubungkan akun Google';if($('switchGoogle'))$('switchGoogle').hidden=!settings.id}
const remembered=()=>{ $('client').value=settings.client||DEFAULT_CLIENT_ID;$('sheet').value=settings.id?'https://docs.google.com/spreadsheets/d/'+settings.id+'/edit':'';updateConnectControls()};remembered();
function toast(msg,error=false){clearTimeout(timer);const box=$('toast');box.textContent=msg;box.className=error?'error':'';box.hidden=false;if($('editor').open){$('formFeedback').textContent=msg;$('formFeedback').hidden=false;$('formFeedback').style.color=error?'var(--feedback-error)':'var(--feedback-success)'}timer=setTimeout(()=>box.hidden=true,6500)}
function busy(value,label='Memuat…'){working=value;$('busy').hidden=!value;set('busyText',label);if($('editor').open&&value){$('formFeedback').textContent=label;$('formFeedback').hidden=false;$('formFeedback').style.color='var(--accent)'}['sync','save','delete','add','disconnect','closeEditor'].forEach(id=>$(id).disabled=value)}
function connected(v){$('connection').hidden=v;$('workspace').hidden=!v;$('nav').hidden=!v;$('add').hidden=!v;$('sync').hidden=!v}
connected(false);
function fail(err){if(err.status===401){expireToken();toast('Sesi Google berakhir. Hubungkan kembali melalui tombol sinkronisasi atau coba tindakan Anda lagi.',true)}else toast(err.message||'Terjadi kesalahan.',true)}
function disconnect(revoke=true){if(revoke&&token&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(token,()=>{});api=null;token='';tokenExpires=0;clearSession();items=[];skipped=0;edit=null;connected(false);updateConnectControls();if($('editor').open)$('editor').close();$('amount').value='';$('detail').value='';$('category').value='';$('account').value='';['latest','historyList','categoriesChart','trend','comparisonBars','categoryList','quickCats','categoryOptions','accountOptions'].forEach(id=>$(id).replaceChildren());set('total','Rp 0');set('topCat','—');set('topAmount','Rp 0');set('dailyAvg','Rp 0');set('compare','—');set('compareDetail','');set('avg','Rp 0');set('count','0');set('days','');set('periodLabel','');set('historyCount','');historyMonthKey='';historySelection='';shown=40;set('connectionInfo','');set('insightPeriod','');$('search').value='';go('dashboard')}
async function connectWithToken(credential,expiresAt,{restoring=false,renewing=false}={}){
 const hadWorkspace=!$('workspace').hidden;
 token=credential;tokenExpires=expiresAt;api=new Sheets(settings.id,token);cacheSession();busy(true,restoring?'Memulihkan sesi Google…':'Membaca spreadsheet…');
 try{await load();connected(true);if(!hadWorkspace)go('dashboard');if(!restoring)toast(renewing?($('editor').open?'Sesi diperbarui. Tekan Simpan atau Hapus kembali.':'Sesi Google diperbarui.'):'Terhubung ke Google Sheets.');return true}
 catch(err){
  if(err.status===401||err.status===403)expireToken();
  if(!hadWorkspace){api=null;connected(false)}
  if(err.status===401)toast('Sesi Google berakhir. Ketuk Hubungkan kembali.',true);
  else toast(err.message||'Koneksi belum dapat dipulihkan. Coba lagi.',true);
  return false;
 }finally{busy(false)}
}
async function restoreSession(){const saved=storedSession();if(!saved)return false;await connectWithToken(saved.token,saved.expiresAt,{restoring:true});return true}
function requestGoogle({force=false,renewing=false}={}){
 if(working||authPending)return;
 const client=renewing?settings.client:$('client').value.trim(),id=renewing?settings.id:extractId($('sheet').value);
 if(!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client||'')||!id){toast('Client ID atau tautan spreadsheet tidak valid.',true);return}
 const same=settings.client===client&&settings.id===id;
 if(!renewing&&!force&&same&&storedSession()){restoreSession();return}
 if(!window.google?.accounts?.oauth2){toast('Login Google belum tersedia. Pastikan jaringan aktif lalu coba lagi.',true);return}
 if(!same||force)clearSession();
 settings={client,id};try{localStorage.setItem('catat.settings',JSON.stringify(settings))}catch{}restoreCats();updateConnectControls();
 const finish=()=>{authPending=false;if($('connectGoogle'))$('connectGoogle').disabled=false;if($('switchGoogle'))$('switchGoogle').disabled=false};
 authPending=true;if($('connectGoogle'))$('connectGoogle').disabled=true;if($('switchGoogle'))$('switchGoogle').disabled=true;
 try{const auth=google.accounts.oauth2.initTokenClient({client_id:client,scope:SCOPE,callback:async r=>{
  finish();
  if(r.error||!r.access_token){toast('Akses Google tidak diberikan.',true);return}
  if(!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE)){toast('Izin Google Sheets diperlukan.',true);return}
  const seconds=Number(r.expires_in),expiresAt=Number.isFinite(seconds)&&seconds>0?Date.now()+seconds*1000:Infinity;
  await connectWithToken(r.access_token,expiresAt,{renewing});
 },error_callback:()=>{finish();toast('Login dibatalkan atau popup diblokir. Coba lagi.',true)}});
 auth.requestAccessToken({prompt:force||!same?'select_account':''})
 }catch(err){finish();fail(err)}
}
$('setup').addEventListener('submit',e=>{e.preventDefault();requestGoogle()});
if($('switchGoogle'))$('switchGoogle').onclick=()=>requestGoogle({force:true});
function ensureWriteSession(){if(needsSync){toast('Tekan Sinkronisasi untuk memastikan data terbaru sebelum mengubah transaksi.',true);return false}if(hasActiveToken())return true;requestGoogle({renewing:true});return false}
async function load(){const raw=await api.read();const p=parseRows(raw);items=p.items;skipped=p.skipped;needsSync=false;refresh();set('connectionInfo',api.meta.title+' • '+api.meta.tableName+' • '+items.length+' transaksi terbaca.');set('status',skipped?skipped+' baris dilewati':'Terhubung');$('status').classList.toggle('warn',!!skipped)}
async function sync(){if(working||authPending)return;if(!hasActiveToken()){requestGoogle({renewing:true});return}if(!api)return;busy(true,'Sinkronisasi…');try{await load();toast(skipped?'Data diperbarui; '+skipped+' baris tidak valid dilewati.':'Data diperbarui.')}catch(err){fail(err)}finally{busy(false)}}
$('sync').onclick=sync;
$('disconnect').onclick=()=>{if(confirm('Putus koneksi Google? Data di spreadsheet tetap aman.')){disconnect();toast('Koneksi diputus.')}};
function go(p){page=p;document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!==p);document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.go===p));if(p==='history')renderHistory();window.scrollTo({top:0,behavior:'instant'})}
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
const cats=()=>Array.from(new Set([...items.map(t=>t.category),...customCats])).filter(Boolean).sort((a,b)=>a.localeCompare(b,'id'));
const accounts=()=>Array.from(new Set(items.map(t=>t.account).filter(Boolean))).sort();
function datalist(id,opts){$(id).replaceChildren(...opts.map(v=>{const x=el('option');x.value=v;return x}))}
function updateCats(){let list=cats();datalist('categoryOptions',list);datalist('accountOptions',accounts());let sel=$('historyCat'), prev=sel.value;sel.replaceChildren(new Option('Semua kategori',''),...list.map(x=>new Option(x,x)));sel.value=list.includes(prev)?prev:'';$('categoryList').replaceChildren(...list.map(x=>{const b=el('span','chip',x);if(customCats.includes(x)&&!items.some(t=>t.category===x)){const del=el('button','text-btn',' ×');del.setAttribute('aria-label','Hapus kategori '+x);del.onclick=()=>{customCats=customCats.filter(c=>c!==x);saveCats();refresh()};b.append(del)}return b}));if(!list.length)$('categoryList').append(el('p','micro','Belum ada kategori.'))}
function saveCats(){try{localStorage.setItem('catat.categories.'+settings.id,JSON.stringify(customCats))}catch{toast('Kategori tidak dapat disimpan ke perangkat ini.',true)}}
$('categoryForm').onsubmit=e=>{e.preventDefault();const c=$('newCategory').value.trim();if(!c)return;if(cats().some(x=>x.toLowerCase()===c.toLowerCase())){toast('Kategori sudah tersedia.');return}customCats.push(c);saveCats();$('newCategory').value='';updateCats();toast('Kategori ditambahkan.')};
function period(){const kind=$('period').value;if(kind==='pickMonth'||kind==='pickYear'){const yr=$('yearChoice').value;if(!/^\d{4}$/.test(yr)||Number(yr)<1900)return {start:'',end:'',valid:false};return rangeFor(kind==='pickMonth'?'month':'year',yr+'-'+$('monthChoice').value+'-01','','',items)}return rangeFor(kind,today(),$('start').value,$('end').value,items)}
function empty(id,msg){$(id).replaceChildren(el('div','empty',msg))}
function closeHistoryMenus(except=null,focus=false){document.querySelectorAll('.tx-options').forEach(w=>{if(w===except)return;const menu=w.querySelector('.tx-menu'),toggle=w.querySelector('.tx-more');if(!menu.hidden){menu.hidden=true;toggle.setAttribute('aria-expanded','false');if(focus)toggle.focus()}})}
document.addEventListener('click',e=>{if(!e.target.closest('.tx-options'))closeHistoryMenus()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeHistoryMenus(null,true)});
function txRow(t,showOptions=false){
 const b=el('button','tx');b.type='button';const icon=el('span','tx-icon',t.category.slice(0,1).toUpperCase()||'•');const desc=el('span','tx-description');desc.append(el('strong','',t.category),el('small','',[humanDate(t.date),t.detail,t.account].filter(Boolean).join(' · ')));b.append(icon,desc,el('span','tx-amount','−'+rupiah(t.amount)));b.onclick=()=>{closeHistoryMenus();openEditor(t)};
 if(!showOptions)return b;
 const wrap=el('div','tx-wrap'),options=el('div','tx-options'),toggle=el('button','tx-more','⋮'),menu=el('div','tx-menu');
 toggle.type='button';toggle.setAttribute('aria-label','Pilihan transaksi '+t.category+' '+humanDate(t.date));toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','tx-menu-'+t.row);menu.id='tx-menu-'+t.row;menu.hidden=true;menu.setAttribute('role','group');menu.setAttribute('aria-label','Tindakan transaksi');
 toggle.onclick=()=>{if(working)return;const open=menu.hidden;closeHistoryMenus();menu.hidden=!open;toggle.setAttribute('aria-expanded',String(open))};
 const editBtn=el('button','tx-option','Edit'),deleteBtn=el('button','tx-option tx-option-danger','Hapus');
 editBtn.type=deleteBtn.type='button';editBtn.onclick=()=>{closeHistoryMenus();openEditor(t)};deleteBtn.onclick=()=>{closeHistoryMenus();deleteTransaction(t)};
 menu.append(editBtn,deleteBtn);options.append(toggle,menu);wrap.append(b,options);return wrap;
}
function transactions(id,list){if(!list.length){empty(id,id==='historyList'?'Belum ada transaksi yang sesuai pada bulan dan tahun ini.':'Belum ada transaksi pada periode ini.');return}$(id).replaceChildren(...list.map(t=>txRow(t,id==='historyList')))}
function donut(groups,total){if(!groups.length||total===0){empty('categoriesChart','Belum ada pengeluaran untuk ditampilkan.');return}const top=groups.length>7?[...groups.slice(0,7),{name:'Lainnya',value:groups.slice(7).reduce((a,b)=>a+b.value,0)}]:groups;let at=0;const slices=top.map((g,i)=>{const from=at;at+=g.value/total*100;return colors[i]+' '+from+'% '+at+'%'});const wrap=el('div','chart-layout'), ring=el('div','donut');ring.style.background='conic-gradient('+slices.join(',')+')';ring.setAttribute('aria-label','Grafik proporsi pengeluaran per kategori');ring.append(el('span','donut-center',groups.length+' kategori'));const legend=el('div','legend');top.forEach((g,i)=>{const l=el('div','legend-row'),dot=el('span','dot');dot.style.background=colors[i];l.append(dot,el('span','legend-name',g.name),el('span','legend-value',Math.round(g.value/total*100)+'%'));l.title=rupiah(g.value);legend.append(l)});wrap.append(ring,legend);$('categoriesChart').replaceChildren(wrap)}
function bars(id,data){if(!data.length){empty(id,'Belum ada data.');return}const max=Math.max(...data.map(x=>x.value),1),list=el('div','bar-list');for(const d of data){const row=el('div','bar-row'),label=el('div','bar-label'),track=el('div','track'),fill=el('div','bar-fill');label.append(el('span','',d.name),el('strong','',rupiah(d.value)));fill.style.width=(d.value/max*100)+'%';track.append(fill);row.append(label,track);list.append(row)}$(id).replaceChildren(list)}
function renderDash(){const r=period(),selected=inRange(items,r),total=sum(selected),groups=groupBy(selected,t=>t.category),now=today(),end=r.end>now&&r.start<=now?now:r.end,days=r.valid?countDays(r.start,end):0;const avg=days?total/days:0;const label=r.valid?humanDate(r.start)+' – '+humanDate(r.end):'Pilih rentang tanggal yang valid';set('periodLabel',label);set('total',rupiah(total));set('count',selected.length);set('avg',rupiah(avg));set('insightPeriod',label);set('topCat',groups[0]?.name||'—');set('topAmount',groups.length?rupiah(groups[0].value):'Rp 0');set('dailyAvg',rupiah(avg));set('days',days+' hari kalender'+(r.end>now&&r.start<=now?' hingga hari ini':''));donut(groups,total);bars('trend',selected.length?trend(selected,r):[]);transactions('latest',selected.slice(0,5));
 const kind=$('period').value;const before=comparableRange(kind==='pickMonth'?'month':kind==='pickYear'?'year':kind,r,now);if(before){const cur=sum(inRange(items,{...r,end:before.currentEnd})),old=sum(inRange(items,before)), diff=cur-old;set('compare',old?((diff/old*100)>0?'+':'')+(diff/old*100).toFixed(1).replace('.',',')+'%':cur?'Belum ada pembanding':'Rp 0');set('compareDetail',humanDate(before.start)+' – '+humanDate(before.end)+' dibandingkan periode terpilih hingga '+humanDate(before.currentEnd)+'.');bars('comparisonBars',[{name:'Periode sebelumnya',value:old},{name:'Periode terpilih',value:cur}])}else{set('compare','—');set('compareDetail','Pilih periode tertentu untuk membandingkan.');$('comparisonBars').replaceChildren()}}
$('period').onchange=()=>{const k=$('period').value;$('custom').hidden=k!=='custom';$('calendarChoice').hidden=k!=='pickMonth'&&k!=='pickYear';$('monthField').hidden=k==='pickYear';renderDash()};$('monthChoice').value=today().slice(5,7);$('yearChoice').value=today().slice(0,4);$('monthChoice').onchange=$('yearChoice').onchange=renderDash;$('start').value=today().slice(0,7)+'-01';$('end').value=today();$('start').onchange=$('end').onchange=renderDash;
function renderHistory(){
 const now=today(),current=now.slice(0,7);
 // Follow a new month only if the selection was still on the previous current month.
 if(!historySelection||(historySelection===historyMonthKey&&historyMonthKey!==current)){historySelection=current;shown=40}
 historyMonthKey=current;
 const monthChoice=$('historyMonthChoice'),yearChoice=$('historyYearChoice');
 const year=historySelection.slice(0,4),month=historySelection.slice(5,7);
 if(monthChoice&&yearChoice){
  const years=[...new Set([current.slice(0,4),year,...items.map(t=>t.date.slice(0,4))])].sort((a,b)=>Number(b)-Number(a));
  if(Array.from(yearChoice.options,o=>o.value).join(',')!==years.join(','))yearChoice.replaceChildren(...years.map(y=>new Option(y,y)));
  yearChoice.value=year;monthChoice.value=month
 }
 const date=historySelection+'-01',r=rangeFor('month',date);
 if($('historyMonth'))set('historyMonth',monthLabel(date));
 const q=$('search').value.trim().toLowerCase(),c=$('historyCat').value;
 const filtered=inRange(items,r).filter(t=>(!c||t.category===c)&&(!q||[t.category,t.detail,t.account,t.date].join(' ').toLowerCase().includes(q)));
 set('historyCount',filtered.length+' transaksi');transactions('historyList',filtered.slice(0,shown));$('more').hidden=filtered.length<=shown
}
function changeHistoryPeriod(){
 const month=$('historyMonthChoice')?.value,year=$('historyYearChoice')?.value;
 if(!validDate(year+'-'+month+'-01'))return;
 historySelection=year+'-'+month;shown=40;renderHistory()
}
['search','historyCat'].forEach(id=>$(id).addEventListener('input',()=>{shown=40;renderHistory()}));
['historyMonthChoice','historyYearChoice'].forEach(id=>$(id)?.addEventListener('change',changeHistoryPeriod));
$('more').onclick=()=>{shown+=40;renderHistory()};
$('clearFilters').onclick=()=>{['search','historyCat'].forEach(id=>$(id).value='');historySelection=today().slice(0,7);shown=40;renderHistory()};
function refresh(){updateCats();renderDash();renderHistory()}
function openEditor(t=null){if(!api||working||authPending)return;edit=t;$('formFeedback').hidden=true;set('editorTitle',t?'Edit transaksi':'Tambah transaksi');$('delete').hidden=!t;$('amount').value=t?new Intl.NumberFormat('id-ID').format(t.amount):'';$('category').value=t?.category||'';$('date').value=t?.date||today();$('account').value=t?.account||'';$('detail').value=t?.detail||'';set('monthPreview','Periode otomatis: '+monthLabel($('date').value));let popular=[...new Set([...items.map(t=>t.category),...customCats])].slice(0,6);$('quickCats').replaceChildren(...popular.map(c=>{const b=el('button','chip',c);b.type='button';b.onclick=()=>{$('category').value=c};return b}));$('editor').showModal();$('amount').focus()}
$('add').onclick=()=>openEditor();$('closeEditor').onclick=()=>{if(!working)$('editor').close()};$('editor').addEventListener('cancel',e=>{if(working)e.preventDefault()});$('date').onchange=()=>set('monthPreview',validDate($('date').value)?'Periode otomatis: '+monthLabel($('date').value):'');
$('amount').addEventListener('input',e=>{const raw=e.target.value.replace(/\./g,'');if(/^\d*$/.test(raw))e.target.value=raw.replace(/\B(?=(\d{3})+(?!\d))/g,'.');else toast('Masukkan angka Rupiah tanpa tanda negatif atau desimal.',true)});
function writeError(e){if(e.status===401){fail(e);return}toast('Belum dapat memastikan penyimpanan: '+e.message+' Periksa spreadsheet / sinkronkan sebelum mengulang.',true)}
async function mutate(action,success){needsSync=true;busy(true,'Menyimpan ke Google Sheets…');try{await action();$('editor').close();edit=null;try{await load();toast(success)}catch(e){toast('Perubahan dikirim, tetapi data terbaru belum dapat diverifikasi. Tekan Sinkronisasi sebelum melanjutkan.',true);if(e.status===401)expireToken()}}catch(e){writeError(e)}finally{busy(false)}}
$('transactionForm').onsubmit=e=>{e.preventDefault();if(working||authPending||!api)return;let values;try{const a=$('amount').value.replace(/\./g,'');if(!/^\d+$/.test(a))throw new Error('Nominal harus angka Rupiah positif.');values=rowValues({amount:Number(a),date:$('date').value,category:$('category').value,account:$('account').value,detail:$('detail').value})}catch(err){toast(err.message,true);return}if(!ensureWriteSession())return;const target=edit;mutate(()=>target?api.edit(target,values):api.add(values),target?'Perubahan disimpan.':'Transaksi tersimpan.')};
function deleteTransaction(t){if(working||authPending||!t||!api)return;if(!ensureWriteSession())return;if(confirm('Hapus transaksi '+t.category+' sebesar '+rupiah(t.amount)+' pada '+humanDate(t.date)+'? Baris transaksi akan dihapus dari tabel Google Sheets.'))mutate(()=>api.remove(t),'Transaksi dihapus.')}
$('delete').onclick=()=>deleteTransaction(edit);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false});$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true}};window.addEventListener('appinstalled',()=>{$('install').hidden=true});
window.addEventListener('offline',()=>{if(api){set('status','Offline');$('status').classList.add('warn')}toast('Tidak ada internet. Penyimpanan membutuhkan koneksi.',true)});window.addEventListener('online',()=>{if(api){set('status',hasActiveToken()?'Perlu sinkronisasi':'Sesi berakhir');$('status').classList.add('warn')}});
function checkCurrentSession(){if(api&&!hasActiveToken())expireToken();if(api&&historyMonthKey!==today().slice(0,7))renderHistory()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkCurrentSession()});window.addEventListener('pageshow',checkCurrentSession);setInterval(()=>{if(!document.hidden)checkCurrentSession()},60000);
restoreSession();
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
