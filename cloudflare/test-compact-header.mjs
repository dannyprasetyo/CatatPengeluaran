import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {today,humanDate,monthLabel,rangeFor,inRange,validDate,rupiah} from '../model.js';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8'),src=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const section=id=>html.match(new RegExp('<section id="'+id+'"[^>]*>([\\s\\S]*?)</section>'))[1];
assert.match(html,/<header id="homeHeader" class="top" hidden>/);
assert.equal((html.match(/Keuangan pribadi/g)||[]).length,1);
const nav=html.match(/<nav id="nav"[^>]*>(.*?)<\/nav>/s)[1];
for(const [page,icon] of [['dashboard','home'],['history','history'],['insights','insight'],['settings','settings']]){
 const heading=section(page).match(new RegExp('<svg class="menu-icon" data-icon="'+icon+'"[^>]*>(.*?)</svg>','s'))[1];
 const bottom=nav.match(new RegExp('<svg class="nav-icon" data-icon="'+icon+'"[^>]*>(.*?)</svg>','s'))[1];
 assert.equal(heading,bottom);
}
assert.match(section('history'),/<div id="historySearchPanel"[^>]*hidden>/);
assert.match(section('history'),/<button id="toggleHistorySearch"[^>]*aria-expanded="false"/);
assert.match(section('history'),/id="syncHistory"[^>]*data-refresh/);
assert.match(section('insights'),/id="syncInsights"[^>]*data-refresh/);
assert.ok(!section('settings').includes('data-refresh'));
const nodes=new Map();
const node=id=>{if(!nodes.has(id))nodes.set(id,{
 id,value:'',options:[],hidden:true,attrs:{},listeners:{},textContent:'',focus(){this.focused=true},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this.listeners[k]=fn},replaceChildren(...children){this.options=children}
});return nodes.get(id)};
const now=today(),old='2022-05-01';
const items=[{date:now,detail:'Listrik',subcategory:'Tagihan listrik',amount:50000,category:'Hunian',createdBy:'Danny'},{date:old,detail:'Bensin',subcategory:'BBM',amount:30000,category:'Transportasi',createdBy:'Danny'}];
let visible=[];
const ctx={subcategoryLabel:(category,name)=>'🏷️  '+name,api:{subcategories:[]},$:node,set:(id,v)=>node(id).textContent=v,shown:40,historySelection:'',historyMonthKey:'',historyCategory:'',historyUserScope:'',today,humanDate,monthLabel,rangeFor,inRange,validDate,rupiah,items,scopeItems:()=>items,Option:function(label,value){this.label=label;this.value=value},dropdowns:{sync(){}},transactions:(id,rows)=>{visible=rows},empty:()=>{visible=[]}};
node('historyCat').options=[{value:''},{value:'Hunian'},{value:'Transportasi'}];
vm.createContext(ctx);vm.runInContext(src.slice(src.indexOf('function setHistorySearch('),src.indexOf('function refresh()')),ctx);
ctx.renderHistory();assert.equal(visible.length,1);
node('toggleHistorySearch').onclick();assert.equal(node('historySearchPanel').hidden,false);assert.equal(node('search').focused,true);
node('search').value='bensin';node('search').listeners.input();assert.equal(visible[0].date,old);assert.equal(node('historyCount').textContent,'1 transaksi');
node('toggleHistorySearch').onclick();assert.equal(node('historySearchPanel').hidden,true);assert.equal(node('search').value,'');assert.equal(visible[0].detail,'Listrik');
node('toggleHistorySearch').onclick();node('search').value='bensin';node('search').listeners.input();
node('toggleHistoryFilter').onclick();assert.equal(node('historyFilterPanel').hidden,false);assert.equal(node('historySearchPanel').hidden,true);assert.equal(node('search').value,'');assert.equal(visible[0].detail,'Listrik');
node('historyMonthChoice').value='05';node('historyYearChoice').value='2022';node('applyHistoryFilter').onclick();assert.equal(visible[0].detail,'Bensin');
node('toggleHistorySearch').onclick();node('search').value='listrik';node('search').listeners.input();assert.equal(visible[0].detail,'Listrik');
node('toggleHistorySearch').onclick();assert.equal(visible[0].detail,'Bensin');
const pages=['dashboard','history','insights','settings','categoryDetail','settingsTheme'].map(id=>({id,hidden:true}));
ctx.document={querySelectorAll:sel=>sel==='.page'?pages:[]};ctx.api={me:{role:'admin'}};ctx.page='dashboard';ctx.calendars={close(){}};ctx.dropdowns.close=()=>{};ctx.setDashboardFilter=()=>{};ctx.window={scrollTo(){}};node('workspace').hidden=false;ctx.renderCategoryDetail=()=>{};
vm.runInContext(src.slice(src.indexOf('function go(p){'),src.indexOf("document.querySelectorAll('[data-go]')")),ctx);
for(const p of ['dashboard','history','insights','settings','settingsTheme','categoryDetail','dashboard']){
 ctx.go(p);assert.equal(node('homeHeader').hidden,p!=='dashboard');assert.equal(pages.filter(n=>!n.hidden).length,1);assert.equal(pages.find(n=>n.id===p).hidden,false);
}
ctx.go('history');node('toggleHistorySearch').onclick();node('search').value='BBM';node('search').listeners.input();assert.equal(visible[0].detail,'Bensin');node('toggleHistorySearch').onclick();
node('toggleHistoryFilter').onclick();node('historyCat').value='Hunian';node('historyCat').onchange();assert.deepEqual(Array.from(node('historySubcategory').options,o=>o.value),['','Tagihan listrik']);
node('workspace').hidden=true;ctx.go('dashboard');assert.equal(node('homeHeader').hidden,true);
console.log('PASS: home-only header, identical title/nav icons, global historical search, open/close, filters restored, focused search, filter/search disclosure exclusivity, navigation and login state.');
