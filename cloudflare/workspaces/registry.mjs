import {protectSheet} from './existing-sheet.mjs';
// Experimental registry. This module is NOT imported by the production Worker.
// Use a dedicated registry DB, never the legacy ledger DB. Identity must be
// obtained server-side from a verified Google OAuth response, not request JSON.
const initialized=new WeakSet();
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(status,message)=>Object.assign(new Error(message),{status});
function verifiedSubject(identity){
 if(identity?.email_verified!==true||typeof identity.sub!=='string'||!/^[0-9A-Za-z_-]{1,255}$/.test(identity.sub)||typeof identity.email!=='string'||!identity.email.includes('@'))throw fail(401,'Identitas Google belum terverifikasi.');
 return identity.sub;
}
function registryDB(env){
 const db=env.WORKSPACE_REGISTRY_DB;
 if(!db||db===env.DB)throw fail(503,'Database registry harus terpisah dari database produksi.');
 return db;
}
export async function initRegistry(env){
 const db=registryDB(env);
 if(initialized.has(db))return db;
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS workspace_registry (id TEXT PRIMARY KEY, owner_sub TEXT NOT NULL UNIQUE, name TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','ready')), spreadsheet_id TEXT UNIQUE, folder_id TEXT UNIQUE, created_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS workspace_closing (workspace_id TEXT PRIMARY KEY, attempt TEXT NOT NULL, started_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS workspace_setup_choices (workspace_id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('new','existing')))"),
  db.prepare("CREATE TABLE IF NOT EXISTS workspace_members (workspace_id TEXT NOT NULL, subject TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','member')), active INTEGER NOT NULL CHECK(active IN (0,1)), PRIMARY KEY(workspace_id,subject), FOREIGN KEY(workspace_id) REFERENCES workspace_registry(id))"),
 ]);
 initialized.add(db);return db;
}
// An existing Danny/Sissy account must be routed to the untouched legacy
// system before a new workspace can be reserved. No legacy migration here.
export async function reserveWorkspace(env,identity,name,{isLegacyMember,source='new'}){
 const sub=verifiedSubject(identity);
 if(typeof isLegacyMember!=='function')throw fail(503,'Pemeriksaan anggota lama belum tersedia.');
 if(await isLegacyMember(identity))throw fail(409,'Akun sudah memiliki akses ke workspace lama.');
 const label=typeof name==='string'?name.trim():'';
 if(!label||label.length>80||/[\x00-\x1f\x7f]/.test(label))throw fail(400,'Nama workspace belum valid.');
 const db=await initRegistry(env),id=crypto.randomUUID();
 // Unique owner identity makes concurrent setup requests idempotent. A
 // partially completed provisioning operation stays pending, never usable.
 if(!['new','existing'].includes(source))throw fail(400,'Pilihan spreadsheet tidak valid.');
 await db.batch([db.prepare("INSERT INTO workspace_registry (id,owner_sub,name,state,created_at) VALUES (?,?,?,'pending',?) ON CONFLICT(owner_sub) DO NOTHING").bind(id,sub,label,Date.now()),db.prepare("INSERT INTO workspace_setup_choices (workspace_id,source) SELECT id,? FROM workspace_registry WHERE id=?").bind(source,id)]);
 const row=await db.prepare('SELECT id,name,state FROM workspace_registry WHERE owner_sub=?').bind(sub).first();
 return {id:row.id,name:row.name,state:row.state};
}
// Called only by the future trusted provisioning worker, after verifying
// that its Google OAuth token has created/owns both resources. No public route.
// This is a single atomic D1 batch; a duplicate resource claim fails closed.
export async function completeWorkspace(env,identity,id,{spreadsheetId,folderId},{verifyResources}){
 const sub=verifiedSubject(identity);
 if(!idPattern.test(id||'')||typeof verifyResources!=='function')throw fail(400,'Workspace belum valid.');
 if(!/^[\w-]{10,200}$/.test(spreadsheetId||'')||!/^[\w-]{10,200}$/.test(folderId||'')||spreadsheetId===env.SPREADSHEET_ID||folderId===env.GOOGLE_DRIVE_FOLDER_ID)throw fail(400,'Resource workspace tidak valid atau merupakan data lama.');
 await protectSheet(spreadsheetId,env);
 const db=await initRegistry(env);
 const row=await db.prepare('SELECT * FROM workspace_registry WHERE id=? AND owner_sub=?').bind(id,sub).first();
 if(!row)throw fail(404,'Workspace tidak ditemukan.');
 if(row.state==='ready'){
  if(row.spreadsheet_id===spreadsheetId&&row.folder_id===folderId)return {id,name:row.name,state:'ready'};
  throw fail(409,'Workspace telah diaktifkan dengan resource lain.');
 }
 if(row.spreadsheet_id&&row.spreadsheet_id!==spreadsheetId)throw fail(409,'Spreadsheet sudah dikunci untuk workspace ini.');
 if(!await verifyResources({subject:sub,spreadsheetId,folderId}))throw fail(403,'Kepemilikan spreadsheet/folder belum terverifikasi.');
 await db.batch([
  db.prepare("UPDATE workspace_registry SET state='ready',spreadsheet_id=?,folder_id=? WHERE id=? AND owner_sub=? AND state='pending'").bind(spreadsheetId,folderId,id,sub),
  db.prepare("INSERT OR IGNORE INTO workspace_members (workspace_id,subject,role,active) SELECT id,owner_sub,'admin',1 FROM workspace_registry WHERE id=? AND owner_sub=? AND state='ready' AND spreadsheet_id=? AND folder_id=?").bind(id,sub,spreadsheetId,folderId),
 ]);
 const completed=await db.prepare('SELECT id,name,state FROM workspace_registry WHERE id=? AND owner_sub=? AND spreadsheet_id=? AND folder_id=?').bind(id,sub,spreadsheetId,folderId).first();
 if(!completed)throw fail(409,'Workspace berubah selama aktivasi.');
 return completed;
}
export async function resolveWorkspace(env,identity,id){
 const sub=verifiedSubject(identity);
 if(!idPattern.test(id||''))throw fail(404,'Workspace tidak ditemukan.');
 const db=await initRegistry(env);
 const row=await db.prepare("SELECT w.id,w.name,w.spreadsheet_id,w.folder_id,m.role FROM workspace_registry w JOIN workspace_members m ON m.workspace_id=w.id WHERE w.id=? AND w.state='ready' AND m.subject=? AND m.active=1").bind(id,sub).first();
 if(!row)throw fail(404,'Workspace tidak ditemukan.');
 return Object.freeze({id:row.id,name:row.name,role:row.role,spreadsheetId:row.spreadsheet_id,folderId:row.folder_id});
}

export async function workspaceSource(env,id){
 const db=await initRegistry(env);
 return (await db.prepare('SELECT source FROM workspace_setup_choices WHERE workspace_id=?').bind(id).first())?.source||'new';
}
export async function claimExistingSheet(env,identity,id,sheetId){
 await protectSheet(sheetId,env);
 const db=await initRegistry(env),sub=verifiedSubject(identity);
 if(await workspaceSource(env,id)!=='existing')throw fail(409,'Workspace tidak menggunakan spreadsheet pribadi.');
 try{await db.prepare("UPDATE workspace_registry SET spreadsheet_id=? WHERE id=? AND owner_sub=? AND state='pending' AND (spreadsheet_id IS NULL OR spreadsheet_id=?)").bind(sheetId,id,sub,sheetId).run()}catch{throw fail(409,'Spreadsheet sudah terhubung ke workspace lain.')}
 const row=await db.prepare('SELECT * FROM workspace_registry WHERE id=? AND owner_sub=?').bind(id,sub).first();
 if(row?.state!=='pending'||row.spreadsheet_id!==sheetId)throw fail(409,'Workspace sudah dikunci ke file lain.');
}
