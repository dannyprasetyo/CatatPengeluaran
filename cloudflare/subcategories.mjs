// Reference records are scoped to their exact parent category and live in D1.
import {defaultSubcategoryIcon,isCategoryIcon} from "../category-icons.js";
const initialized=new WeakSet();
export async function initSubcategories(env){
 if(initialized.has(env.DB))return;
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS catkeu_subcategories (category TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, icon TEXT NOT NULL DEFAULT '', PRIMARY KEY(category,name))").run();
 const columns=(await env.DB.prepare('PRAGMA table_info(catkeu_subcategories)').all()).results;
 if(!columns.some(c=>c.name==='icon'))await env.DB.prepare("ALTER TABLE catkeu_subcategories ADD COLUMN icon TEXT NOT NULL DEFAULT ''").run();
 initialized.add(env.DB);
}
export async function readSubcategories(env){
 await initSubcategories(env);
 return (await env.DB.prepare('SELECT category,name,icon FROM catkeu_subcategories ORDER BY category,name').all()).results.map(r=>({...r,icon:isCategoryIcon(r.icon)?r.icon:defaultSubcategoryIcon(r.name)}));
}
export async function hasSubcategories(env){
 await initSubcategories(env);
 return !!await env.DB.prepare('SELECT 1 FROM catkeu_subcategories LIMIT 1').first();
}
export async function validateSubcategory(env,category,name,previous){
 if(name===undefined)name=previous?.[1]===category?previous?.[7]??'':'';
 if(typeof name!=='string'||name.length>100||name!==name.trim()||/[\u0000-\u001f\u007f]/.test(name))throw Object.assign(new Error('Subkategori tidak valid.'),{status:400});
 if(!name||previous?.[1]===category&&previous?.[7]===name)return name;
 await initSubcategories(env);
 const ref=await env.DB.prepare('SELECT name FROM catkeu_subcategories WHERE category=? AND name=?').bind(category,name).first();
 if(ref?.name!==name)throw Object.assign(new Error('Pilih subkategori dari Referensi Data sesuai kategori.'),{status:400});
 return name;
}
