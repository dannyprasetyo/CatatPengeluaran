import {readImport} from './import-files.js';
import {suggestCategory,validImport,importKey,importAmount,MAX_ROWS} from './import-parser.js';
import {rowValues,rupiah,humanDate,validDate} from './model.js';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
export function createImportUI({context,categoryLabel,subcategoryLabel,enhanceSelect,syncPickers,save,toast}){
 let rows=[],unread=[],fileName='',generation=0,reading=false,saving=false,retry=null,editing=null,collapsed=new Set(),seen=new Set(),counts=new Map();
 const creator=$('importCreator'),list=$('importGroups'),dialog=$('importEditDialog');
 const valid=r=>validImport(r,context().categories,context().subs);
 function messages(text,error=false){$('importStatus').textContent=text;$('importStatus').classList.toggle('import-error',error);}
 function open(){
  const c=context(),previous=creator.value;const users=c.me?.role==='admin'?[...new Set([c.me.name,...c.users.filter(u=>u.active===1||u.active===true).map(u=>u.name)])]:[c.me?.name||''];
  creator.replaceChildren(...users.map(n=>new Option(n,n)));creator.value=users.includes(previous)?previous:users[0];creator.disabled=users.length===1||!!retry;syncPickers();
  $('importUnavailable').hidden=!!c.ready;$('importContent').hidden=!c.ready;if(c.ready&&rows.length){reindex();render();}
 }
 function reindex(){seen=new Set(context().items.filter(t=>t.createdBy===creator.value).map(t=>importKey(t,creator.value)));counts=new Map();for(const r of rows){const k=importKey(r,creator.value);counts.set(k,(counts.get(k)||0)+1);}}
 function duplicate(r){const k=importKey(r,creator.value);return seen.has(k)||(counts.get(k)||0)>1;}
 function selected(){return rows.filter(r=>r.selected&&valid(r));}
 function summary(){const chosen=selected();$('importTotal').textContent=rupiah(chosen.reduce((s,r)=>s+r.amount,0));$('importCount').textContent=chosen.length+' dari '+rows.length+' transaksi · '+rows.filter(r=>!valid(r)).length+' perlu dilengkapi';$('importSubmit').disabled=saving||(!retry&&!chosen.length);$('importSubmit').textContent=retry?'Coba konfirmasi import lagi':'Import '+chosen.length+' transaksi';}
 function checkbox(label,checked,fn,disabled=false){const e=el('input');e.type='checkbox';e.checked=checked;e.disabled=disabled;e.setAttribute('aria-label',label);e.onchange=()=>fn(e.checked);return e;}
 function render(){
  $('importPreview').hidden=!fileName;$('importFileName').textContent=fileName;$('importUnread').hidden=!unread.length;$('importUnreadCount').textContent=unread.length+' baris tidak diimport / perlu diperiksa';$('importUnreadText').textContent=unread.join('\n');
  const groups=new Map();for(const r of rows){const k=r.category||'';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
  list.replaceChildren();
  for(const [cat,group] of groups){
   const panel=el('div','panel import-group'),header=el('div','import-group-head'),eligible=group.filter(r=>valid(r)&&!duplicate(r)),check=checkbox('Pilih transaksi '+(cat||'tanpa kategori'),eligible.length>0&&eligible.every(r=>r.selected),v=>{if(v&&eligible.some(r=>r.review)&&!confirm('Pilih semua data valid dalam kategori ini, termasuk hasil baca yang perlu diperiksa?')){render();return;}for(const r of group){if(!v||eligible.includes(r))r.selected=v;}render();},!!retry||!eligible.length);check.indeterminate=group.some(r=>r.selected)&&!group.every(r=>r.selected);
   const toggle=el('button','import-group-toggle'),title=el('strong','',cat?categoryLabel(cat):'⚠️ Perlu kategori'),sub=el('small','muted',group.length+' transaksi · '+rupiah(group.reduce((s,r)=>s+r.amount,0))),arrow=el('span','muted',collapsed.has(cat)?'›':'⌄');const copy=el('span','import-group-copy');copy.append(title,sub);toggle.append(copy,arrow);toggle.setAttribute('aria-expanded',String(!collapsed.has(cat)));toggle.onclick=()=>{collapsed.has(cat)?collapsed.delete(cat):collapsed.add(cat);render()};header.append(check,toggle);panel.append(header);
   if(!collapsed.has(cat))for(const r of group){
    const line=el('div','import-row'),cb=checkbox('Pilih '+(r.detail||'transaksi'),r.selected,v=>{r.selected=v;render();},!!retry||!valid(r));
    const edit=el('button','import-row-edit'),meta=el('span','import-row-meta'),name=el('strong','',r.detail||'Tanpa deskripsi'),date=el('small','muted',validDate(r.date)?humanDate(r.date):'Tanggal belum valid');
    meta.append(name,date);if(r.subcategory)meta.append(el('small','muted',subcategoryLabel(r.category,r.subcategory)));if(!valid(r)||duplicate(r)||r.review)meta.append(el('small','import-error',[!valid(r)?'Lengkapi data':'',duplicate(r)?'Kemungkinan duplikat':'',r.review?'Periksa hasil baca':''].filter(Boolean).join(' · ')));
    const amount=el('strong','import-amount',r.amount?rupiah(r.amount):'—');edit.append(meta,amount,el('span','muted','›'));edit.disabled=!!retry;edit.onclick=()=>editRow(r);line.append(cb,edit);panel.append(line);
   }
   list.append(panel);
  }
  $('importSelectAll').disabled=!!retry;$('importClearSelection').disabled=!!retry;$('importAddRow').disabled=!!retry||rows.length>=MAX_ROWS;$('importDiscard').disabled=saving||!!retry;$('importFile').disabled=reading||saving||!!retry;creator.disabled=!!retry||creator.options.length===1;summary();syncPickers();
 }
 function reset(){generation++;reading=false;saving=false;retry=null;rows=[];unread=[];fileName='';collapsed.clear();editing=null;if(dialog.open)dialog.close();$('importFile').value='';$('importFile').disabled=false;$('importPreview').hidden=true;list.replaceChildren();messages('Pilih file PDF, Excel (.xlsx), atau CSV. Tidak ada data disimpan sebelum konfirmasi.');}
 $('importFile').onchange=async()=>{const file=$('importFile').files?.[0];if(!file||saving||retry)return;const v=++generation;reading=true;rows=[];unread=[];fileName='';$('importPreview').hidden=true;$('importFile').disabled=true;messages('Membaca file…');
  try{const result=await readImport(file,m=>{if(v===generation)messages(m)},()=>v!==generation);if(v!==generation)return;fileName=file.name;unread=result.unread;const c=context();rows=result.rows.map(r=>{let suggestion=suggestCategory(r,c.categories,c.subs);
 const matches=c.items.filter(t=>t.detail.trim().toLowerCase()===r.detail.trim().toLowerCase()&&c.categories.includes(t.category)&&(!t.subcategory||c.subs.some(s=>s.category===t.category&&s.name===t.subcategory)));
 const choices=[...new Set(matches.map(t=>JSON.stringify([t.category,t.subcategory||''])))];
 if(!r.category&&!suggestion.category&&choices.length===1){const [category,subcategory]=JSON.parse(choices[0]);suggestion={category,subcategory,unknown:false};}
 return {...r,...suggestion,review:r.review||suggestion.unknown||!r.category,selected:false,id:crypto.randomUUID()}});reindex();for(const r of rows)r.selected=valid(r)&&!duplicate(r)&&!r.review;messages(rows.length?'Periksa data. Centang transaksi yang ingin disimpan.':'Tidak ada transaksi terdeteksi. Lihat baris sumber atau tambahkan manual.',!rows.length);collapsed.clear();if(rows.length>80)for(const r of rows)collapsed.add(r.category||'');render();}
  catch(e){if(v===generation)messages(e.message||'File tidak bisa dibaca.',true);}finally{if(v===generation){reading=false;$('importFile').disabled=false;$('importFile').value='';}}
 };
 creator.onchange=()=>{reindex();for(const r of rows)if(duplicate(r))r.selected=false;render();};
 $('importSelectAll').onclick=()=>{if(rows.some(r=>valid(r)&&!duplicate(r)&&r.review)&&!confirm('Pilih semua transaksi valid, termasuk hasil baca yang perlu diperiksa? Transaksi duplikat tetap tidak dipilih.'))return;for(const r of rows)r.selected=valid(r)&&!duplicate(r);render();};
 $('importClearSelection').onclick=()=>{for(const r of rows)r.selected=false;render();};
 $('importDiscard').onclick=()=>{if(!retry&&confirm('Buang preview import? Belum ada transaksi yang disimpan.'))reset();};
 $('importAddRow').onclick=()=>{if(rows.length>=MAX_ROWS)return;editRow({id:crypto.randomUUID(),date:'',detail:'',amount:0,category:'',subcategory:'',account:'',source:'Manual',raw:'',review:true,selected:false});};
 const cat=$('importEditCategory'),sub=$('importEditSubcategory');
 function subOptions(value=''){sub.replaceChildren(new Option('Tanpa subkategori',''),...context().subs.filter(s=>s.category===cat.value).map(s=>new Option(subcategoryLabel(s.category,s.name),s.name)));sub.value=value;syncPickers();}
 cat.onchange=()=>subOptions();
 function editRow(r){editing=r;$('importEditDate').value=r.date;$('importEditDetail').value=r.detail;$('importEditAmount').value=r.amount||'';$('importEditAccount').value=r.account;cat.replaceChildren(new Option('Pilih kategori',''),...context().categories.map(c=>new Option(categoryLabel(c),c)));cat.value=r.category;subOptions(r.subcategory);$('importEditSource').textContent=[r.source,r.raw].filter(Boolean).join(' · ');$('importEditError').textContent='';dialog.showModal();syncPickers();}
 $('closeImportEdit').onclick=()=>dialog.close();$('importEditForm').onsubmit=e=>{e.preventDefault();if(!editing)return;const next={...editing,date:$('importEditDate').value,detail:$('importEditDetail').value.trim(),amount:importAmount($('importEditAmount').value),account:$('importEditAccount').value.trim(),category:cat.value,subcategory:sub.value,review:false};if(!valid(next)){$('importEditError').textContent='Lengkapi tanggal, deskripsi, kategori dan nominal Rupiah positif.';return;}Object.assign(editing,next);if(!rows.includes(editing))rows.push(editing);reindex();editing.selected=!duplicate(editing);dialog.close();editing=null;render();};
 $('importSubmit').onclick=async()=>{if(saving||reading)return;reindex();const chosen=selected();if(!retry){if(!chosen.length)return;if(!confirm('Simpan '+chosen.length+' transaksi atas nama '+creator.value+'? Data akan masuk D1 lalu disinkronkan ke Google Sheets.'+(chosen.some(duplicate)?' Termasuk '+chosen.filter(duplicate).length+' kemungkinan duplikat.':'')))return;retry={id:crypto.randomUUID(),creator:creator.value,rows:chosen.map(r=>({id:r.id,values:rowValues(r),subcategory:r.subcategory||''}))};}
  const job=retry,v=generation;saving=true;render();messages('Menyimpan transaksi…');
  try{const r=await save(job);if(v!==generation)return;if(r.id!==job.id||r.count!==job.rows.length||!r.ok)throw Error('Konfirmasi import belum sesuai. Coba lagi dengan draft yang sama.');reset();messages(r.count+' transaksi tersimpan di D1. Sinkronisasi Google Sheets otomatis.');toast(r.count+' transaksi berhasil diimport.');}
  catch(e){if(v!==generation)return;if(e.status&&[400,403,413].includes(e.status)){retry=null;messages(e.message,true);}else messages('Import belum terkonfirmasi. Jangan upload ulang. Tekan Coba konfirmasi import lagi. '+e.message,true);}
  finally{if(v===generation){saving=false;if(fileName)render();}}
 };
 for(const [id,title] of [['importCreator','Pengguna'],['importEditCategory','Kategori'],['importEditSubcategory','Subkategori']])enhanceSelect($(id),title);
 return {open,reset,pending:()=>saving||!!retry,editing:()=>dialog.open,closeEdit:()=>dialog.close()};
}
