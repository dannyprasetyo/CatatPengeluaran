const DAY=86400000;
export const MONTHS=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
export const HEADERS=['Tanggal','Kategori','Detail','Nominal','Rekening','Bulan'];
export const rupiah=n=>'Rp '+new Intl.NumberFormat('id-ID',{maximumFractionDigits:0}).format(n);
export function today(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts();return [p.find(x=>x.type==='year').value,p.find(x=>x.type==='month').value,p.find(x=>x.type==='day').value].join('-')}
export const iso=d=>d.toISOString().slice(0,10);
export const dt=s=>new Date(s+'T00:00:00Z');
export const plus=(s,n)=>iso(new Date(dt(s).getTime()+n*DAY));
export const countDays=(a,b)=>Math.max(0,Math.round((dt(b)-dt(a))/DAY)+1);
export function validDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(dt(s))&&iso(dt(s))===s&&s>='1900-01-01'&&s<='9999-12-31'}
export const serial=s=>Math.round((dt(s)-Date.UTC(1899,11,30))/DAY);
export function dateFrom(v){if(typeof v==='number'&&Number.isFinite(v)){const d=new Date(Date.UTC(1899,11,30)+Math.floor(v)*DAY);if(!isNaN(d)){const s=iso(d);if(validDate(s))return s}}if(typeof v!=='string')return '';let s=v.trim();if(validDate(s))return s;let m=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);if(m){s=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');return validDate(s)?s:''}m=s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);if(m){const idx=MONTHS.findIndex(x=>x.toLowerCase()===m[2].toLowerCase());s=m[3]+'-'+String(idx+1).padStart(2,'0')+'-'+m[1].padStart(2,'0');return validDate(s)?s:''}return ''}
export const monthLabel=s=>MONTHS[Number(s.slice(5,7))-1]+' '+s.slice(0,4);
export const humanDate=s=>Number(s.slice(8))+' '+monthLabel(s);
export function amountFrom(v){if(typeof v==='number')return v;if(typeof v!=='string')return NaN;const s=v.trim().replace(/^Rp\s*/i,'');if(!/^\d+(?:\.\d{3})*(?:,\d+)?$/.test(s))return NaN;return Number(s.replace(/\./g,'').replace(',','.'))}
export function parseRows(rows,start=11,width=6){let items=[],skipped=0;rows.forEach((r,i)=>{if(!r.some(v=>v!==''&&v!=null))return;const date=dateFrom(r[0]),amount=amountFrom(r[3]);if(!date||!Number.isFinite(amount)||amount<0){skipped++;return}items.push({row:start+i,raw:Array.from({length:width>=7&&r.length>=8?8:width},(_,j)=>r[j]??''),date,category:String(r[1]||'Tanpa kategori'),detail:String(r[2]??''),amount,account:String(r[4]??''),oldMonth:String(r[5]??''),createdBy:width>=7?String(r[6]||'Tidak diketahui'):'Danny',subcategory:width>=7?String(r[7]??''):''})});return {items:items.sort((a,b)=>b.date.localeCompare(a.date)||b.row-a.row),skipped}}
export function rangeFor(kind,now=today(),customStart='',customEnd='',items=[]){let start,end;const d=dt(now),y=d.getUTCFullYear(),m=d.getUTCMonth();switch(kind){case'today':start=end=now;break;case'week':start=plus(now,-((d.getUTCDay()+6)%7));end=plus(start,6);break;case'year':start=y+'-01-01';end=y+'-12-31';break;case'custom':start=customStart;end=customEnd;break;case'all':start=items.length?items.map(x=>x.date).sort()[0]:now;end=items.length?items.map(x=>x.date).sort().at(-1):now;break;default:start=iso(new Date(Date.UTC(y,m,1)));end=iso(new Date(Date.UTC(y,m+1,0)))}return {start,end,valid:validDate(start)&&validDate(end)&&start<=end}}
export function inRange(items,r){return r.valid?items.filter(t=>t.date>=r.start&&t.date<=r.end):[]}
export const sum=items=>items.reduce((a,b)=>a+b.amount,0);
export function groupBy(items,key){const out=new Map();for(const t of items){const k=key(t);out.set(k,(out.get(k)||0)+t.amount)}return Array.from(out,([name,value])=>({name,value})).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name))}
export function trend(items,range){
 if(!range.valid)return [];
 const isMonth=countDays(range.start,range.end)>45;
 const grouped=groupBy(inRange(items,range),t=>isMonth?t.date.slice(0,7):t.date);
 const map=new Map(grouped.map(g=>[g.name,g.value]));let results=[];
 if(isMonth){
  let d=dt(range.start.slice(0,7)+'-01');
  while(iso(d)<=range.end&&results.length<1200){
   const monthStart=iso(d),key=monthStart.slice(0,7);
   const monthEnd=iso(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)));
   results.push({name:monthLabel(monthStart),value:map.get(key)||0,start:monthStart<range.start?range.start:monthStart,end:monthEnd>range.end?range.end:monthEnd});
   d=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1));
  }
 }else for(let s=range.start;s<=range.end;s=plus(s,1))results.push({name:humanDate(s),value:map.get(s)||0,start:s,end:s});
 return results
}
export function comparableRange(kind,range,now=today()){if(!range.valid||kind==='all')return null;let effective=range.end>now&&range.start<=now?now:range.end;const length=countDays(range.start,effective);let start,end;if(kind==='month'||kind==='year'){const d=dt(range.start);start=iso(new Date(Date.UTC(d.getUTCFullYear()-(kind==='year'?1:0),d.getUTCMonth()-(kind==='month'?1:0),1)));const max=kind==='year'?start.slice(0,4)+'-12-31':iso(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),0)));end=length?plus(start,length-1):start;if(end>max)end=max}else{start=plus(range.start,-length);end=plus(range.start,-1)}return {start,end,valid:true,currentEnd:effective}}
export function rowValues(input){const date=input.date,category=String(input.category??'').trim(),detail=String(input.detail??'').trim(),account=String(input.account??'').trim(),amount=Number(input.amount);if(!detail)throw new Error('Deskripsi wajib diisi.');if(!validDate(date)||!category||category.length>100||detail.length>500||account.length>100||!Number.isSafeInteger(amount)||amount<=0)throw new Error('Periksa tanggal, kategori dan nominal (Rupiah bulat lebih dari nol).');return [serial(date),category,detail,amount,account,monthLabel(date)]}
export function sameRow(a,b,width=6){return Array.from({length:width},(_,i)=>a[i]??'').every((v,i)=>v===(b[i]??''))}
