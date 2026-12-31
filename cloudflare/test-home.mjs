// Check the real home layout and trend navigation with synthetic transactions.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {humanDate,countDays,inRange,trend,rangeFor,sum} from '../model.js';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const home=html.split('<section id="dashboard"')[1].split('</section>')[0];
assert.ok(home.indexOf('id="total"')<home.indexOf('id="period"'));
assert.ok(home.indexOf('id="period"')<home.indexOf('id="categoriesChart"'));
assert.ok(home.indexOf('id="categoriesChart"')<home.indexOf('id="openTrendOverview"'));
assert.ok(!home.includes('Terbaru')&&!home.includes('id="latest"')&&!home.includes('id="trend"'));
assert.match(html,/<section id="trendOverview"[^>]*>[\s\S]*?id="trend"/);
const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('function clearCategoryDrilldown(){'),source.indexOf("$('moreCategory').onclick"));
assert.ok(block.includes('renderTrendOverview'));
const rows=[
 {date:'2026-12-01',amount:10000,createdBy:'Danny',category:'Kantor'},
 {date:'2026-12-03',amount:20000,createdBy:'Sissy',category:'Parkir'},
 {date:'2026-11-30',amount:30000,createdBy:'Danny',category:'Kantor'},
 {date:'2025-12-01',amount:50000,createdBy:'Danny',category:'Parkir'}
];
const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:false,focused:false,replaceChildren(){},querySelectorAll:()=>[],focus(){this.focused=true}});return nodes.get(id)};
let chart=[],nav=[],scroll=[],range=rangeFor('month','2026-12-27');
const context={
 activeCategory:null,activeTrend:null,categoryRange:null,categoryShown:40,activeDetail:null,homeScroll:0,trendOverviewRange:null,trendOverviewScope:'',trendOverviewScroll:0,drillReturnPage:'dashboard',drillScope:'',
 userScope:'name:Danny',api:{multiuser:true,me:{name:'Danny'}},
 period:()=>range,scopeItems:scope=>rows.filter(r=>!scope||r.createdBy===(scope==='self'?'Danny':scope.slice(5))),
 $:node,set:(id,v)=>node(id).textContent=v,humanDate,countDays,inRange,trend,
 window:{scrollY:150,scrollTo:o=>scroll.push(o.top)},
 go:p=>{nav.push(p);if(p==='trendOverview')context.renderTrendOverview()},
 bars:(id,data,onSelect)=>{assert.equal(id,'trend');chart=data;context.selectBucket=onSelect}
};
vm.createContext(context);vm.runInContext(block,context);
context.openTrendOverview();
assert.equal(nav.at(-1),'trendOverview');assert.equal(sum(chart.map(d=>({amount:d.value}))),10000);
assert.match(node('trendPeriod').textContent,/Desember 2026/);assert.equal(node('trendScope').textContent,'Danny');assert.equal(node('trendGranularity').textContent,'Pengeluaran harian');
assert.equal(context.homeScroll,150);
const bucket=chart.find(d=>d.value===10000);assert.ok(bucket);context.window.scrollY=420;context.selectBucket(bucket);
assert.equal(nav.at(-1),'categoryDetail');assert.equal(context.drillScope,'name:Danny');assert.equal(context.categoryRange.start,'2026-12-01');assert.equal(node('backToDashboard').textContent,'‹ Tren pengeluaran');
node('backToDashboard').onclick();assert.equal(nav.at(-1),'trendOverview');assert.equal(scroll.at(-1),420);
node('backFromTrend').onclick();assert.equal(nav.at(-1),'dashboard');assert.equal(scroll.at(-1),150);
context.userScope='';range=rangeFor('year','2026-12-27');context.openTrendOverview();
assert.equal(node('trendGranularity').textContent,'Pengeluaran bulanan');assert.equal(chart.reduce((a,d)=>a+d.value,0),60000);
assert.equal(chart.find(d=>d.name==='Desember 2026').value,30000);
range=rangeFor('month','2025-01-01');context.openTrendOverview();assert.equal(chart.length,0);
range={valid:false,start:'',end:''};const before=nav.length;context.openTrendOverview();assert.equal(nav.length,before);
context.userScope='name:Sissy';range=rangeFor('month','2026-12-27');context.openCategory('Parkir');
assert.equal(context.drillReturnPage,'dashboard');assert.equal(context.drillScope,'name:Sissy');assert.equal(node('backToDashboard').textContent,'‹ Beranda');
console.log('PASS: home order, latest removed, trend page respects date/user filter, daily/monthly drilldown, back navigation, empty data, invalid ranges.');

