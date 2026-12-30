import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const html=read('./index.html'),css=read('../styles.css'),app=read('./app.js'),sw=read('./sw.js');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size,'Duplicate IDs');
for(const [page,controls] of Object.entries({
 settingsExport:['exportUser','exportPeriod','exportCategory','exportSubcategory','exportDownload'],settingsTheme:['skin-options'],settingsUsers:['memberPanel','activateMulti','memberAdmin','memberForm','memberList','refreshMembers'],
 settingsSync:['stagingPanel','activateStaging','syncStaging','driveConnectionStatus','connectDrive','chooseDriveFolder','connectionInfo','install']
})){
 const section=html.match(new RegExp('<section id="'+page+'"[^>]*>([\\s\\S]*?)</section>'))?.[1];
 assert.ok(section,page);assert.match(section,/data-go="settings"/);
 for(const control of controls)assert.ok(section.includes(control),control);
 assert.ok(html.includes('data-go="'+page+'"'));
}
const header=html.match(/<header[^>]*>(.*?)<\/header>/s)[1];
assert.ok(header.indexOf('id="darkMode"')>0&&header.indexOf('id="darkMode"')<header.indexOf('id="sync"'));
assert.match(header,/header-sun/);assert.match(header,/header-moon/);
assert.match(css,/settings-menu-row\{[^}]*min-height:52px/);
assert.match(css,/\.page \.category-drill-row\{min-height:52px/);
assert.match(css,/\.page \.panel\{padding:12px/);
assert.ok(sw.includes('catat-private-v49')&&sw.includes('./appearance.js?v=49'));
const fake=()=>({hidden:false,dataset:{},attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},addEventListener(k,fn){this.listeners[k]=fn}});
const mode=fake(),summary=fake(),meta=fake(),root=fake(),radios=['teal','classic','blue'].map(value=>({...fake(),value}));
const store=new Map([['catat.theme','dark'],['catat.skin','blue']]);
vm.runInNewContext(read('../appearance.js'),{
 document:{documentElement:root,readyState:'complete',querySelector:()=>meta,querySelectorAll:()=>radios,getElementById:id=>({darkMode:mode,settingsThemeValue:summary}[id])},
 localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},window:{addEventListener(){}}
});
assert.equal(root.dataset.theme,'dark');assert.equal(root.dataset.skin,'blue');assert.equal(mode.attrs['aria-pressed'],'true');assert.equal(summary.textContent,'Biru');
mode.listeners.click();assert.equal(root.dataset.theme,'light');assert.equal(mode.attrs['aria-pressed'],'false');assert.equal(store.get('catat.theme'),'light');
radios[1].checked=true;radios[1].listeners.change();assert.equal(root.dataset.skin,'classic');assert.equal(summary.textContent,'Ungu');assert.equal(store.get('catat.skin'),'classic');
const pages=['dashboard','history','insight','settings','categories','settingsTheme','settingsUsers','settingsSync','settingsExport'].map(id=>({...fake(),id}));
const nav=['dashboard','history','insight','settings'].map(go=>({dataset:{go},classList:{toggle(k,v){this.active=v}}}));
let calls=[];const context={exportUI:{open(){calls.push('export')}},importUI:{pending:()=>false,open(){}},page:'dashboard',api:{multiuser:true,me:{role:'admin'}},dropdowns:{close(){}},calendars:{close(){}},resetCategoryForm(){},setHistoryFilter(){},setDashboardFilter(){},$:()=>({open:false}),document:{querySelectorAll:q=>q==='.page'?pages:nav},attachments:{refreshStatus(){calls.push('drive')}},loadMembers(){calls.push('users')},window:{scrollTo(){}}};
vm.createContext(context);vm.runInContext(app.slice(app.indexOf('function go(p){'),app.indexOf("document.querySelectorAll('[data-go]')")),context);
for(const p of ['settingsTheme','settingsUsers','settingsSync','settingsExport','categories']){
 context.go(p);assert.equal(pages.find(n=>n.id===p).hidden,false);assert.equal(pages.filter(n=>!n.hidden).length,1);assert.equal(nav[3].classList.active,true);
}
assert.deepEqual(calls,['users','drive','export']);
context.api.me.role='member';context.go('settings');context.go('categories');assert.equal(context.page,'settings');
console.log('PASS: compact settings menu, retained controls, persistent themes, header toggle, navigation, admin guard, cache version.');
