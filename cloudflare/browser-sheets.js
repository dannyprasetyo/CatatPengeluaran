export async function requestApi(path,{method='GET',body}={}){
 let response;
 try{response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{...(body!==undefined?{'content-type':'application/json'}:{}),accept:'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})})}
 catch{throw new Error('Koneksi terputus. Periksa internet sebelum mencoba kembali.')}
 const data=await response.json().catch(()=>({}));
 if(!response.ok){const err=new Error(data.error||'Server belum dapat dihubungi ('+response.status+').');err.status=response.status;throw err}
 return data
}
export class BrowserSheets{
 async read(){return this.apply(await requestApi('./api/transactions'))}
 apply(data){if(!Array.isArray(data.rows)||!data.meta)throw new Error('Respons server tidak valid.');if(!Array.isArray(data.categories)||!data.categories.every(x=>typeof x==='string'))throw new Error('Referensi kategori belum tersedia. Muat ulang aplikasi.');this.categories=data.categories;this.categoryIcons=Array.isArray(data.categoryIcons)?data.categoryIcons:[];this.meta=data.meta;this.me=data.me||{name:"Danny",role:"admin"};this.multiuser=!!data.multiuser;this.canActivate=!!data.canActivate;this.users=data.users||[];this.staging=data.staging||{active:false};this.identities=data.identities||[];return data.rows}
 async changeCategory(name,method,icon){const data=await requestApi('./api/categories',{method,body:{name,...(icon===undefined?{}:{icon})}});if(!Array.isArray(data.categories))throw new Error('Respons referensi tidak valid.');this.categories=data.categories;this.categoryIcons=Array.isArray(data.categoryIcons)?data.categoryIcons:[];return data.categories}
 add(values,id){return requestApi('./api/transactions',{method:'POST',body:{values,...(id?{id}:{})}})}
 edit(t,values){return requestApi('./api/transactions',{method:'PATCH',body:{target:{row:t.row,raw:t.raw,id:t.id,rev:t.rev},values}})}
 remove(t){return requestApi('./api/transactions',{method:'DELETE',body:{target:{row:t.row,raw:t.raw,id:t.id,rev:t.rev}}})}
}