// Compact filter disclosure and animation use existing period and user state.
assert.match(home,/<button id="toggleDashboardFilter"[^>]*aria-expanded="false"[^>]*aria-controls="dashboardFilterPanel"/);
assert.match(home,/<div id="dashboardFilterPanel"[^>]*hidden>/);
assert.match(home,/<button id="closeDashboardFilter"[^>]*>Selesai<\/button>/);
const chartSource=source.slice(source.indexOf('const HOME_PRIVACY_KEYS='),source.indexOf('function renderDash('));
const filterSource=source.slice(source.indexOf('function setDashboardFilter('),source.indexOf('function setHistoryFilter('));
const css=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
const fields=new Map();
const makeNode=(tag='',cls='',text='')=>({tag,className:cls,textContent:text,style:{},dataset:{},attrs:{},children:[],hidden:false,value:'',focused:false,
 setAttribute(k,v){this.attrs[k]=v},focus(){this.focused=true},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes}});
const field=id=>{if(!fields.has(id))fields.set(id,makeNode());return fields.get(id)};
const calls=[];
const privacyStorage=new Map();
const ctx={localStorage:{getItem:key=>privacyStorage.get(key),setItem:(key,value)=>privacyStorage.set(key,value)},dropdowns:{sync(){}},api:{multiuser:true},excludedCategories:new Set(),setCategoryExclusionOpen(){},userScope:'name:Sissy',$:field,set:(id,v)=>field(id).textContent=v,monthLabel:s=>humanDate(s).split(' ').slice(1).join(' '),
 colors:Array.from({length:8},(_,i)=>'var(--chart-'+(i+1)+')'),el:makeNode,categoryBadge:name=>makeNode('span','category-badge',name),
 rupiah:n=>'Rp '+n,openCategory:name=>calls.push(name),empty:(id,text)=>field(id).replaceChildren(makeNode('p','empty',text))};
