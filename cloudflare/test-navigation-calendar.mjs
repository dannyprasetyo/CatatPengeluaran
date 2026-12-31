import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createBackNavigation} from './back-navigation.js';
import {calendarDays,shiftMonth,createCalendars} from '../dist/calendar.js';
import {rowValues,parseRows,serial,today} from '../model.js';

const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('function backNeeded(){'),source.indexOf('const backNavigation=createBackNavigation'));
const ids=new Map();
function element(tag='div'){
 return {tag,children:[],hidden:true,open:false,disabled:false,value:'',style:{},dataset:{},attributes:{},listeners:{},classList:{toggle(){}},
  append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},
  setAttribute(k,v){this.attributes[k]=v},getAttribute(k){return this.attributes[k]},addEventListener(k,f){this.listeners[k]=f},dispatchEvent(e){this.listeners[e.type]?.(e)},focus(){},
  close(){this.open=false},showModal(){this.open=true},click(){this.onclick?.()},getBoundingClientRect(){return {top:300,left:12,width:360,bottom:348}},offsetHeight:360,scrollHeight:360,closest(){return null},after(e){this.trigger=e}}
}
const id=s=>{if(!ids.has(s))ids.set(s,element());return ids.get(s)};
const doc={querySelector(){return null}};
let trail=[],page='dashboard';
const context={importUI:{editing:()=>false},api:{},amountKeypad:{dismiss(){id('amountKeypadDialog').close()}},receiptScanner:{open:()=>id('receiptDialog').open,close(){id('receiptDialog').close()}},editingCategory:null,resetCategoryForm(){context.editingCategory=null;trail.push('cancel-category')},page,$:id,document:doc,working:false,saveJob:null,attachments:{pending:()=>false,closeMenu(){id('editorPhotoMenu').close()}},
 calendars:{close:()=>{id('calendarDialog').close();trail.push('calendar')}},
 dropdowns:{close:()=>{id('choiceSheet').close();trail.push('dropdown')}},
 closeHistoryMenus(){},setCategoryExclusionOpen(){id('categoryExclusionPanel').hidden=true},setHistoryFilter(){id('historyFilterPanel').hidden=true},setHistorySearch(){id('historySearchPanel').hidden=true},setDashboardFilter(){id('dashboardFilterPanel').hidden=true},openIconPicker(){},
 go(p){context.page=p;trail.push('go:'+p)},toast(){}};
