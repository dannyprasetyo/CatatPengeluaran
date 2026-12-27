// Test real frontend background-save control flow with a delayed mock server and DOM stubs.
// Run after node cloudflare/build.mjs.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {serial,sameRow} from '../model.js';
import {applyCommittedChange,BrowserSheets} from '../dist/browser-sheets.js';

const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('// A background job stays in memory'),source.indexOf('async function mutate(action,success)'));
assert.ok(block.includes('runBackgroundSave'));
const elements=new Map(),element=id=>{
 if(!elements.has(id))elements.set(id,{hidden:true,disabled:false,open:false,textContent:'',classList:{toggle(){}},close(){this.open=false},showModal(){this.open=true}});
 return elements.get(id);
};
const values=[serial('2026-12-27'),'Kantor','Mock transaction',12000,'','Desember 2026'];
let calls=[],requests=[],remote=[],toasts=[],attachmentJobs=[],photoDraft=[];
const deferred=(args)=>{
 let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
 calls.push(args);requests.push({resolve,reject});return promise;
};
const api={staging:{active:true,pending:0},me:{name:'Danny'},meta:{title:'Fixture',tableName:'Pengeluaran'},
 add:(values,id)=>deferred({values,id}),edit:(target,values)=>deferred({target,values}),remove:target=>deferred({target})};
const context={attachments:{capture:()=>photoDraft,enqueue(tx,files){attachmentJobs.push({tx,files})},pending:()=>false},api,saveJob:null,working:false,needsSync:false,refreshGeneration:0,stageRefreshTimer:null,items:[],page:'dashboard',edit:null,draftId:null,
 $:element,set:(id,v)=>element(id).textContent=v,clearTimeout(){},window:{addEventListener(){}},
 toast:(text,error=false,pending=false)=>toasts.push({text,error,pending}),
 busy:(value,label,overlay=true)=>{context.working=value;context.blockingOverlay=value&&overlay},
 load:async()=>{context.items=remote.map(t=>({...t}));context.needsSync=false},
 fail:()=>{context.saveJob=null},sameRow,applyCommittedChange,updateCats(){},renderUserFields(){},renderDash(){},renderHistory(){},renderCategoryDetail(){},renderStaging(){},queueStageRefresh(){}};
vm.createContext(context);vm.runInContext(block,context);
const flush=()=>new Promise(r=>setImmediate(r));
const id=crypto.randomUUID(),change={id,seq:1,rev:1,state:'pending',data:[...values,'Danny']};
element('editor').open=true;context.draftId=id;photoDraft=[{id:'photo-fixture',file:'photo'}];
context.sendBackgroundSave('add',null,values,id,'Transaksi tersimpan.');
// Pending notice is synchronous, even though the mocked request has not resolved.
assert.equal(element('editor').open,false);assert.equal(context.blockingOverlay,false);assert.equal(context.working,true);
assert.equal(toasts.at(-1).pending,true);assert.match(toasts.at(-1).text,/Sedang menyimpan/);assert.equal(context.items.length,0);assert.equal(attachmentJobs.length,0);
assert.equal(requests.length,1);assert.equal(element('saveNotice').hidden,false);
requests[0].resolve({ok:true,change});await flush();
assert.equal(context.working,false);assert.equal(context.saveJob,null);assert.equal(context.items.length,1);assert.deepEqual(attachmentJobs,[{tx:id,files:photoDraft}]);photoDraft=[];
assert.match(toasts.at(-1).text,/Transaksi tersimpan/);assert.equal(element('saveNotice').hidden,true);
// Simulate a lost acknowledgement after the server accepted the transaction.
const id2=crypto.randomUUID(),change2={...change,id:id2,seq:2};
element('editor').open=true;context.draftId=id2;context.sendBackgroundSave('add',null,values,id2,'Transaksi tersimpan.');
requests[1].reject(new Error('lost acknowledgement'));await flush();
assert.equal(context.saveJob.status,'uncertain');assert.equal(element('retryBackgroundSave').disabled,false);assert.equal(context.items.length,1);
element('retryBackgroundSave').onclick();assert.equal(calls[2].id,id2);
requests[2].resolve({ok:true,change:change2});await flush();
assert.equal(context.items.length,2);assert.equal(context.saveJob,null);
// A definitive validation error restores the form for correction.
const id3=crypto.randomUUID();element('editor').open=true;context.draftId=id3;context.sendBackgroundSave('add',null,values,id3,'Transaksi tersimpan.');
requests[3].reject(Object.assign(new Error('Kategori tidak valid'),{status:400}));await flush();
assert.equal(context.saveJob,null);assert.equal(element('editor').open,true);assert.equal(context.draftId,id3);assert.equal(context.needsSync,false);
// Lost response can also be resolved by checking the committed data.
element('editor').open=true;const id4=crypto.randomUUID(),change4={...change,id:id4,seq:3};context.draftId=id4;
context.sendBackgroundSave('add',null,values,id4,'Transaksi tersimpan.');requests[4].reject(new Error('lost'));await flush();
remote=applyCommittedChange(context.items,change4).items;await context.reviewBackgroundSave();
assert.equal(context.saveJob,null);assert.equal(context.items.length,3);
// Verified missing record may be corrected using the same UUID.
element('editor').open=true;const id5=crypto.randomUUID();context.draftId=id5;
context.sendBackgroundSave('add',null,values,id5,'Transaksi tersimpan.');requests[5].reject(new Error('lost'));await flush();
await context.reviewBackgroundSave();assert.equal(context.saveJob.reviewed,true);
assert.equal(element('reopenBackgroundSave').hidden,false);element('reopenBackgroundSave').onclick();assert.equal(element('editor').open,true);assert.equal(context.draftId,id5);
// Request is sent with keepalive and the exact UUID, not a new one.
const client=new BrowserSheets();client.staging={active:true};
globalThis.fetch=async (url,options)=>{assert.equal(options.keepalive,true);assert.equal(JSON.parse(options.body).id,id5);return new Response(JSON.stringify({ok:true,change}),{status:200})};
await client.add(values,id5);
console.log('PASS: form closes before acknowledgement, distinct pending/success, retained UUID for retry, validation recovery, lost response review, and keepalive.');
