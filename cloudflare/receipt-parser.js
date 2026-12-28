import {validDate} from './model.js';
// Conservative OCR heuristics; every detected field is editable and never auto-saved.
export function receiptMoney(value){
 let s=String(value??'').trim().replace(/^Rp\.?\s*/i,'').replace(/\s+/g,'');
 if(!/^\d+(?:[.,]\d{3})*(?:[.,]00)?$/.test(s))return null;
 if(/[.,]00$/.test(s))s=s.slice(0,-3);
 s=s.replace(/[.,]/g,'');const n=Number(s);
 return Number.isSafeInteger(n)&&n>0&&n<=1000000000?n:null;
}
function dateIn(text){
 for(const m of text.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/g)){
  const [,d,mo,y]=m,iso=(y.length===2?'20'+y:y)+'-'+mo.padStart(2,'0')+'-'+d.padStart(2,'0');if(validDate(iso))return iso;
 }
 for(const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)){if(validDate(m[0]))return m[0];}
 return '';
}
const exclude=/\b(sub\s*total|total|jumlah|grand\s*total|bayar|tunai|cash|kembali|change|diskon|discount|pajak|ppn|tax|member|kasir|no[.:]?\s*nota|kode|tanggal|jam|alamat|telp|debit|kredit|qris|harga|qty|item|terima\s*kasih)\b/i;
export function parseReceipt(raw){
 const lines=String(raw??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,400);
 const merchant=lines.slice(0,6).find(l=>/[a-zA-Z]{3}/.test(l)&&!exclude.test(l)&&!dateIn(l)&&!/^\d/.test(l))?.slice(0,120)||'';
 const date=dateIn(lines.join('\n'));let total=null,rank=0;
 const items=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i],tail=line.match(/(?:^|[\s:=])(?:Rp\.?\s*)?(\d[\d.,]*)\s*$/i);
  // Some thermal receipts print the total label and value on separate lines.
  const label=line.replace(/[:=\s]+$/,'');
  const totalLabel=/(?:^|\b)(?:grand\s*t[o0]tal|net\s*total|t[o0]tal\s*(?:belanja|bayar|pembayaran|tagihan|akhir|rp)?|jumlah\s*bayar|amount\s*due)\s*$/i;
  if(totalLabel.test(label)&&!/(sub\s*total|diskon|pajak|item|qty)/i.test(label)&&/^(?:Rp\.?\s*)?\d[\d.,]*$/i.test(lines[i+1]||'')){
   const amount=receiptMoney(lines[i+1]),priority=/grand|bayar|due|pembayaran/i.test(label)?3:2;
   if(amount&&priority>=rank){total=amount;rank=priority;i++;continue}
  }
  const spaced=line.match(/(?:^|[\s:=])(?:Rp\.?\s*)?(\d{1,3}(?:\s+\d{3})+)\s*$/i);
  if(spaced){const prefix=line.slice(0,spaced.index).trim().replace(/[:=\s]+$/,'');
   if(totalLabel.test(prefix)&&!/(sub\s*total|diskon|pajak|item|qty)/i.test(prefix)){
    const amount=receiptMoney(spaced[1]),priority=/grand|bayar|due|pembayaran/i.test(prefix)?3:2;
    if(amount&&priority>=rank){total=amount;rank=priority;continue;}
   }
  }
  if(!tail)continue;const amount=receiptMoney(tail[1]);if(!amount)continue;
  let name=line.slice(0,tail.index).trim().replace(/[:=\s]+$/,'');
  if(totalLabel.test(name)&&!/(sub\s*total|diskon|pajak|item|qty)/i.test(name)){
   const priority=/grand|bayar|due|pembayaran/i.test(name)?3:2;if(priority>=rank){total=amount;rank=priority;}continue;
  }
  if(/^\d+(?:[.,]\d+)?\s*[xX×@]\s*(?:@\s*)?(?:Rp\.?\s*)?\d[\d.,]*$/i.test(name)){
   const previous=lines[i-1]||'';if(!exclude.test(previous)&&!dateIn(previous)&&/[a-zA-Z]{3}/.test(previous)&&!/(?:\d[\d.,]*)$/.test(previous))name=previous;
  }
  if(!name||exclude.test(name)||dateIn(line)||!/[a-zA-Z]{2}/.test(name)||i===0||/^\d{5,}\s/.test(name)&&name.length<9)continue;
  if(items.length<50)items.push({name:name.slice(0,140),amount});
 }
 return {merchant,date,total,items,totalRank:rank};
}
export function suggestReceiptCategory(name,categories){
 const text=String(name).toLowerCase();
 const rules=[[/sabun|shampoo|sampo|deterjen|pembersih|tisu|detergent|pasta gigi/,'Kebutuhan Rumah Tangga'],[/beras|telur|susu|daging|sayur|buah|minyak|tepung|gula/,'Belanja Dapur'],[/roti|snack|coklat|biskuit|kopi|es krim/,'Makanan Ringan'],[/indomaret|alfamart|supermarket|belanja bulanan/,'Belanja Bulanan'],[/bensin|pertalite|pertamax|solar/,'Transportasi'],[/parkir/,'Parkir'],[/obat|apotek|vitamin/,'Kesehatan']];
 for(const [pattern,cat] of rules)if(pattern.test(text)){const found=categories.find(c=>c.toLowerCase()===cat.toLowerCase());if(found)return found;}
 return '';
}

// Rank entire OCR readings, not isolated guessed digits. Conflicting totals are
// surfaced to the user instead of silently selecting an amount.
export function chooseReceiptReading(readings){
 const candidates=readings.filter(r=>r?.text?.trim()).map(r=>{
  const parsed=parseReceipt(r.text),confidence=Number.isFinite(r.confidence)?r.confidence:0;
  const sum=parsed.items.reduce((a,b)=>a+b.amount,0);
  const score=confidence*.35+(parsed.total?45+parsed.totalRank*5:0)+(parsed.date?9:0)+(parsed.merchant?4:0)+Math.min(18,parsed.items.length*3)+(parsed.total&&sum===parsed.total?12:0);
  return {...r,parsed,confidence,score};
 });
 candidates.sort((a,b)=>b.score-a.score);
 const best=candidates[0]||{text:'',parsed:parseReceipt(''),confidence:0,score:0};
 const amounts=[...new Set(candidates.filter(c=>c.parsed.total).map(c=>c.parsed.total))];
 return {...best,amounts,conflict:amounts.length>1};
}
export function strongReceiptReading(reading){
 const p=reading.parsed;
 return !!p.total&&reading.confidence>=82&&!!p.date&&p.items.length>0&&!reading.conflict;
}
