import {dateFrom,amountFrom,validDate,rowValues} from './model.js';
import {suggestReceiptCategory} from './receipt-parser.js';
const normalize=s=>String(s??'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={date:['tanggal','date','transactiondate','tgl'],detail:['detail','deskripsi','description','keterangan','catatan','note','notes','uraian','nama','transaksi'],amount:['nominal','amount','jumlah','total','pengeluaran','expense','debit','debet','outflow'],category:['kategori','category'],subcategory:['subkategori','subcategory'],account:['rekening','account','wallet','akun'],type:['jenis','type','tipe','transactiontype']};
export const MAX_ROWS=2000;
export function importDate(v){
 if(v instanceof Date)return Number.isNaN(v.getTime())?'':dateFrom(v.toISOString().slice(0,10));
 return dateFrom(v)||(/^\d{4,5}$/.test(String(v))?dateFrom(Number(v)):'');
}
export function importAmount(v){
 if(typeof v==='number')return Number.isSafeInteger(v)&&v>0?v:0;
 const s=String(v??'').trim().replace(/^Rp\.?\s*/i,'').replace(/\s/g,'');
 // Decimal fractions are not silently rounded. Indonesian thousands and US thousands are supported.
 let n=amountFrom(s);if(/^\d{1,3}(,\d{3})+(?:\.00)?$/.test(s))n=Number(s.replace(/,/g,''));
 if(!Number.isSafeInteger(n)&&/^\d+(?:,\d{3})*\.00$/.test(s))n=Number(s.replace(/,/g,''));
 return Number.isSafeInteger(n)&&n>0?n:0;
}
export function suggestCategory(row,categories,subs){
 const match=(list,value)=>list.find(n=>normalize(n)===normalize(value))||'';
 let category=match(categories,row.category),subcategory='';
 if(!category&&!row.category){
  const rules=[[/kas kantor|paguyuban|tali kasih|jajan kantor/i,'Kantor'],[/iuran ronda|kirim paket|ongkos kirim|jne/i,'Kebutuhan Rumah Tangga'],[/chatime|mixue|batagor|es degan/i,'Makanan Ringan'],[/\b(gbk|aeon|pgc|kokas)\b/i,'Parkir']];
  category=rules.map(([r,c])=>r.test(row.detail)?match(categories,c):'').find(Boolean)||suggestReceiptCategory(row.detail,categories);
  if(!category){const candidates=subs.filter(s=>s.name&&normalize(row.detail).includes(normalize(s.name))&&categories.includes(s.category));if(candidates.length===1)category=candidates[0].category;}
 }
 const names=subs.filter(s=>s.category===category).map(s=>s.name);
 subcategory=match(names,row.subcategory);
 if(!subcategory&&!row.subcategory){const found=names.filter(n=>normalize(n)&&normalize(row.detail).includes(normalize(n)));if(found.length===1)subcategory=found[0];else if(/bensin|pertalite|pertamax|solar/i.test(row.detail))subcategory=match(names,'Bensin');}
 return {category,subcategory,unknown:!!row.category&&!category||!!row.subcategory&&!subcategory};
}
export function parseCSV(text){
 const delim=[';',',','\t'].map(d=>[d,Math.max(...text.split(/\r?\n/).slice(0,20).map(l=>l.split(d).length))]).sort((a,b)=>b[1]-a[1])[0][0];
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(!quoted&&c===delim){row.push(cell);cell='';}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}
 if(quoted)throw Error('CSV memiliki kutipan yang belum ditutup.');if(cell||row.length)rows.push([...row,cell]);return rows;
}
export function parseTable(rows,source='File'){
 const header=rows.findIndex(r=>{const n=r.map(normalize);return aliases.date.some(a=>n.includes(a))&&aliases.amount.some(a=>n.includes(a))&&aliases.detail.some(a=>n.includes(a));});
 if(header<0)return {rows:[],unread:[source+': kolom Tanggal, Deskripsi/Detail, dan Nominal/Pengeluaran tidak ditemukan.']};
 const names=rows[header].map(normalize),idx=Object.fromEntries(Object.entries(aliases).map(([k,a])=>[k,(k==='amount'&&names.includes('pengeluaran')?names.indexOf('pengeluaran'):names.findIndex(n=>a.includes(n)))]));
 const out=[],unread=[];
 for(let i=header+1;i<rows.length;i++){const cells=rows[i],get=k=>cells[idx[k]]??'',raw=cells.map(v=>String(v??'')).join(' | ');if(!cells.some(v=>v!==null&&v!==undefined&&v!==''))continue;
 const type=String(get('type')).trim();if(/^(income|pemasukan|pendapatan|transfer masuk|credit|kredit)$/i.test(type)){unread.push(source+' baris '+(i+1)+': bukan pengeluaran — '+raw);continue;}
 const detail=String(get('detail')).trim(),date=importDate(get('date')),amount=importAmount(get('amount'));
 if(names.includes('pengeluaran')&&/^\s*(?:Rp\.?\s*)?0(?:[.,]0+)?\s*$/i.test(String(get('amount')))){unread.push(source+' baris '+(i+1)+': bukan pengeluaran — '+raw);continue;}
 if(!date&&!amount&&/^(total|subtotal|saldo|balance|jumlah)/i.test(String(cells.find(v=>v!==''&&v!=null)))){unread.push(source+' baris '+(i+1)+': ringkasan — '+raw);continue;}
 out.push({date,detail,amount,category:String(get('category')),subcategory:String(get('subcategory')),account:String(get('account')),source:source+' · baris '+(i+1),raw,review:!!type&&!/^(expense|pengeluaran|debit|debet|outflow)$/i.test(type)});
 if(out.length>MAX_ROWS)throw Error('Maksimal '+MAX_ROWS+' transaksi per import. Pecah file terlebih dahulu.');
 }return {rows:out,unread};
}
// Keep every ambiguous line visible; never turn totals or balances into expenses automatically.
export function parsePDFLines(lines,source='PDF'){
 const rows=[],unread=[];let date='';
 for(const raw of lines.map(x=>x.trim()).filter(Boolean)){
  const m=raw.match(/^(\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}|\d{1,2}\s+[A-Za-z]+\s+\d{4})(?:\s+|$)/);
  const d=m?importDate(m[1]):'';if(d)date=d;
  let content=m&&d?raw.slice(m[0].length).trim():raw;
  if(!content&&d)continue;
  if(/\b(total|subtotal|saldo|balance|pemasukan|pendapatan|income|laba|rugi|jumlah)\b/i.test(content)){unread.push(source+': '+raw);continue;}
  const tail=content.match(/(?:^|\s)((?:Rp\.?\s*)?\d[\d.,]*)\s*$/i);
  const amount=tail&&(content.match(/Rp\.?/gi)||[]).length<=1?importAmount(tail[1]):0,detail=tail?content.slice(0,tail.index).trim():content;
  if(date&&amount&&detail){rows.push({date,detail,amount,category:'',subcategory:'',account:'',source,raw,review:true});}
  else unread.push(source+': '+raw);
  if(rows.length>MAX_ROWS)throw Error('Maksimal '+MAX_ROWS+' transaksi per import.');
 }
 return {rows,unread};
}
export function importKey(r,creator){return JSON.stringify([r.date,normalize(r.detail),Number(r.amount),creator]);}
export function validImport(r,categories,subs){try{rowValues(r);return categories.includes(r.category)&&(!r.subcategory||subs.some(s=>s.category===r.category&&s.name===r.subcategory));}catch{return false;}}

