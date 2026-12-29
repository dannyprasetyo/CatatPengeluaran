// Exercise the real picker controller against minimal DOM doubles; no live data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDropdowns,visibleOptions,dropdownGeometry} from './dropdowns.js';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const selectIds=[...html.matchAll(/<select id="([^"]+)"/g)].map(m=>m[1]);
assert.equal(selectIds.length,21);
class Element {
 constructor(tag,id=''){this.tag=tag;this.id=id;this.style={};this.offsetHeight=280;this.children=[];this.attrs={};this.dataset={};this.handlers={};this.value='';this.disabled=false;this.hidden=false;this.open=false;this.isConnected=true;this.textContent='';this.className='';this.classList={toggle:(name,yes)=>{const s=new Set(this.className.split(' ').filter(Boolean));yes?s.add(name):s.delete(name);this.className=[...s].join(' ')}}}
 append(...els){for(const e of els){if(e.parent)e.parent.children=e.parent.children.filter(n=>n!==e);e.parent=this;this.children.push(e)}}
 replaceChildren(...els){this.children=[];this.append(...els)}
 after(e){e.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this)+1,0,e)}
 before(e){e.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this),0,e)}
 setAttribute(k,v){this.attrs[k]=String(v)} removeAttribute(k){delete this.attrs[k]}
 addEventListener(t,fn){(this.handlers[t]??=[]).push(fn)}
 dispatchEvent(ev){for(const fn of this.handlers[ev.type]||[])fn(ev)}
 focus(){focused=this}scrollIntoView(){}
 get options(){return this.children.filter(n=>n.tag==='option')}
 get text(){return this.textContent}get label(){return this.textContent}
 get selected(){return this.parent?.value===this.value}
 closest(selector){if(selector==='optgroup[disabled]')return null;return this.hidden||this.tag==='dialog'&&!this.open?this:this.parent?.closest(selector)||null}
 querySelector(selector){const all=flatten(this);if(selector==='button')return all.find(n=>n.tag==='button');if(selector==='[aria-pressed="true"]')return all.find(n=>n.attrs['aria-pressed']==='true');return null}
 get parentElement(){return this.parent}
 getBoundingClientRect(){return {left:22,right:170,top:180,bottom:228,width:148,height:48}}
}
class Dialog extends Element{showModal(){this.open=true}close(){this.open=false}}
let focused=null;
const flatten=e=>[e,...e.children.flatMap(flatten)];
const body=new Element('body'),editor=new Dialog('dialog','editor');
body.append(editor);
let calls=0;
const defs={
 exportUser:[['all','Semua pengguna'],['name:Danny','Danny']],exportPeriod:[['month','Bulan ini'],['all','Semua waktu']],exportMonth:[['01','Januari'],['05','Mei']],exportYear:[['2026','2026']],exportCategory:[['','Semua kategori'],['Parkir','Parkir']],exportSubcategory:[['','Semua subkategori'],['Bensin','Bensin']],
 importCreator:[['Danny','Danny'],['Sissy','Sissy']],importEditCategory:[['','Pilih kategori'],['Transportasi','Transportasi']],importEditSubcategory:[['','Tanpa subkategori'],['Bensin','Bensin']],
 period:[['month','Bulan ini'],['year','Tahun ini']],monthChoice:[['01','Januari'],['05','Mei']],yearChoice:[['2026','2026'],['2025','2025']],historyMonthChoice:[['01','Januari'],['05','Mei']],historyYearChoice:[['2026','2026'],['2025','2025']],
 dashUser:[['','Semua data'],['self','Data saya'],['name:Sissy','Sissy']],historyUser:[['','Semua data'],['name:Sissy','Sissy']],insightUser:[['','Semua data'],['self','Data saya']],
 subcategory:[['','Tanpa subkategori'],['Bensin','Bensin']],historySubcategory:[['','Semua subkategori'],['Bensin','Bensin']],historyCat:[['','Semua kategori'],['Parkir','🅿️ Parkir']],category:[['','Pilih kategori',true],['Kantor','🏢 Kantor'],['Parkir','🅿️ Parkir'],['Lama','Kategori lama',true]]
};
function option([value,label,disabled=false]){const o=new Element('option');o.value=value;o.textContent=label;o.disabled=disabled;return o}
for(const id of selectIds){
 const select=new Element('select',id),label=new Element('label');select.labels=[label];select.append(...defs[id].map(option));select.value=defs[id][0][0];label.append(select);
 (id==='category'?editor:body).append(label);
 select.addEventListener('change',()=>calls++);
}
const account=new Element('input','account'),accountOptions=new Element('datalist','accountOptions');
account.attrs.list='accountOptions';accountOptions.append(option(['BCA','BCA']),option(['Tunai','Tunai']));editor.append(account,accountOptions);
globalThis.window={innerWidth:393,innerHeight:852,addEventListener(){}};globalThis.requestAnimationFrame=fn=>setImmediate(fn);globalThis.cancelAnimationFrame=id=>clearImmediate(id);
globalThis.HTMLDialogElement=Dialog;globalThis.MutationObserver=class{observe(){}};
globalThis.document={body,createElement:t=>t==='dialog'?new Dialog(t):new Element(t),querySelectorAll:q=>q==='select'?flatten(body).filter(e=>e.tag==='select'):[],getElementById:id=>flatten(body).find(e=>e.id===id)};
const byId=id=>document.getElementById(id);
const dropdowns=createDropdowns(),sheet=byId('choiceSheet'),search=sheet.children[2],list=sheet.children[3];
for(const id of selectIds){assert.equal(byId(id).hidden,true);assert.ok(byId(id+'ChoiceTrigger'));assert.equal(byId(id).labels[0].htmlFor,id+'ChoiceTrigger')}
const choose=id=>byId(id+'ChoiceTrigger').onclick();
const pick=value=>list.children.find(x=>x.dataset.value===value).onclick();
choose('historyMonthChoice');assert.equal(sheet.open,true);assert.equal(sheet.dataset.side,'below');assert.equal(sheet.style.top,'234px');assert.equal(sheet.style.left,'22px');assert.equal(sheet.style.width,'300px');assert.equal(search.hidden,true);assert.equal(list.className.includes('choice-grid'),true);
pick('05');assert.equal(byId('historyMonthChoice').value,'05');assert.equal(calls,1);assert.equal(sheet.open,false);assert.equal(byId('historyMonthChoiceChoiceTrigger').children[0].textContent,'Mei');
byId('historyMonthChoice').value='01';dropdowns.sync();assert.equal(byId('historyMonthChoiceChoiceTrigger').children[0].textContent,'Januari');
choose('historyYearChoice');pick('2025');assert.equal(byId('historyYearChoice').value,'2025');
choose('yearChoice');assert.ok(list.className.includes('choice-grid'));assert.equal(search.hidden,true);pick('2025');assert.equal(byId('yearChoice').value,'2025');assert.equal(byId('yearChoiceChoiceTrigger').children[0].textContent,'2025');
choose('dashUser');pick('name:Sissy');assert.equal(byId('dashUser').value,'name:Sissy');
choose('historyCat');pick('');assert.equal(byId('historyCat').value,'');
choose('period');sheet.dispatchEvent(new Event('cancel',{cancelable:true}));assert.equal(sheet.open,false);assert.equal(byId('period').value,'month');
editor.showModal();
choose('category');assert.equal(editor.open,true);assert.equal(sheet.open,true);assert.equal(search.hidden,false);assert.equal(list.children.some(e=>e.dataset.value==='Lama'),false);
search.value='park';search.dispatchEvent(new Event('input'));assert.equal(list.children.length,1);pick('Parkir');assert.equal(byId('category').value,'Parkir');assert.equal(editor.open,true);assert.equal(sheet.open,false);
byId('category').value='';byId('category').dispatchEvent(new Event('invalid',{cancelable:true}));assert.equal(sheet.open,true);dropdowns.close();
byId('category').disabled=true;dropdowns.sync();assert.equal(byId('categoryChoiceTrigger').disabled,true);choose('category');assert.equal(sheet.open,false);
byId('category').disabled=false;byId('category').value='Lama';dropdowns.sync();assert.match(byId('categoryChoiceTrigger').children[0].textContent,/Kategori lama/);
choose('category');assert.equal(list.children.some(e=>e.dataset.value==='Lama'),false);dropdowns.close();
assert.equal(account.attrs.list,undefined);choose('account');search.value='tun';search.dispatchEvent(new Event('input'));pick('Tunai');assert.equal(account.value,'Tunai');account.value='Rekening manual';dropdowns.sync();assert.equal(account.value,'Rekening manual');
accountOptions.replaceChildren();dropdowns.sync();assert.equal(byId('accountChoiceTrigger').disabled,true);
assert.equal(visibleOptions([{value:'a',label:'A',disabled:true},{value:'b',label:'B',disabled:false}],'b').length,1);
assert.equal(focused,byId('accountChoiceTrigger'));
console.log('PASS: all 21 native selects enhanced, initial/changed selection and change events, calendar grid, search, reference-only categories, legacy edit, validation, disable, cancellation, nested editor, optional manual account.');

