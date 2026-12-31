import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {ICON_OPTIONS,defaultCategoryIcon,defaultSubcategoryIcon,isCategoryIcon} from '../category-icons.js';
const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
for(const id of ['categoryFormPanel','categoryFormTitle','categoryEditHint','cancelCategoryEdit'])assert.ok(html.includes('id="'+id+'"'));
const block=source.slice(source.indexOf('function categoryIcon('),source.indexOf('function period('));
const node=(tag='',className='',textContent='')=>({tag,className,textContent,value:'',hidden:false,children:[],dataset:{},attrs:{},addEventListener(){},setAttribute(k,v){this.attrs[k]=v},querySelectorAll(){return this.children},append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},focus(){},scrollIntoView(){this.scrolled=true}});
const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
const calls=[],messages=[];let confirmResponse=true;
const ctx={referenceCats:['Kantor','Parkir'],items:[],working:false,historyCategory:'Kantor',ensureWriteSession:()=>true,async load(){ctx.updateCats()},ICON_OPTIONS,defaultCategoryIcon,defaultSubcategoryIcon,isCategoryIcon,$,el:node,set:(id,v)=>$(id).textContent=v,
 api:{me:{role:'admin'},categoryRename:{count:3,pending:false},categoryIcons:[{name:'Kantor',icon:'💼'}],async changeCategory(...args){calls.push(args);return ['Kantor Baru','Parkir']},async changeSubcategory(...args){calls.push(args);this.subcategories[0].icon=args[4];return {subcategories:this.subcategories}}},
 renameExcludedCategory(){},busy(){},refresh(){ctx.updateCats()},toast:m=>messages.push(m),fail:e=>{throw e},confirm:()=>confirmResponse,Option:class{constructor(label,value){this.label=label;this.value=value}},dropdowns:{sync(){}}};
vm.createContext(ctx);vm.runInContext(block,ctx);ctx.updateCats();
const row=$('categoryList').children[0],actions=row.children[1];
assert.equal(actions.children[0].textContent,'Edit');assert.equal(actions.children[1].textContent,'Hapus');
actions.children[0].onclick();assert.equal($('newCategory').value,'Kantor');assert.equal($('categoryIconPreview').textContent,'💼');assert.equal($('categoryFormTitle').textContent,'Edit kategori');assert.equal($('cancelCategoryEdit').hidden,false);
$('cancelCategoryEdit').onclick();assert.equal($('newCategory').value,'');assert.equal($('cancelCategoryEdit').hidden,true);
actions.children[0].onclick();$('newCategory').value='Kantor Baru';confirmResponse=false;
$('categoryForm').onsubmit({preventDefault(){}});assert.equal(calls.length,0);
confirmResponse=true;$('categoryIconGrid').children.find(n=>n.dataset.icon==='💰').onclick();
$('categoryForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(calls,[['Kantor','PATCH','💰','Kantor Baru']]);assert.equal($('categoryFormTitle').textContent,'Tambah kategori');assert.equal($('cancelCategoryEdit').hidden,true);assert.equal(messages.at(-1),'Kategori dan 3 transaksi diperbarui di Google Sheets.');assert.equal(ctx.historyCategory,'Kantor Baru');
console.log('PASS: category edit buttons, prefilled name and icon, cancel, rename confirmation, saved PATCH request and return to add mode.');
// Parent-scoped optional dropdowns and legacy values.
ctx.api.staging={active:true};
ctx.api.subcategories=[{category:'Kantor Baru',name:'Peralatan',icon:'🔧'},{category:'Parkir',name:'Mobil',icon:'🚗'}];
$('category').value='Kantor Baru';ctx.setSubcategoryOptions();
assert.deepEqual($('subcategory').children.map(n=>n.value),['','Peralatan']);assert.equal($('subcategoryField').hidden,false);
$('category').value='Parkir';ctx.setSubcategoryOptions('Sejarah lama');
assert.deepEqual($('subcategory').children.map(n=>n.value),['','Mobil','Sejarah lama']);assert.equal($('subcategory').value,'Sejarah lama');
$('category').value='Tidak ada';ctx.setSubcategoryOptions();assert.equal($('subcategoryField').hidden,false);assert.equal($('subcategory').value,'');assert.deepEqual($('subcategory').children.map(n=>n.value),['']);
ctx.updateCats();const parentRow=$('categoryList').children[0];assert.equal(parentRow.children[1].textContent,'1 subkategori');parentRow.children[1].onclick();
assert.equal($('categoryList').children[0].children[2].children[0].children[0].children[1].textContent,'Peralatan');
console.log('PASS: optional dropdowns, parent scoping, historical subcategory preservation, expandable reference management.');

const manager=$('categoryList').children[0].children[2];
assert.equal(manager.children[0].children[0].children[0].textContent,'🔧');
assert.match(ctx.subcategoryLabel('Kantor Baru','Peralatan'),/🔧/);
manager.children[0].children[1].onclick();
const editManager=$('categoryList').children[0].children[2],form=editManager.children.at(-1),control=form.children[1],toggle=control.children[0],grid=control.children[1];
assert.equal(toggle.children[0].textContent,'🔧');assert.equal(grid.hidden,true);toggle.onclick();assert.equal(grid.hidden,false);
grid.children.find(b=>b.textContent==='📦').onclick();assert.equal(toggle.children[0].textContent,'📦');assert.equal(grid.hidden,true);
assert.equal(form.children[0].children[0].value,'Peralatan');
confirmResponse=false; // Changing icon alone must not show a category-rename confirmation.
form.onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(calls.at(-1),['Kantor Baru','Peralatan','PATCH','Peralatan','📦']);assert.equal(messages.at(-1),'Ikon subkategori diperbarui.');
ctx.setSubcategoryOptions();$('category').value='Kantor Baru';ctx.setSubcategoryOptions();assert.match($('subcategory').children[1].label,/📦/);
console.log('PASS: subcategory icons, prefill, selection, preview, unchanged-name save, and dropdown labels.');
