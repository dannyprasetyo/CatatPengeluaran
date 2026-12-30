// Separate identity and Google Sheets credentials; never return service-account secrets.
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const encode=x=>b64(enc.encode(JSON.stringify(x)));
export const owner=env=>({email:env.OWNER_EMAIL.trim().toLowerCase(),name:env.WORKSPACE_OWNER_NAME||'Danny',role:'admin',active:1});
const initialized=new WeakSet();
export async function initMembers(env){
 if(initialized.has(env.DB))return;
 await env.DB.batch([
   env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_members (email TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, active INTEGER NOT NULL)'),
   env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_identity (id TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL)'),
   env.DB.prepare('CREATE TABLE IF NOT EXISTS catkeu_multiuser (id INTEGER PRIMARY KEY)')
  ]);initialized.add(env.DB);
}
export async function enabled(env){
 if(!env.GOOGLE_SERVICE_ACCOUNT_JSON)return false;
 await initMembers(env);return !!await env.DB.prepare('SELECT id FROM catkeu_multiuser WHERE id=1').first();
}
export async function findMember(env,email){
 if(email===owner(env).email)return owner(env);
 const u=await env.DB.prepare('SELECT email,name,active FROM catkeu_members WHERE email=?').bind(email).first();
 return u&&u.active===1?{...u,role:'member'}:null;
}
export async function members(env){
 const {results}=await env.DB.prepare('SELECT email,name,active FROM catkeu_members ORDER BY name').all();
 return [owner(env),...results.map(u=>({...u,role:'member'}))];
}
let cached;
export async function serviceToken(env){
 if(typeof env.WORKSPACE_TOKEN==='function')return env.WORKSPACE_TOKEN();
 const secret=env.GOOGLE_SERVICE_ACCOUNT_JSON;
 if(!secret)throw new Error('Service account belum dikonfigurasi.');
 if(cached?.secret===secret&&cached.expires>Date.now()+60000)return cached.token;
 const account=JSON.parse(secret);
 if(account.type!=='service_account'||typeof account.client_email!=='string'||typeof account.private_key!=='string')throw new Error('Format service account tidak valid.');
 const pem=account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
 const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const now=Math.floor(Date.now()/1000),url='https://oauth2.googleapis.com/token';
 const claims=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:account.client_email,scope:'https://www.googleapis.com/auth/spreadsheets',aud:url,iat:now,exp:now+3600});
 const assertion=claims+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(claims)));
 const r=await fetch(url,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
 const data=await r.json();
 if(!r.ok||!data.access_token||!Number.isFinite(Number(data.expires_in)))throw new Error('Google menolak kredensial service account.');
 cached={secret,token:data.access_token,expires:Date.now()+Number(data.expires_in)*1000};return cached.token;
}
