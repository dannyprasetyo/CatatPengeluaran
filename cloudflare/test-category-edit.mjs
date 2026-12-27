import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {ICON_OPTIONS,defaultCategoryIcon,isCategoryIcon} from '../category-icons.js';
const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
for(const id of ['categoryFormPanel','categoryFormTitle','categoryEditHint','cancelCategoryEdit'])assert.ok(html.includes('id="'+id+'"'));
const block=source.slice(source.indexOf('function categoryIcon('),source.indexOf('function period('));
const node=(tag='',className='',textContent='')=>({tag,className,textContent,value:'',hidden:false,children:[],dataset:{},attrs:{},addEventListener(){},setAttribute(k,v){this.attrs[k]=v},querySelectorAll(){return this.children},append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},focus(){},scrollIntoView(){this.scrolled=true}});
const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
const calls=[],messages=[];let confirmResponse=true;
const ctx={referenceCats:['Kantor','Parkir'],items:[],working:false,historyCategory:'Kantor',ensureWriteSession:()=>true,async load(){ctx.updateCats()},ICON_OPTIONS,defaultCategoryIcon,isCategoryIcon,$,el:node,set:(id,v)=>$(id).textContent=v,
 api:{me:{role:'admin'},categoryRename:{count:3,pending:false},categoryIcons:[{name:'Kantor',icon:'💼'}],async changeCategory(...args){calls.push(args);return ['Kantor Baru','Parkir']}},
 busy(){},refresh(){ctx.updateCats()},toast:m=>messages.push(m),fail:e=>{throw e},confirm:()=>confirmResponse,Option:class{constructor(label,value){this.label=label;this.value=value}},dropdowns:{sync(){}}};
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
