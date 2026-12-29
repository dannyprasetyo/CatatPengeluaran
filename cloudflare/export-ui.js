import {today,MONTHS,rangeFor,rupiah} from './model.js';
import {buildReport,exportFilename,creatorName} from './export-model.js';
const $=id=>document.getElementById(id);
let engine;
function script(src,key){
 if(globalThis[key])return Promise.resolve(globalThis[key]);
 return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL(src,import.meta.url).href;s.onload=()=>globalThis[key]?resolve(globalThis[key]):reject(Error('Pembaca PDF belum tersedia.'));s.onerror=()=>{s.remove();reject(Error('Mesin export PDF gagal dimuat. Periksa koneksi.'));};document.head.append(s);});
}
async function loadEngine(){
 if(!engine)engine=(async()=>{const [PDFLib,fontkit,regular,bold,logo]=await Promise.all([script('./export-libs/pdf-lib.min.js','PDFLib'),script('./export-libs/fontkit.umd.min.js','fontkit'),...['./export-libs/noto-sans-latin-400-normal.woff','./export-libs/noto-sans-latin-700-normal.woff','./icons/catkeu-192.png'].map(async path=>{const r=await fetch(new URL(path,import.meta.url));if(!r.ok)throw Error('Aset PDF gagal dimuat.');return r.arrayBuffer()})]);return {PDFLib,fontkit,regular,bold,logo};})().catch(e=>{engine=null;throw e});return engine;
}
export function createExportUI({context,categoryLabel,subcategoryLabel,syncPickers,toast}){
 let report=null,generation=0,exporting=false,initialized=false;
 const period=$('exportPeriod'),user=$('exportUser'),category=$('exportCategory'),sub=$('exportSubcategory'),month=$('exportMonth'),year=$('exportYear'),start=$('exportStart'),end=$('exportEnd'),button=$('exportDownload');
 const opts=(s,entries,preferred=s.value)=>{s.replaceChildren(...entries.map(([v,label])=>new Option(label,v)));s.value=entries.some(e=>e[0]===preferred)?preferred:entries[0][0];};
 const filters=()=>({period:period.value,user:user.value,category:category.value,subcategory:sub.value,year:year.value,month:month.value,start:start.value,end:end.value});
 function render(){
  const c=context();report=buildReport(c.items,filters(),today());$('exportMonthField').hidden=period.value!=='pickMonth';$('exportYearField').hidden=!['pickMonth','pickYear'].includes(period.value);$('exportDateFields').hidden=period.value!=='custom';
  $('exportPreviewTotal').textContent=rupiah(report.total);$('exportPreviewCount').textContent=report.rows.length+' transaksi'+(report.valid?' · '+report.users.length+' pengguna':'');$('exportPreviewPeriod').textContent=report.valid?report.periodLabel:'Rentang tanggal tidak valid.';$('exportPreviewUsers').replaceChildren();
  if(report.valid)for(const g of report.users){const row=document.createElement('div');row.className='stage-row';const name=document.createElement('span'),amount=document.createElement('strong');name.textContent=g.name+' · '+g.count+' transaksi';amount.textContent=rupiah(g.total);row.append(name,amount);$('exportPreviewUsers').append(row);}
  $('exportWarning').hidden=!c.skipped;$('exportWarning').textContent=(c.skipped||0)+' baris sumber tidak valid dan tidak termasuk laporan.';
  button.disabled=exporting||!report.valid||!report.rows.length||!c.ready||c.working;syncPickers();
 }
 function updateSubs(){const c=context(),cat=category.value,subs=[...new Set([...c.subcategories.filter(s=>!cat||s.category===cat).map(s=>s.name),...c.items.filter(t=>(!cat||t.category===cat)&&t.subcategory).map(t=>t.subcategory)])].sort((a,b)=>a.localeCompare(b,'id'));opts(sub,[['','Semua subkategori'],...subs.map(s=>[s,subcategoryLabel(cat,s)])]);$('exportSubcategoryField').hidden=!subs.length;}
 function refresh(){
  const c=context(),now=today(),y=now.slice(0,4);if(!c.ready)return;
  if(!initialized){period.value='month';month.value=now.slice(5,7);const r=rangeFor('month',now);start.value=r.start;end.value=r.end;initialized=true;}
  const names=[...new Set([c.me?.name,...c.users.map(u=>u.name),...c.items.map(creatorName)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
  opts(user,[['all','Semua pengguna'],...names.map(n=>['name:'+n,n])],user.value||'all');
  const cats=[...new Set([...c.categories,...c.items.map(t=>t.category)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));opts(category,[['','Semua kategori'],...cats.map(n=>[n,categoryLabel(n)])]);updateSubs();
  opts(month,MONTHS.map((m,i)=>[String(i+1).padStart(2,'0'),m]),month.value||now.slice(5,7));
  const years=[...new Set([y,...c.items.map(t=>t.date.slice(0,4)),year.value].filter(Boolean))].sort((a,b)=>Number(b)-Number(a));opts(year,years.map(v=>[v,v]),year.value||y);render();
 }
 for(const s of [period,user,sub,month,year,start,end])s.addEventListener('change',render);
 category.addEventListener('change',()=>{updateSubs();render()});
 button.onclick=async()=>{
  const c=context();if(exporting||!c.ready||c.working||!report?.valid||!report.rows.length)return;
  if(c.unsaved){toast('Selesaikan konfirmasi penyimpanan transaksi sebelum export.',true);return;}
  const snapshot=report,v=++generation;exporting=true;button.textContent='Menyiapkan PDF…';button.disabled=true;
  try{const [resources,{generateExportPDF}]=await Promise.all([loadEngine(),import('./export-pdf.js')]);const bytes=await generateExportPDF(snapshot,resources);if(generation!==v||!context().ready)return;
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=exportFilename(snapshot);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);toast('PDF siap diunduh.');
  }catch(e){if(generation===v)toast(e.message||'Export PDF gagal.',true)}finally{if(generation===v){exporting=false;button.textContent='Unduh PDF';render();}}
 };
 function reset(){generation++;initialized=false;exporting=false;report=null;user.replaceChildren();category.replaceChildren();sub.replaceChildren();year.replaceChildren();$('exportPreviewUsers').replaceChildren();$('exportPreviewTotal').textContent='Rp 0';$('exportPreviewCount').textContent='';$('exportPreviewPeriod').textContent='';button.textContent='Unduh PDF';button.disabled=true;}
 return {open:refresh,refresh,reset,pending:()=>exporting};
}
