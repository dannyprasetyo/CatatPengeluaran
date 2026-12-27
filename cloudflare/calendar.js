import {MONTHS,today,validDate} from './model.js';
import {dropdownGeometry} from './dropdowns.js';
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const dateISO=(y,m,d)=>String(y).padStart(4,'0')+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
export function calendarDays(y,m){
 const offset=(new Date(Date.UTC(y,m,1)).getUTCDay()+6)%7,total=new Date(Date.UTC(y,m+1,0)).getUTCDate();
 return Array.from({length:Math.ceil((offset+total)/7)*7},(_,i)=>i<offset||i>=offset+total?null:dateISO(y,m,i-offset+1))
}
export function shiftMonth(y,m,step){
 const d=new Date(Date.UTC(y,m+step,1));return [d.getUTCFullYear(),d.getUTCMonth()]
}
export function createCalendars(){
 if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return {sync(){},close(){}};
 const entries=[],dialog=node('dialog','choice-sheet catkeu-calendar');dialog.id='calendarDialog';dialog.setAttribute('aria-label','Pilih tanggal');
 const head=node('div','calendar-top'),title=node('h2','','Pilih tanggal'),closeBtn=node('button','choice-close','×');
 closeBtn.type='button';closeBtn.setAttribute('aria-label','Tutup kalender');head.append(title,closeBtn);
 const nav=node('div','calendar-nav'),prev=node('button','calendar-arrow','‹'),center=node('button','calendar-center'),next=node('button','calendar-arrow','›');
 for(const b of [prev,center,next])b.type='button';
 prev.setAttribute('aria-label','Sebelumnya');next.setAttribute('aria-label','Berikutnya');center.setAttribute('aria-label','Pilih bulan dan tahun');nav.append(prev,center,next);
 const grid=node('div','calendar-grid'),footer=node('div','calendar-footer'),todayBtn=node('button','calendar-today','Hari ini'),clearBtn=node('button','text-btn','Kosongkan');
 todayBtn.type=clearBtn.type='button';footer.append(clearBtn,todayBtn);dialog.append(head,nav,grid,footer);document.body.append(dialog);
 let active=null,y=2026,m=0,mode='days',frame=0;
 function positioned(provisional=false){
  if(!active||(!dialog.open&&!provisional))return;
  const a=active.button.getBoundingClientRect(),v=window.visualViewport,viewport={left:v?.offsetLeft||0,top:v?.offsetTop||0,width:v?.width||window.innerWidth,height:v?.height||window.innerHeight};
  const g=dropdownGeometry(a,viewport,provisional?410:dialog.scrollHeight,318,220);
  dialog.style.left=g.left+'px';dialog.style.top=g.top+'px';dialog.style.width=g.width+'px';dialog.style.maxHeight=g.maxHeight+'px';dialog.dataset.side=g.side
 }
 function schedule(){if(active&&!frame)frame=requestAnimationFrame(()=>{frame=0;positioned()})}
 function update(entry){const value=entry.source.value;entry.label.textContent=validDate(value)?value.split('-').reverse().join('/'):'Pilih tanggal';entry.button.disabled=entry.source.disabled;entry.button.setAttribute('aria-label',entry.title+': '+entry.label.textContent)}
 function sync(){for(const e of entries)update(e);if(active&&(active.source.disabled||active.button.closest('[hidden],dialog:not([open])')))close(false);else schedule()}
 function close(restore=true){const current=active;active=null;if(frame){cancelAnimationFrame(frame);frame=0}if(current)current.button.setAttribute('aria-expanded','false');if(dialog.open)dialog.close();if(restore&&current&&!current.button.disabled)current.button.focus({preventScroll:true})}
 function permitted(value){const s=active.source;return validDate(value)&&(!s.min||value>=s.min)&&(!s.max||value<=s.max)}
 function select(value){const e=active;if(!e||value&&!permitted(value))return;e.source.value=value;close();update(e);e.source.dispatchEvent(new Event('input',{bubbles:true}));e.source.dispatchEvent(new Event('change',{bubbles:true}))}
 function option(label,chosen,action,cls='calendar-day'){
  const b=node('button',cls,label);b.type='button';b.setAttribute('aria-pressed',String(chosen));b.onclick=action;return b
 }
 function render(){
  if(!active)return;
  grid.className='calendar-grid calendar-'+mode;const value=active.source.value,now=today();
  if(mode==='days'){
   center.textContent=MONTHS[m]+' '+y+' ▾';prev.disabled=y===1900&&m===0;next.disabled=y===9999&&m===11;
   const cells=['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(d=>node('span','calendar-weekday',d));
   for(const date of calendarDays(y,m)){if(!date){cells.push(node('span','calendar-blank'));continue}const b=option(String(Number(date.slice(-2))),date===value,()=>select(date));b.disabled=!permitted(date);b.classList.toggle('calendar-current',date===now);b.setAttribute('aria-label',Number(date.slice(-2))+' '+MONTHS[m]+' '+y);cells.push(b)}
   grid.replaceChildren(...cells)
  }else if(mode==='months'){
   center.textContent=y+' ▾';prev.disabled=y<=1900;next.disabled=y>=9999;
   grid.replaceChildren(...MONTHS.map((month,i)=>option(month,i===m,()=>{m=i;mode='days';render()},'calendar-period')))
  }else{
   const first=Math.floor(y/12)*12;center.textContent=Math.max(1900,first)+' – '+Math.min(9999,first+11);prev.disabled=first<=1900;next.disabled=first+11>=9999;
   grid.replaceChildren(...Array.from({length:12},(_,i)=>first+i).filter(n=>n>=1900&&n<=9999).map(n=>option(String(n),n===y,()=>{y=n;mode='months';render()},'calendar-period')))
  }
  clearBtn.hidden=active.source.required;todayBtn.disabled=!permitted(now);positioned()
 }
 function open(e){
  if(e.source.disabled)return;if(active)close(false);
  active=e;const date=validDate(e.source.value)?e.source.value:today();y=Number(date.slice(0,4));m=Number(date.slice(5,7))-1;mode='days';title.textContent=e.title;e.button.setAttribute('aria-expanded','true');render();positioned(true);dialog.showModal();positioned();center.focus({preventScroll:true})
 }
 function move(step){if(mode==='days'){const [ny,nm]=shiftMonth(y,m,step);if(ny>=1900&&ny<=9999){y=ny;m=nm}}else y=Math.max(1900,Math.min(9999,y+step*(mode==='years'?12:1)));render()}
 prev.onclick=()=>move(-1);next.onclick=()=>move(1);center.onclick=()=>{mode=mode==='days'?'months':mode==='months'?'years':'days';render()};closeBtn.onclick=()=>close();todayBtn.onclick=()=>select(today());clearBtn.onclick=()=>select('');
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()});
 window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,true);window.visualViewport?.addEventListener('resize',schedule);window.visualViewport?.addEventListener('scroll',schedule);
 for(const source of document.querySelectorAll('input[type="date"]')){
  const entry={source,title:({date:'Tanggal transaksi',start:'Tanggal awal',end:'Tanggal akhir'})[source.id]||'Pilih tanggal'};
  const button=node('button','choice-trigger calendar-trigger'),label=node('span','choice-value'),icon=node('span','calendar-trigger-icon');button.type='button';button.id=source.id+'CalendarTrigger';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls',dialog.id);button.setAttribute('aria-expanded','false');icon.setAttribute('aria-hidden','true');button.append(label,icon);entry.button=button;entry.label=label;button.onclick=()=>open(entry);
  const labels=Array.from(source.labels||[]);source.after(button);for(const l of labels)l.htmlFor=button.id;
  source.hidden=true;source.tabIndex=-1;source.setAttribute('aria-hidden','true');source.addEventListener('change',()=>update(entry));source.addEventListener('invalid',e=>{e.preventDefault();open(entry)});entries.push(entry)
 }
 sync();return {sync,close}
}