id('workspace').hidden=false;
id('backToDashboard').onclick=()=>context.go('trendOverview');
id('backFromTrend').onclick=()=>context.go('dashboard');
id('closePhotoViewer').onclick=()=>id('photoViewer').close();
vm.createContext(context);vm.runInContext(block,context);
let states=[null],index=0;
const events={addEventListener(k,f){this[k]=f},removeEventListener(){}};
const hist={get state(){return states[index]},replaceState(s){states[index]=s},pushState(s){states.splice(index+1);states.push(s);index++},back(){assert.ok(index>0,'Backing from nested content must not leave document');index--;events.popstate({state:this.state})}};
const nav=createBackNavigation({needsBack:context.backNeeded,backOne:context.backOne,historyRef:hist,eventTarget:events,observe:false});
const visit=fn=>{fn();nav.sync()};
visit(()=>context.page='categoryDetail');visit(()=>id('transactionDetail').showModal());visit(()=>id('editor').showModal());visit(()=>id('calendarDialog').showModal());hist.back();
assert.equal(id('calendarDialog').open,false);assert.equal(id('editor').open,true);assert.equal(id('transactionDetail').open,true);
hist.back();assert.equal(id('editor').open,false);assert.equal(id('transactionDetail').open,true);
visit(()=>id('photoViewer').showModal());hist.back();assert.equal(id('photoViewer').open,false);assert.equal(id('transactionDetail').open,true);
hist.back();assert.equal(id('transactionDetail').open,false);assert.equal(context.page,'categoryDetail');
hist.back();assert.equal(context.page,'trendOverview');hist.back();assert.equal(context.page,'dashboard');assert.equal(index,0);
visit(()=>context.page='history');visit(()=>id('historySearchPanel').hidden=false);hist.back();assert.equal(id('historySearchPanel').hidden,true);assert.equal(context.page,'history');visit(()=>id('historyFilterPanel').hidden=false);visit(()=>id('choiceSheet').showModal());
hist.back();assert.equal(id('choiceSheet').open,false);hist.back();assert.equal(id('historyFilterPanel').hidden,true);hist.back();assert.equal(context.page,'dashboard');
visit(()=>id('editor').showModal());visit(()=>id('editorPhotoMenu').showModal());hist.back();assert.equal(id('editorPhotoMenu').open,false);assert.equal(id('editor').open,true);hist.back();assert.equal(id('editor').open,false);
visit(()=>id('editor').showModal());visit(()=>id('amountKeypadDialog').showModal());hist.back();assert.equal(id('amountKeypadDialog').open,false);assert.equal(id('editor').open,true);hist.back();assert.equal(id('editor').open,false);
visit(()=>id('editor').showModal());visit(()=>id('receiptDialog').showModal());hist.back();assert.equal(id('receiptDialog').open,false);assert.equal(id('editor').open,true);hist.back();assert.equal(id('editor').open,false);
visit(()=>id('dashboardFilterPanel').hidden=false);visit(()=>id('categoryExclusionPanel').hidden=false);hist.back();assert.equal(id('categoryExclusionPanel').hidden,true);assert.equal(id('dashboardFilterPanel').hidden,false);hist.back();assert.equal(id('dashboardFilterPanel').hidden,true);
visit(()=>id('editor').showModal());id('editor').close();nav.sync();hist.back();assert.equal(context.page,'dashboard');
visit(()=>{context.page='categories';context.editingCategory='Kantor'});
hist.back();assert.equal(context.editingCategory,null);assert.equal(context.page,'categories');
hist.back();assert.equal(context.page,'settings');hist.back();assert.equal(context.page,'dashboard');
for(const p of ['settingsTheme','settingsUsers','settingsSync']){visit(()=>context.page=p);hist.back();assert.equal(context.page,'settings');hist.back();assert.equal(context.page,'dashboard');}
assert.equal(index,0);nav.dispose();
assert.deepEqual(shiftMonth(2026,11,1),[2027,0]);assert.deepEqual(shiftMonth(2026,0,-1),[2025,11]);assert.equal(calendarDays(2024,1).filter(Boolean).length,29);assert.equal(calendarDays(2026,1).filter(Boolean).length,28);
assert.equal(calendarDays(2026,0).findIndex(Boolean),3);assert.equal(calendarDays(2026,0).find(Boolean),'2026-01-01');
assert.throws(()=>rowValues({date:'2026-12-27',category:'Kantor',amount:100,detail:'  \n '}),/Deskripsi wajib/);
assert.throws(()=>rowValues({date:'2026-12-27',category:'Kantor',amount:100}),/Deskripsi wajib/);
assert.equal(rowValues({date:'2026-12-27',category:'Kantor',amount:100,detail:'   Makan   '})[2],'Makan');
assert.equal(parseRows([[serial('2026-12-27'),'Kantor','',100,'','Desember 2026']]).items.length,1);
console.log('PASS: nested hardware Back, detail/editor/photo/calendar, trend/category return, filters/dropdown, native dismissal, calendar leap days and rollover, required trimmed description, legacy rows retained.');

const date=element('input');date.id='date';date.required=true;date.value='2026-12-27';date.labels=[];date.hidden=false;
const start=element('input');start.id='start';start.required=false;start.value='2026-12-01';start.labels=[];
let modal;
globalThis.HTMLDialogElement=class {showModal(){}};
globalThis.document={body:{append(d){modal=d}},createElement:tag=>element(tag),querySelectorAll:()=>[date,start]};
globalThis.window={innerWidth:390,innerHeight:800,addEventListener(){}};
globalThis.requestAnimationFrame=fn=>1;globalThis.cancelAnimationFrame=()=>{};
const calendars=createCalendars();
assert.equal(date.hidden,true);assert.equal(date.trigger.children[0].textContent,'27/12/2026');
date.trigger.onclick();assert.equal(modal.open,true);
const [head,navrow,grid,footer]=modal.children;
assert.equal(navrow.children[1].textContent,'Desember 2026 ▾');
assert.equal(footer.children[0].hidden,true);
navrow.children[2].onclick();assert.equal(navrow.children[1].textContent,'Januari 2027 ▾');
const day=grid.children.find(b=>b.attributes['aria-label']==='1 Januari 2027');assert.ok(day);day.onclick();
assert.equal(date.value,'2027-01-01');assert.equal(modal.open,false);assert.equal(date.trigger.children[0].textContent,'01/01/2027');
start.trigger.onclick();assert.equal(footer.children[0].hidden,false);navrow.children[1].onclick();assert.equal(grid.className,'calendar-grid calendar-months');
navrow.children[1].onclick();assert.equal(grid.className,'calendar-grid calendar-years');
grid.children.find(b=>b.textContent==='2025').onclick();assert.equal(grid.className,'calendar-grid calendar-months');
grid.children.find(b=>b.textContent==='Februari').onclick();assert.equal(grid.className,'calendar-grid calendar-days');
assert.equal(navrow.children[1].textContent,'Februari 2025 ▾');
footer.children[1].onclick();assert.equal(start.value,today());assert.equal(modal.open,false);
date.value='2024-02-29';calendars.sync();assert.equal(date.trigger.children[0].textContent,'29/02/2024');
console.log('PASS: actual calendar UI logic—three modes, month/year change, selected date, today, required vs optional, programmatic value sync.');
