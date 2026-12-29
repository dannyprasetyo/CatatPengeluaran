import {rangeFor,validDate,monthLabel,humanDate,rupiah,sum} from './model.js';
const clean=s=>String(s??'').trim();
export const creatorName=t=>clean(t.createdBy)||'Tidak diketahui';
export function exportRange({period,year,month,start,end},now,items){
 if(period==='pickMonth'||period==='pickYear'){
  const d=year+'-'+(period==='pickMonth'?month:'01')+'-01';if(!validDate(d))return {valid:false};
  return rangeFor(period==='pickMonth'?'month':'year',d);
 }
 return rangeFor(period,now,start,end,items);
}
export function buildReport(items,filters,now){
 const range=exportRange(filters,now,items),user=filters.user||'all';
 if(!range.valid||!validDate(range.start)||!validDate(range.end))return {valid:false,rows:[],total:0,users:[],categories:[],days:[]};
 const rows=items.filter(t=>validDate(t.date)&&Number.isFinite(t.amount)&&t.amount>=0&&t.date>=range.start&&t.date<=range.end&&(user==='all'||creatorName(t)===user.slice(5))&&(!filters.category||t.category===filters.category)&&(!filters.subcategory||t.subcategory===filters.subcategory)).slice().sort((a,b)=>b.date.localeCompare(a.date)||(b.row||0)-(a.row||0));
 const groups=(key)=>{const m=new Map();for(const t of rows){const name=key(t);if(!m.has(name))m.set(name,{name,count:0,total:0,rows:[]});const g=m.get(name);g.count++;g.total+=t.amount;g.rows.push(t);}return [...m.values()]};
 let periodLabel=filters.period==='all'?'Semua waktu ('+humanDate(range.start)+' - '+humanDate(range.end)+')':humanDate(range.start)+' - '+humanDate(range.end);
 return {valid:true,rows,total:sum(rows),users:groups(creatorName).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'id')),categories:groups(t=>t.category||'Tanpa kategori').sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'id')),days:groups(t=>t.date),range,periodLabel,userLabel:user==='all'?'Semua pengguna':user.slice(5),allUsers:user==='all',categoryLabel:filters.category||'Semua kategori',subcategoryLabel:filters.subcategory||'Semua subkategori'};
}
export const exportFilename=report=>'CatKeu_'+(report.allUsers?'Semua_User':report.userLabel.replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,60)||'User')+'_'+report.range.start+'_'+report.range.end+'.pdf';
