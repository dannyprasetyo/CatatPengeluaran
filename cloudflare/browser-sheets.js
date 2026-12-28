import {parseRows} from './model.js';
export async function requestApi(path,{method='GET',body,keepalive=false}={}){
 let response;
 try{response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',keepalive,headers:{...(body!==undefined?{'content-type':'application/json'}:{}),accept:'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})})}
 catch{throw new Error('Koneksi terputus. Periksa internet sebelum mencoba kembali.')}
 const data=await response.json().catch(()=>({}));
 if(!response.ok){const err=new Error(data.error||'Server belum dapat dihubungi ('+response.status+').');err.status=response.status;throw err}
 return data
}
export class BrowserSheets{
 async read(){return this.apply(await requestApi('./api/transactions'))}
 apply(data){if(!Array.isArray(data.rows)||!data.meta)throw new Error('Respons server tidak valid.');if(!Array.isArray(data.categories)||!data.categories.every(x=>typeof x==='string'))throw new Error('Referensi kategori belum tersedia. Muat ulang aplikasi.');this.categories=data.categories;this.categoryIcons=Array.isArray(data.categoryIcons)?data.categoryIcons:[];this.subcategories=Array.isArray(data.subcategories)?data.subcategories:[];this.meta=data.meta;this.me=data.me||{name:"Danny",role:"admin"};this.multiuser=!!data.multiuser;this.canActivate=!!data.canActivate;this.users=data.users||[];this.staging=data.staging||{active:false};this.identities=data.identities||[];return data.rows}
 async changeCategory(name,method,icon,newName){const data=await requestApi('./api/categories',{method,body:{name,...(icon===undefined?{}:{icon}),...(newName===undefined?{}:{newName})}});if(!Array.isArray(data.categories))throw new Error('Respons referensi tidak valid.');this.categories=data.categories;this.categoryIcons=Array.isArray(data.categoryIcons)?data.categoryIcons:[];this.categoryRename=data.rename||null;if(method==='DELETE')this.subcategories=(this.subcategories||[]).filter(r=>r.category!==name);return data.categories}
 async changeSubcategory(category,name,method,newName,icon){const data=await requestApi('./api/subcategories',{method,body:{category,name,...(newName===undefined?{}:{newName}),...(icon===undefined?{}:{icon})}});if(!Array.isArray(data.subcategories))throw new Error('Respons subkategori tidak valid.');this.subcategories=data.subcategories;return data}
 add(values,id){return requestApi('./api/transactions',{method:'POST',keepalive:!!this.staging?.active,body:{values:values.slice(0,6),...(values.length>6?{subcategory:values[6]}:{}),...(id?{id}:{}),compact:!!this.staging?.active}})}
 edit(t,values){return requestApi('./api/transactions',{method:'PATCH',keepalive:!!this.staging?.active,body:{target:{row:t.row,raw:t.raw,id:t.id,rev:t.rev},values:values.slice(0,6),...(values.length>6?{subcategory:values[6]}:{}),compact:!!this.staging?.active}})}
 remove(t){return requestApi('./api/transactions',{method:'DELETE',keepalive:!!this.staging?.active,body:{target:{row:t.row,raw:t.raw,id:t.id,rev:t.rev},compact:!!this.staging?.active}})}
}

// Merge exactly the row confirmed by D1. Stable sequence preserves sort order after deletes.
export function applyCommittedChange(items,change){
 if(!change||typeof change.id!=='string'||!Number.isSafeInteger(change.seq)||change.seq<1||!Number.isSafeInteger(change.rev)||change.rev<1||!['pending','synced','conflict'].includes(change.state))throw new Error('Konfirmasi transaksi belum valid.');
 const previous=items.find(t=>t.id===change.id);
 if(previous&&previous.rev>change.rev)throw new Error('Versi konfirmasi telah berubah.');
 const next=items.filter(t=>t.id!==change.id);
 if(change.data!==null){
  if(!Array.isArray(change.data)||![7,8].includes(change.data.length))throw new Error('Data transaksi belum valid.');
  const p=parseRows([change.data],change.seq+10,7);
  if(p.items.length!==1)throw new Error('Data transaksi belum valid.');
  next.push({...p.items[0],id:change.id,seq:change.seq,rev:change.rev,state:change.state});
 }
 next.sort((a,b)=>b.date.localeCompare(a.date)||b.row-a.row);
 return {items:next,pendingDelta:Number(change.state==='pending')-Number(previous?.state==='pending')};
}
