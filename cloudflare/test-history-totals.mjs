import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {humanDate,rupiah} from '../model.js';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const node=(tag,cls,text)=>({tag,cls,text,children:[],append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n}});
const list=node('div','history-list'),ctx={el:node,$:()=>list,humanDate,rupiah,txRow:t=>node('button','tx',t.detail),empty:()=>list.replaceChildren()};
vm.createContext(ctx);vm.runInContext(app.slice(app.indexOf('function transactions('),app.indexOf('function clearCategoryDrilldown(')),ctx);
const row=(date,amount,detail='')=>({date,amount,detail});
const records=[row('2026-12-29',50000),row('2026-12-28',50000),...[50000,5400,50000,50000,10000,50000].map(a=>row('2026-12-27',a))];
function totals(){return list.children.map(n=>Array.from(n.children[0].children,c=>c.text))}
ctx.transactions('historyList',records);assert.deepEqual(totals(),[['Total Rp 50.000','29 Desember 2026'],['Total Rp 50.000','28 Desember 2026'],['Total Rp 215.400','27 Desember 2026']]);
ctx.transactions('historyList',records.slice(0,3),records);assert.deepEqual(totals().at(-1),['Total Rp 215.400','27 Desember 2026']);assert.equal(list.children.at(-1).children.length,2);
ctx.transactions('historyList',records.slice(2,4));assert.deepEqual(totals(),[['Total Rp 55.400','27 Desember 2026']]);
ctx.transactions('historyList',[]);assert.equal(list.children.length,0);
assert.match(app,/transactions\('historyList',filtered\.slice\(0,shown\),filtered\)/);
console.log('PASS: daily totals, independent dates, filtered/search results, pagination, empty history.');