// CrediBook profit/loss exports: use the actual Pengeluaran column, not the
// sales or profit column. Wrapped descriptions are assigned to their row.
export function parseReportPage(items,prior,source='PDF'){
 const tokens=items.filter(i=>i.str?.trim()).map(i=>({s:i.str.trim(),x:i.transform[4],y:i.transform[5],w:i.width||0}));
 const header=tokens.find(t=>normalize(t.s)==='pengeluaran'),dateHead=tokens.find(t=>normalize(t.s)==='tanggal'),descHead=tokens.find(t=>normalize(t.s)==='deskripsi'),customer=tokens.find(t=>normalize(t.s)==='namapelanggan'),sales=tokens.find(t=>normalize(t.s)==='penjualan'),profit=tokens.find(t=>normalize(t.s)==='keuntungan');
 const layout=header&&dateHead&&descHead&&customer&&sales&&profit?{date:dateHead.x,desc:descHead.x,customer:customer.x,left:(sales.x+sales.w/2+header.x+header.w/2)/2,right:(header.x+header.w/2+profit.x+profit.w/2)/2}:prior;
 if(!layout)return null;
 const anchors=tokens.filter(t=>Math.abs(t.x-layout.date)<12&&validDate(t.s)).sort((a,b)=>b.y-a.y);
 const rows=[],unread=[],used=new Set();
 for(let i=0;i<anchors.length;i++){
  const a=anchors[i],top=i?(anchors[i-1].y+a.y)/2:a.y+22,bottom=i+1<anchors.length?(anchors[i+1].y+a.y)/2:a.y-22;
  const desc=tokens.filter(t=>t.x>=layout.desc-3&&t.x<layout.customer-4&&t.y<=top&&t.y>bottom&&t!==a).sort((a,b)=>b.y-a.y||a.x-b.x);
  const amt=tokens.filter(t=>Math.abs(t.y-a.y)<4&&t.x+t.w/2>=layout.left&&t.x+t.w/2<layout.right);
  desc.forEach(t=>used.add(t));used.add(a);
  const detail=desc.map(t=>t.s).join(' '),raw=[a.s,detail,...amt.map(t=>t.s)].join(' | '),amount=amt.length===1?importAmount(amt[0].s):0;
  if(amt.length===1&&/^Rp\s*0(?:,00)?$/i.test(amt[0].s)){unread.push(source+': bukan pengeluaran — '+raw);continue;}
  if(!amount||!detail){unread.push(source+': baris perlu diperiksa — '+raw);continue;}
  rows.push({date:a.s,detail,amount,category:'',subcategory:'',account:'',source,raw,review:true});
 }
 for(const t of tokens){if(!used.has(t)&&Math.abs(t.x-layout.desc)<5&&!/^(Deskripsi)$/i.test(t.s)&&!anchors.some(a=>Math.abs(a.y-t.y)<22))unread.push(source+': potongan deskripsi — '+t.s);}
 if(!anchors.length)unread.push(source+': tidak ada tanggal transaksi yang terbaca.');
 return {layout,rows,unread};
}
