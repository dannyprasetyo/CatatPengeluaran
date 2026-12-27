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
