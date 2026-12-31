import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {humanDate,countDays,inRange,trend,rangeFor,sum,groupBy,comparableRange,rupiah} from '../model.js';
const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const rows=[
 {date:'2026-12-01',amount:850007,createdBy:'Danny',category:'Dinas Luar'},
 {date:'2026-12-02',amount:150000,createdBy:'Danny',category:'Transportasi'},
 {date:'2026-12-03',amount:100000,createdBy:'Sissy',category:'Makanan'},
 {date:'2026-11-05',amount:500000,createdBy:'Danny',category:'Dinas Luar'},
 {date:'2026-11-06',amount:80000,createdBy:'Danny',category:'Transportasi'},
];
const originals=JSON.stringify(rows),storage=new Map(),nodes=new Map();
const make=(tag='',cls='',text='')=>({tag,className:cls,textContent:text,hidden:true,value:'',attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v},replaceChildren(...children){this.children=children},append(...children){this.children.push(...children)},focus(){this.focused=true}});
const $=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
let workspace='workspace-a',chart=null,totals=null,comparison=null;
$('period').value='month';
const context={
 items:rows,api:{me:{name:'Danny'},multiuser:true},userScope:'',document:{querySelector:()=>({content:workspace})},
 localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
 $,el:make,set:(id,v)=>$(id).textContent=v,cats:()=>[...new Set([...rows.map(t=>t.category),'Belanja'])].sort(),
 categoryBadge:name=>make('span','category-badge',name),categoryLabel:name=>name,
 humanDate,countDays,inRange,sum,groupBy,comparableRange,rupiah,today:()=> '2026-12-31',
 period:()=>rangeFor('month','2026-12-31'),syncDashboardYears(){},
 renderDashboardFilterSummary(){},updateHomeTotals:(total,avg)=>totals={total,avg},donut:groups=>chart=groups,bars:(id,data)=>comparison=data,dropdowns:{sync(){}}
};
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('let excludedCategories='),source.indexOf('const canEdit=')),context);
vm.runInContext(source.slice(source.indexOf('function categoryExclusionKey('),source.indexOf("$('period').onchange=")),context);
const raw=()=>vm.runInContext('scopeItems()',context);
const report=()=>vm.runInContext('scopeItems(userScope,true)',context);
const selected=()=>vm.runInContext('[...excludedCategories]',context);
context.restoreCategoryExclusions();context.renderDash();
assert.equal(totals.total,1100007);assert.equal($('count').textContent,3);
context.setCategoryExclusionOpen(true);
const checkbox=name=>$('excludedCategoryOptions').children.find(n=>n.children[1].children[1].textContent===name).children[0];
checkbox('Dinas Luar').checked=true;checkbox('Dinas Luar').onchange();
assert.equal(totals.total,250000);assert.equal(totals.avg,250000/31);assert.equal($('count').textContent,2);
assert.equal(chart.length,2);assert.ok(!chart.some(g=>g.name==='Dinas Luar'));
assert.match($('insightPeriod').textContent,/1 kategori dikecualikan/);
assert.equal(comparison[0].value,80000);assert.equal(comparison[1].value,250000);
assert.equal(raw().length,5);assert.equal(report().length,3);assert.equal(JSON.stringify(rows),originals);
assert.equal(trend(inRange(report(),rangeFor('month','2026-12-31')),rangeFor('month','2026-12-31')).reduce((n,b)=>n+b.value,0),250000);
assert.match(source,/inRange\(scopeItems\(trendOverviewScope,true\),r\)/);
assert.match(source,/inRange\(scopeItems\(drillScope,true\),categoryRange\)/);
assert.match(source,/scopeItems\(historyUserScope\)/);
assert.equal($('excludedCategorySummary').textContent,'1 kategori dikecualikan');
checkbox('Transportasi').checked=true;checkbox('Transportasi').onchange();assert.equal(totals.total,100000);assert.equal($('count').textContent,1);
context.userScope='name:Danny';context.renderDash();assert.equal(totals.total,0);assert.equal($('count').textContent,0);
context.userScope='';checkbox('Makanan').checked=true;checkbox('Makanan').onchange();assert.equal(totals.total,0);assert.equal(chart.length,0);
assert.equal(raw().length,5);
// New login and different workspace must not reuse another user's preference.
context.api.me.name='Sissy';context.restoreCategoryExclusions();context.renderDash();assert.equal(totals.total,1100007);
context.api.me.name='Danny';workspace='workspace-b';context.restoreCategoryExclusions();context.renderDash();assert.equal(totals.total,1100007);
workspace='workspace-a';context.restoreCategoryExclusions();context.renderDash();assert.equal(totals.total,0);assert.equal(selected().length,3);
context.renameExcludedCategory('Dinas Luar','Dinas Baru');assert.ok(selected().includes('Dinas Baru'));assert.ok(!selected().includes('Dinas Luar'));
$('resetCategoryExclusions').onclick();assert.equal(totals.total,1100007);assert.equal($('count').textContent,3);assert.equal($('excludedCategorySummary').textContent,'Tidak ada pengecualian');assert.equal(selected().length,0);
context.setCategoryExclusionOpen(false,true);assert.equal($('categoryExclusionPanel').hidden,true);assert.equal($('toggleCategoryExclusion').focused,true);
assert.ok(html.indexOf('id="toggleCategoryExclusion"')>html.indexOf('id="period"'));assert.ok(html.indexOf('id="toggleCategoryExclusion"')<html.indexOf('id="closeDashboardFilter"'));
assert.equal(JSON.stringify(rows),originals);
console.log('PASS: multi-exclusion and all excluded, fixed-period average, user filter, current/prior comparison, trend/drilldown, history unchanged, per-user/workspace persistence, rename and reset.');
