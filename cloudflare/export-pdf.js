import {humanDate,rupiah} from './model.js';
import {creatorName} from './export-model.js';
const W=595.28,H=841.89,L=38,R=W-L,BW=R-L,BOTTOM=790;
export async function generateExportPDF(report,{PDFLib,fontkit,regular,bold,logo}){
 if(!report.valid||!report.rows.length)throw Error('Tidak ada transaksi untuk diexport.');
 const {PDFDocument,rgb}=PDFLib,doc=await PDFDocument.create();doc.registerFontkit(fontkit);
 const fonts={body:await doc.embedFont(regular,{subset:true}),bold:await doc.embedFont(bold,{subset:true})};
 const icon=await doc.embedPng(logo);
 const colors={ink:'#173B3D',muted:'#557374',teal:'#007B73',dark:'#075B60',line:'#DAE7E4',soft:'#EFF8F6',gray:'#F7FAF9',header:'#E0F0ED',white:'#FFFFFF',light:'#D1F7EF',bar:'#27A99A'};
 const color=v=>{const h=colors[v]||v;return rgb(parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255)};
 const glyphs=new Set(fonts.body.getCharacterSet());let replaced=false;
 function sanitize(value){return Array.from(String(value??'').replace(/\s+/g,' ').trim()).map(c=>{if(glyphs.has(c.codePointAt(0)))return c;replaced=true;return '?'}).join('');}
 let page,y=0;
 const box=(x,top,w,h,c)=>page.drawRectangle({x,y:H-top-h,width:w,height:h,color:color(c)});
 const rule=(top,x=L,end=R)=>page.drawLine({start:{x,y:H-top},end:{x:end,y:H-top},thickness:.6,color:color('line')});
 const measure=(t,size,font='body')=>fonts[font].widthOfTextAtSize(t,size);
 const txt=(x,top,value,{size=9,fill='ink',font='body',right=false,max=Infinity}={})=>{const s=sanitize(value);let n=size;while(measure(s,n,font)>max&&n>5)n-=.25;const px=right?x-measure(s,n,font):x;page.drawText(s,{x:px,y:H-top,font:fonts[font],size:n,color:color(fill)});};
 function wrap(value,width,size=8.5,font='body'){
  const str=sanitize(value)||'-';const lines=[];let line='';
  const add=word=>{if(measure(word,size,font)>width){for(const ch of word){if(line&&measure(line+ch,size,font)>width){lines.push(line);line='';}line+=ch;}return;}const next=line?line+' '+word:word;if(line&&measure(next,size,font)>width){lines.push(line);line=word;}else line=next;};
  str.split(' ').forEach(add);if(line)lines.push(line);return lines;
 }
 function pageHeader(first=false){
  page=doc.addPage([W,H]);page.drawImage(icon,{x:L,y:H-64,width:32,height:32});
  txt(L+42,44,'CatKeu',{size:17,font:'bold'});txt(L+42,59,'Keuangan pribadi',{size:9,fill:'muted'});
  txt(R,43,'LAPORAN PENGELUARAN',{right:true,size:9,font:'bold',fill:'teal'});txt(R,59,'Laporan PDF',{right:true,size:9,fill:'muted'});
  rule(76);y=100;
  txt(L,y,first?'Laporan pengeluaran':'Laporan pengeluaran - lanjutan',{size:first?21:15,font:'bold'});
  y+=17;
  for(const line of wrap('Periode: '+report.periodLabel+' | '+report.userLabel,BW,9.3)){txt(L,y,line,{size:9.3,fill:'muted'});y+=12;}
  if(report.categoryLabel!=='Semua kategori'||report.subcategoryLabel!=='Semua subkategori'){for(const a of wrap('Kategori: '+report.categoryLabel+' | '+report.subcategoryLabel,BW,8.3)){txt(L,y,a,{size:8.3,fill:'muted'});y+=11;}}
  y+=8;
 }
 const metric=(x,label,value,right=false,max=Infinity)=>{txt(x,y+20,label,{right,size:8.5,fill:'light',max});txt(x,y+49,value,{right,size:21,fill:'white',font:'bold',max});};
 pageHeader(true);
 box(L,y,BW,72,'dark');txt(L+15,y+20,'TOTAL PENGELUARAN',{size:8.5,fill:'light',font:'bold'});txt(L+15,y+49,rupiah(report.total),{size:24,fill:'white',font:'bold',max:BW*.54-20});
 metric(L+BW*.59,'Transaksi',String(report.rows.length),false,BW*.18);
 metric(R-15,report.allUsers?'Pengguna':'Hari tercatat',String(report.allUsers?report.users.length:report.days.length),true,BW*.18);
 y+=92;
 function ensure(height,continuation){if(y+height>BOTTOM){pageHeader();if(continuation)continuation();}}
 if(report.allUsers){
  txt(L,y,'Ringkasan per pengguna',{size:13,font:'bold'});y+=12;
  const w=(BW-8)/2;
  for(let i=0;i<report.users.length;i+=2){
   ensure(52,()=>{txt(L,y,'Ringkasan per pengguna - lanjutan',{size:12,font:'bold'});y+=12;});
   for(let j=0;j<2&&i+j<report.users.length;j++){
    const g=report.users[i+j],x=L+j*(w+8);box(x,y,w,46,'soft');
    txt(x+9,y+15,g.name,{font:'bold',size:9.5,max:w*.64-8});txt(x+w-9,y+15,g.count+' transaksi',{right:true,size:8,fill:'muted',max:w*.36-5});
    txt(x+9,y+34,rupiah(g.total),{size:13,font:'bold',fill:'teal',max:w*.68-10});txt(x+w-9,y+34,(report.total?100*g.total/report.total:0).toLocaleString('id-ID',{maximumFractionDigits:1})+'%',{right:true,size:8.5,fill:'muted',max:w*.30});
   }y+=52;
  }y+=8;
 }
 let columns;
 function tableHead(){
  txt(L,y,'Rincian transaksi',{size:13,font:'bold'});txt(R,y,report.rows.length+' transaksi',{right:true,fill:'muted',size:8.5});y+=10;
  box(L,y,BW,24,'header');
  // Optional account/subcategory are included as extra lines in each cell, not omitted.
  columns=report.allUsers?{detail:L+8,cat:L+183,user:L+345,amount:R-8,detailW:167,catW:152,userW:77}:{detail:L+8,cat:L+222,amount:R-8,detailW:206,catW:164};
  const p=columns;txt(p.detail,y+15,'Deskripsi',{size:8.5,fill:'dark',font:'bold'});txt(p.cat,y+15,'Kategori',{size:8.5,fill:'dark',font:'bold'});if(report.allUsers)txt(p.user,y+15,'Dibuat oleh',{size:8.5,fill:'dark',font:'bold'});txt(p.amount,y+15,'Nominal',{right:true,size:8.5,fill:'dark',font:'bold'});y+=30;
 }
 function dayHeader(g,continued=false){box(L,y,BW,23,'soft');txt(L+8,y+15,humanDate(g.name)+(continued?' (lanjutan)':''),{size:8.8,fill:'teal',font:'bold',max:BW*.48});txt(R-8,y+15,'Total harian: '+rupiah(g.total),{right:true,size:8.8,fill:'teal',font:'bold',max:BW*.5});y+=23;}
 ensure(88);tableHead();
 for(const g of report.days){
  ensure(54,tableHead);dayHeader(g);
  for(let i=0;i<g.rows.length;i++){
   const t=g.rows[i],p=columns;
   const desc=wrap(t.detail||'Tanpa catatan',p.detailW);
   const account=t.account?wrap('Rekening: '+t.account,p.detailW,7.4):[];
   const cat=wrap(t.category||'Tanpa kategori',p.catW);
   const sub=t.subcategory?wrap(t.subcategory,p.catW,7.4):[];
   const user=report.allUsers?wrap(creatorName(t),p.userW):[];
   let height=Math.max(22,Math.max(desc.length+account.length,cat.length+sub.length,user.length)*11+8);
   // Existing valid rows are bounded by app validation. Legacy oversized values are
   // split into multiple continuation blocks rather than clipped or dropped.
   const maxLines=40;
   const max=Math.max(desc.length+account.length,cat.length+sub.length,user.length);
   const dLines=[...desc.map(s=>({s,small:false})),...account.map(s=>({s,small:true}))],cLines=[...cat.map(s=>({s,small:false})),...sub.map(s=>({s,small:true}))];
   for(let off=0;off<Math.max(1,max);off+=maxLines){
    const d=dLines.slice(off,off+maxLines),c=cLines.slice(off,off+maxLines),u=user.slice(off,off+maxLines);height=Math.max(22,Math.max(d.length,c.length,u.length)*11+8);
    ensure(height,()=>{tableHead();dayHeader(g,true)});
    if(i%2===1)box(L,y,BW,height,'gray');
    d.forEach((a,k)=>txt(p.detail,y+13+k*11,a.s,{size:a.small?7.4:8.5,fill:a.small?'muted':'ink'}));
    c.forEach((a,k)=>txt(p.cat,y+13+k*11,a.s,{size:a.small?7.4:8.5,fill:'muted'}));
    u.forEach((a,k)=>txt(p.user,y+13+k*11,a,{size:8.3}));
    if(off===0)txt(p.amount,y+13,rupiah(t.amount),{right:true,size:8.7,font:'bold',max:report.allUsers?84:116});
    else txt(p.amount,y+13,'(lanjutan)',{right:true,size:7.2,fill:'muted'});
    y+=height;rule(y,L+8,R-8);
   }
  }y+=5;
 }
 ensure(34);box(L,y,BW,28,'soft');txt(L+9,y+18,'TOTAL KESELURUHAN',{size:10,fill:'dark',font:'bold'});txt(R-9,y+18,rupiah(report.total),{right:true,size:11,fill:'dark',font:'bold',max:BW*.47});y+=45;
 function catHead(){txt(L,y,'Ringkasan per kategori',{size:13,font:'bold'});y+=16;}
 ensure(45);catHead();
 for(const g of report.categories){
  const lines=wrap(g.name,BW*.40,8.5),height=Math.max(19,lines.length*11+5);
  ensure(height,catHead);lines.forEach((s,i)=>txt(L,y+10+i*11,s,{size:8.5}));
  const barX=L+BW*.41,barW=BW*.28;box(barX,y+4,barW,6,'header');box(barX,y+4,report.total?barW*g.total/report.total:0,6,'bar');
  txt(R,y+10,rupiah(g.total),{right:true,size:9,font:'bold',max:BW*.28});y+=height;
 }
 if(replaced){ensure(25);txt(L,y+12,'Karakter di luar font laporan ditampilkan sebagai tanda tanya (?).',{size:7.5,fill:'muted'});}
 const pages=doc.getPages();
 pages.forEach((p,i)=>{page=p;rule(805);txt(L,820,'CatKeu | Laporan pengeluaran',{size:8,fill:'muted'});txt(R,820,'Halaman '+(i+1)+' / '+pages.length,{right:true,size:8,fill:'muted'});});
 doc.setTitle('CatKeu - Laporan Pengeluaran');doc.setAuthor('CatKeu');return doc.save();
}
