import {dispatch} from '../worker.mjs';
import {initRegistry} from './registry.mjs';
import {initMembers,owner,findMember} from '../members.mjs';
import {activateStage,synchronizeStage,stageMeta} from '../staging.mjs';
import {createSqlAdapter} from './sql-adapter.mjs';
import {inspectExisting} from './existing-sheet.mjs';
import {provisionResources} from './provision.mjs';
import {failure,seal,unseal,tokenRequest,requireIdentity,DRIVE_SCOPE,decodeIdentity} from './security.mjs';
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}});
const INTERVAL=3600000;
const privateIdentity='x-catkeu-internal-identity';
const allowedPaths=new Set(['/api/transactions','/api/categories','/api/subcategories','/api/users','/api/migrate','/api/staging/activate','/api/staging/sync','/api/staging/resolve','/api/import','/api/receipts','/api/attachments','/api/attachments/status','/api/attachments/file']);
export class WorkspaceTenant{
 constructor(state,env){this.state=state;this.storage=state.storage;this.env=env;this.db=createSqlAdapter(this.storage);this.tail=Promise.resolve()}
 async serialize(fn){const result=this.tail.then(fn);this.tail=result.catch(()=>{});return result}
 fetch(req){return this.serialize(async()=>{try{return await this.handle(req)}catch(e){return json({error:e.status?e.message:'Workspace sementara tidak tersedia.'},e.status>=400&&e.status<600?e.status:503)}})}
 async config(){return this.storage.get('workspace-config')}
 async saveToken(id,t,existing){
  if(!t?.access_token||!Number.isFinite(Number(t.expires_in))||!String(t.scope||'').split(' ').includes(DRIVE_SCOPE))throw failure(403,'Izin Drive belum diberikan.');
  const refresh=t.refresh_token||existing?.refresh_token;
  if(!refresh)throw failure(403,'Izin akses offline belum diberikan. Hubungkan kembali.');
  await this.storage.put('owner-tokens',await seal(this.env,{refresh_token:refresh,access_token:t.access_token,expires:Date.now()+Number(t.expires_in)*1000},'workspace:'+id));
 }
 async ownerToken(c){
  const stored=await this.storage.get('owner-tokens');
  if(!stored)throw failure(401,'Pemilik perlu menghubungkan Google Drive.');
  const credentials=await unseal(this.env,stored,'workspace:'+c.id);
  if(credentials.expires>Date.now()+60000)return credentials.access_token;
  const t=await tokenRequest(this.env,{grant_type:'refresh_token',refresh_token:credentials.refresh_token});
  const next={refresh_token:t.refresh_token||credentials.refresh_token,access_token:t.access_token,expires:Date.now()+Number(t.expires_in)*1000};
  await this.storage.put('owner-tokens',await seal(this.env,next,'workspace:'+c.id));return next.access_token;
 }
 tenantEnv(c,auth){
  // Explicit allowlist: no production DB, service account, spreadsheet, folder,
  // or credentials can accidentally fall through from the gateway environment.
  return {DB:this.db,APP_ORIGIN:this.env.APP_ORIGIN,GOOGLE_CLIENT_ID:this.env.GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET:this.env.GOOGLE_CLIENT_SECRET,
   OWNER_EMAIL:c.owner.email,WORKSPACE_OWNER_NAME:c.owner.name,SPREADSHEET_ID:c.spreadsheetId,GOOGLE_DRIVE_FOLDER_ID:c.folderId,
   WORKSPACE_TOKEN:()=>this.ownerToken(c),WORKSPACE_AUTH:()=>auth};
 }
 async schedule(){if(await this.storage.getAlarm()===null)await this.storage.setAlarm(Date.now()+INTERVAL)}
 async alarm(){return this.serialize(async()=>{try{const c=await this.config();if(c?.ready)await synchronizeStage(this.tenantEnv(c,null))}finally{if((await this.config())?.ready)await this.storage.setAlarm(Date.now()+INTERVAL)}})}
 // The registry is authoritative even after the tenant's SQL/KV are wiped.
 // A stale setup request cannot resurrect a deleted workspace.
 async assertSetupAllowed(id,subject){
  const db=await initRegistry(this.env);
  if(!await db.prepare("SELECT id FROM workspace_registry WHERE id=? AND owner_sub=? AND NOT EXISTS(SELECT 1 FROM workspace_closing WHERE workspace_id=workspace_registry.id)").bind(id,subject).first())throw failure(409,'Workspace tidak tersedia.');
 }
 async purge(req){
  const {id,attempt,identity:raw}=await req.json(),who=requireIdentity(raw);
  const db=await initRegistry(this.env);
  const locked=await db.prepare("SELECT w.id FROM workspace_registry w JOIN workspace_closing c ON c.workspace_id=w.id WHERE w.id=? AND w.owner_sub=? AND c.attempt=?").bind(id,who.sub,attempt).first();
  if(!locked)throw failure(403,'Penghapusan tidak diotorisasi.');
  const c=await this.config();
  if(c&&(c.id!==id||c.owner.sub!==who.sub))throw failure(403,'Pemilik workspace tidak cocok.');
  const exists=async table=>!!await this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
  const blocked=message=>json({blocked:true,error:message},409);
  if(await exists('catkeu_stage_rows')&&await this.db.prepare("SELECT id FROM catkeu_stage_rows WHERE state!='synced' LIMIT 1").first())return blocked('Masih ada transaksi belum sinkron atau konflik. Selesaikan di pengaturan sinkronisasi.');
  if(await exists('catkeu_attachments')&&await this.db.prepare("SELECT id FROM catkeu_attachments WHERE state='pending' LIMIT 1").first())return blocked('Masih ada lampiran yang belum selesai diunggah. Selesaikan atau batalkan unggahan.');
  if(await exists('catkeu_receipt_links')){
   const missing=await exists('catkeu_attachments')?await this.db.prepare("SELECT l.photo_id FROM catkeu_receipt_links l LEFT JOIN catkeu_attachments a ON a.id=l.photo_id AND a.state='ready' WHERE a.id IS NULL LIMIT 1").first():await this.db.prepare("SELECT photo_id FROM catkeu_receipt_links LIMIT 1").first();
   if(missing)return blocked('Lampiran nota belum selesai. Selesaikan atau batalkan lampiran.');
  }
  // No Google mutation: files remain with their owner. Registry lock survives
  // a failed response so retries can finish cleanup without enabling access.
  await this.storage.deleteAlarm();
  await this.storage.deleteAll();
  return json({purged:true});
 }
 async setup(req,prepareOnly=false){
  const {workspace,identity:raw,tokens}=await req.json(),identity=requireIdentity(raw);
  if(!workspace?.id||workspace.owner_sub!==identity.sub||typeof workspace.name!=='string')throw failure(403,'Pemilik workspace tidak valid.');
  await this.assertSetupAllowed(workspace.id,identity.sub);
  let c=await this.config();
  if(c&&(c.id!==workspace.id||c.owner.sub!==identity.sub))throw failure(403,'Workspace tidak cocok.');
  if(!c){c={id:workspace.id,name:workspace.name,owner:identity,source:workspace.source||'new',ready:false};await this.storage.put('workspace-config',c)}
  let old;try{const encrypted=await this.storage.get('owner-tokens');if(encrypted)old=await unseal(this.env,encrypted,'workspace:'+c.id)}catch{}
  if((c.source||'new')!==(workspace.source||'new'))throw failure(409,'Pilihan spreadsheet sudah terkunci.');
  await this.saveToken(c.id,tokens,old);
  if(prepareOnly){if(c.source!=='existing')throw failure(409,'Workspace tidak dalam persiapan.');return json({ok:true})}
  return this.finish(c);
 }
 async finish(c,fingerprint){
  const resources=await provisionResources({storage:this.storage,workspace:c,token:await this.ownerToken(c),env:this.env,fingerprint});
  c={...c,...resources};
  if(!c.ready){
   const env=this.tenantEnv(c,null);
   await initMembers(env);
   await activateStage(env);
   c.ready=true;
   await this.storage.put('workspace-config',c);
  }
  await this.schedule();return json({spreadsheetId:c.spreadsheetId,folderId:c.folderId});
 }
 async membership(c,identity){
  const env=this.tenantEnv(c,null);
  if(c.owner.sub===identity.sub)return owner(env);
  if(c.owner.email===identity.email)return null; // recycled email must not inherit owner permission
  const member=await findMember(env,identity.email);
  if(!member||member.role!=='member')return null;
  await this.db.prepare('CREATE TABLE IF NOT EXISTS workspace_member_subjects (email TEXT PRIMARY KEY, subject TEXT NOT NULL)').run();
  await this.db.prepare('INSERT OR IGNORE INTO workspace_member_subjects (email,subject) VALUES (?,?)').bind(identity.email,identity.sub).run();
  const pinned=await this.db.prepare('SELECT subject FROM workspace_member_subjects WHERE email=?').bind(identity.email).first();
  return pinned?.subject===identity.sub?member:null;
 }
 async handle(req){
  const url=new URL(req.url);
  if(url.hostname==='workspace.internal'&&url.pathname==='/purge'&&req.method==='POST')return this.purge(req);
  if(url.hostname==='workspace.internal'&&url.pathname==='/provision'&&req.method==='POST')return this.setup(req);
  if(url.hostname==='workspace.internal'&&url.pathname==='/prepare-existing'&&req.method==='POST')return this.setup(req,true);
  const c=await this.config();
  if(url.hostname==='workspace.internal'&&['/picker-config','/validate-sheet','/attach-sheet'].includes(url.pathname)&&req.method==='POST'){
   const body=await req.json(),who=requireIdentity(body.identity);
   if(!c||c.source!=='existing'||c.owner.sub!==who.sub||c.owner.email!==who.email)throw failure(403,'Pemilik workspace tidak valid.');
   await this.assertSetupAllowed(c.id,who.sub);
   if(url.pathname==='/picker-config')return json({accessToken:await this.ownerToken(c)});
   if(c.spreadsheetId&&c.spreadsheetId!==body.id)throw failure(409,'Spreadsheet telah dikunci.');
   if(url.pathname==='/validate-sheet')return json(await inspectExisting({id:body.id,workspace:c,token:await this.ownerToken(c),env:this.env}));
   if(c.ready)return json({spreadsheetId:c.spreadsheetId,folderId:c.folderId});
   const plan=await inspectExisting({id:body.id,workspace:c,token:await this.ownerToken(c),env:this.env});
   if(plan.fingerprint!==body.fingerprint)throw failure(409,'Spreadsheet berubah. Periksa ulang.');
   const next={...c,spreadsheetId:body.id};await this.storage.put('workspace-config',next);
   return this.finish(next,body.fingerprint);
  }
  if(!c?.ready)throw failure(409,'Workspace belum selesai disiapkan.');
  const raw=req.headers.get(privateIdentity);if(!raw)throw failure(401,'Identitas diperlukan.');
  const identity=requireIdentity(decodeIdentity(raw)),user=await this.membership(c,identity);
  if(!user)throw failure(403,'Akses workspace ditolak.');
  if(url.hostname==='workspace.internal'&&url.pathname==='/membership')return json({role:user.role,name:c.name});
  if(url.origin!==this.env.APP_ORIGIN||!allowedPaths.has(url.pathname))throw failure(404,'Rute tidak ditemukan.');
  const env=this.tenantEnv(c,{id:identity.sub,user,multi:true});
  // A ready registry entry must never fall back to direct spreadsheet writes.
  if(!await stageMeta(env))throw failure(503,'Ledger workspace belum tersedia.');
  await this.schedule();
  return dispatch(req,env);
 }
}