vm.createContext(ctx);vm.runInContext(chartSource+filterSource,ctx);
field('dashboardFilterPanel').hidden=true;
field('toggleDashboardFilter').onclick();assert.equal(field('dashboardFilterPanel').hidden,false);assert.equal(field('toggleDashboardFilter').attrs['aria-expanded'],'true');
field('period').value='month';ctx.renderDashboardFilterSummary(rangeFor('month','2026-12-27'));assert.equal(field('dashboardFilterSummary').textContent,'Desember 2026 · Sissy');
field('period').value='pickYear';ctx.renderDashboardFilterSummary(rangeFor('year','2025-12-27'));assert.equal(field('dashboardFilterSummary').textContent,'Tahun 2025 · Sissy');
field('closeDashboardFilter').onclick();assert.equal(field('dashboardFilterPanel').hidden,true);assert.equal(field('toggleDashboardFilter').attrs['aria-expanded'],'false');assert.equal(field('toggleDashboardFilter').focused,true);assert.equal(field('period').value,'pickYear');
ctx.userScope='self';field('period').value='custom';ctx.renderDashboardFilterSummary({valid:false});assert.equal(field('dashboardFilterSummary').textContent,'Periode belum valid · Data saya');
ctx.api.multiuser=false;field('period').value='all';ctx.renderDashboardFilterSummary(rangeFor('all','2026-12-27'));assert.equal(field('dashboardFilterSummary').textContent,'Semua periode');
ctx.donut([{name:'Kantor',value:30},{name:'Parkir',value:70}],100);
const pieChart=field('categoriesChart').children[0],ring=pieChart.children[0],slices=ring.children[0];
assert.equal(slices.className,'donut-slices');assert.match(slices.style.background,/0% 30%.*30% 100%/);
// Each eye masks only its own amounts, with identical chart nodes and click behavior.
ctx.updateHomeTotals(100,10);
const categoryAmount=pieChart.children[1].children[0].children[2].children[0];
assert.equal(categoryAmount.textContent,'Rp 30');
field('toggleTotalVisibility').onclick();
assert.equal(field('total').textContent,'Rp •••••');assert.equal(field('avg').textContent,'Rp •••••');
assert.equal(field('toggleTotalVisibility').attrs['aria-pressed'],'true');assert.equal(categoryAmount.textContent,'Rp 30');
field('toggleCategoryVisibility').onclick();
assert.equal(categoryAmount.textContent,'Rp •••••');assert.equal(categoryAmount.attrs['aria-label'],'Nominal disembunyikan');
assert.equal(field('categoriesChart').children[0],pieChart);
assert.equal(pieChart.children[1].children[0].children[2].children[1].textContent,'30%');
assert.equal(privacyStorage.get('catkeu.hideHomeTotal'),'1');assert.equal(privacyStorage.get('catkeu.hideHomeCategory'),'1');
ctx.updateHomeTotals(200,20);assert.equal(field('total').textContent,'Rp •••••');
field('toggleTotalVisibility').onclick();assert.equal(field('total').textContent,'Rp 200');assert.equal(field('avg').textContent,'Rp 20');
assert.equal(categoryAmount.textContent,'Rp •••••');
field('toggleCategoryVisibility').onclick();assert.equal(categoryAmount.textContent,'Rp 30');
field('toggleCategoryVisibility').onclick();ctx.donut([{name:'Kantor',value:300}],300);
assert.equal(field('categoriesChart').children[0].children[1].children[0].children[2].children[0].textContent,'Rp •••••');
field('toggleCategoryVisibility').onclick();
assert.equal(field('categoriesChart').children[0].children[1].children[0].children[2].children[0].textContent,'Rp 300');
// Simulate a fresh page startup with both preferences already saved.
privacyStorage.set('catkeu.hideHomeTotal','1');privacyStorage.set('catkeu.hideHomeCategory','1');
const reopenFields=new Map(),reopenField=id=>{if(!reopenFields.has(id))reopenFields.set(id,makeNode());return reopenFields.get(id)};
const reopened={...ctx,$:reopenField};vm.createContext(reopened);vm.runInContext(chartSource,reopened);
reopened.updateHomeTotals(500,50);reopened.donut([{name:'Kantor',value:500}],500);
assert.equal(reopenField('total').textContent,'Rp •••••');assert.equal(reopenField('avg').textContent,'Rp •••••');
assert.equal(reopenField('categoriesChart').children[0].children[1].children[0].children[2].children[0].textContent,'Rp •••••');
assert.equal(reopenField('toggleTotalVisibility').attrs['aria-pressed'],'true');assert.equal(reopenField('toggleCategoryVisibility').attrs['aria-pressed'],'true');
console.log('PASS: independent amount visibility, masked values not present in text/ARIA, persistence, data refresh, chart retained.');
assert.equal(ring.attrs.role,'img');assert.equal(ring.children[1].textContent,'2 kategori');pieChart.children[1].children[0].onclick();assert.equal(calls.at(-1),'Kantor');
const buckets=[{name:'1 Desember',value:30,start:'2026-12-01'},{name:'2 Desember',value:60,start:'2026-12-02'}];
ctx.bars('trend',buckets,d=>calls.push(d.name));
const barRows=field('trend').children[0].children;
assert.equal(barRows[0].children[1].children[0].style.width,'50%');
assert.equal(barRows[1].children[1].children[0].style.width,'100%');
assert.equal(barRows[1].children[1].children[0].style.animationDelay,'22ms');
barRows[1].onclick();assert.equal(calls.at(-1),'2 Desember');
ctx.bars('comparisonBars',buckets);assert.equal(field('comparisonBars').children[0].children[0].tag,'div');
ctx.donut([],0);assert.equal(field('categoriesChart').children[0].className,'empty');
assert.match(css,/@keyframes donut-sweep\{from\{--donut-sweep:0deg;opacity:\.4\}to\{--donut-sweep:360deg/);
assert.match(css,/@keyframes chart-grow\{from\{transform:scaleX\(0\)\}to\{transform:scaleX\(1\)\}/);
assert.match(css,/@media\(prefers-reduced-motion:reduce\).*\.donut-slices\{--donut-sweep:360deg;mask-image:none\}/);
console.log('PASS: compact filter controls and summary preserve selected date/user, chart data and drilldown remain intact, donut/bars have animation and reduced-motion fallback.');

// Dashboard year picker follows historical data, with the current year available even without transactions.
assert.match(home,/<select id="yearChoice"><\/select>/);
const yearSource=source.slice(source.indexOf('function syncDashboardYears(){'),source.indexOf('function renderDash(){'));
const choice={value:'',options:[],replaceChildren(...options){this.options=options}};
const yearCtx={items:[],today:()=> '2026-12-27',$:()=>choice,Option:class{constructor(text,value){this.text=text;this.value=value}}};
vm.createContext(yearCtx);vm.runInContext(yearSource,yearCtx);
yearCtx.syncDashboardYears();assert.equal(choice.value,'2026');assert.deepEqual(choice.options.map(o=>o.value),['2026']);
yearCtx.items=[{date:'2022-11-01'},{date:'2023-05-20'}];yearCtx.syncDashboardYears();
assert.deepEqual(choice.options.map(o=>o.value),['2026','2025','2024','2023','2022']);
choice.value='2023';yearCtx.syncDashboardYears();assert.equal(choice.value,'2023');
yearCtx.items=[];yearCtx.syncDashboardYears();assert.equal(choice.value,'2023');
assert.match(css,/#busy\.launching\{background:#000;/);
assert.match(css,/#busy\.launching \.launch-logo\{display:block;width:64px;height:64px;/);
const manifest=JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url),'utf8'));
assert.equal(manifest.background_color,'#000000');assert.equal(manifest.theme_color,'#000000');
console.log('PASS: dashboard year picker, historical years, preserved selection, compact black splash.');


// Both approved I-style icons show closed lashes, not a strikethrough, when masked.
assert.equal((home.match(/class="privacy-eye-open"/g)||[]).length,2);
assert.equal((home.match(/class="privacy-eye-closed"/g)||[]).length,2);
assert.match(css,/\.privacy-toggle\[aria-pressed="true"\] \.privacy-eye-closed\{opacity:1\}/);
assert.match(css,/\.privacy-toggle\[aria-pressed="true"\] \.privacy-eye-open\{opacity:0\}/);
assert.ok(!css.includes('.privacy-eye::after'));
console.log('PASS: approved closed-eye icons on both buttons; visibility controls unchanged.');


// Rendering is independent of cached HTML markup/CSS; the JS supplies exactly one visible SVG.
const freshButton=field('toggleTotalVisibility');
freshButton.innerHTML='<span class="privacy-eye"><span></span></span>';
ctx.renderHomePrivacy('total');
assert.match(freshButton.innerHTML,/<svg[^>]*width="27"[^>]*height="27"[^>]*opacity:1/);
assert.match(freshButton.innerHTML,/M3 16Q16 0 29 16Q16 32 3 16Z/);
freshButton.onclick();
assert.match(freshButton.innerHTML,/M4 13Q16 26 28 13/);
assert.doesNotMatch(freshButton.innerHTML,/M3 16Q16 0 29 16/);
assert.match(field('toggleCategoryVisibility').innerHTML,/<svg/);
assert.match(css,/span\.privacy-eye\{--privacy-glyph:url\("data:image\/svg\+xml,/);
assert.match(html,/styles\.css\?v=53/);assert.match(html,/app\.js\?v=53/);
const sw=readFileSync(new URL('./sw.js',import.meta.url),'utf8');
assert.ok(sw.includes('./styles.css?v=53')&&sw.includes('./app.js?v=53'));
console.log('PASS: visible self-contained SVG replaces legacy spans, both states, old-markup CSS fallback, versioned assets precached.');
