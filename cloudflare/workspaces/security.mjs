const enc=new TextEncoder(),dec=new TextDecoder();
export const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export const encodeIdentity=identity=>b64(enc.encode(JSON.stringify(identity)));
export const decodeIdentity=value=>JSON.parse(dec.decode(unb64(value)));
export const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
export const digest=async s=>b64(await crypto.subtle.digest('SHA-256',enc.encode(s)));
export const failure=(status,message)=>Object.assign(new Error(message),{status});
export const requireIdentity=identity=>{
 if(identity?.email_verified!==true||typeof identity.sub!=='string'||!/^[\w-]{1,255}$/.test(identity.sub)||typeof identity.email!=='string'||!/^\S+@\S+\.\S+$/.test(identity.email)||identity.email.length>254)throw failure(401,'Identitas Google tidak valid.');
 return {sub:identity.sub,email:identity.email.toLowerCase(),email_verified:true,name:String(identity.name||identity.email.split('@')[0]).trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,80)||'Pemilik'};
};
async function encryptionKey(env){
 const bytes=unb64(env.WORKSPACE_ENCRYPTION_KEY||'');if(bytes.length!==32)throw failure(503,'Kunci workspace belum dikonfigurasi.');
 return crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);
}
export async function seal(env,value,aad){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad)},await encryptionKey(env),enc.encode(JSON.stringify(value)));
 return b64(iv)+'.'+b64(data);
}
export async function unseal(env,value,aad){
 const [iv,data]=value.split('.');
 return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:enc.encode(aad)},await encryptionKey(env),unb64(data))));
}
export const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.file';
export async function tokenRequest(env,params,fetcher=fetch){
 const res=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,...params})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok||!data.access_token||!Number.isFinite(Number(data.expires_in))||Number(data.expires_in)<=0)throw failure(res.status===400?401:502,'Google tidak mengonfirmasi izin. Silakan hubungkan ulang.');
 return data;
}
export async function userInfo(token,fetcher=fetch){
 const r=await fetcher('https://openidconnect.googleapis.com/v1/userinfo',{headers:{authorization:'Bearer '+token}});
 if(!r.ok)throw failure(401,'Identitas Google tidak dapat diverifikasi.');
 return requireIdentity(await r.json());
}