// Geometry stays anchored when possible, chooses the other side or scrolls if space is limited.
const vp={left:0,top:0,width:393,height:852};
const rect=(left,top,width=155,height=48)=>({left,top,width,height,right:left+width,bottom:top+height});
assert.deepEqual(dropdownGeometry(rect(22,100),vp,260,300),{left:22,top:154,width:300,maxHeight:260,side:'below'});
assert.equal(dropdownGeometry(rect(22,750),vp,300,300).side,'above');
assert.equal(dropdownGeometry(rect(250,750),vp,300,300).left,85);
const compact=dropdownGeometry(rect(22,310),{left:0,top:0,width:320,height:600},430,300);
assert.equal(compact.side,'above');assert.ok(compact.maxHeight<=296);assert.ok(compact.top>=8);
const wide=dropdownGeometry(rect(100,120,560),{left:0,top:0,width:1024,height:768},300);
assert.equal(wide.width,440);assert.equal(wide.left,100);
const keyboard=dropdownGeometry(rect(250,710),{left:0,top:200,width:360,height:320},420,300,180);
assert.ok(keyboard.top>=208&&keyboard.top+keyboard.maxHeight<=512&&keyboard.left+keyboard.width<=352);
const tiny=dropdownGeometry(rect(130,90),{left:0,top:0,width:200,height:180},400,300,180);
assert.ok(tiny.top>=8&&tiny.top+tiny.maxHeight<=172&&tiny.left+tiny.width<=192);
console.log('PASS: field-anchored floating position, above/below flip, viewport edge clamp, short/keyboard viewport and desktop.');
