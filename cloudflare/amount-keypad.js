// Integer-rupiah calculator. No eval; exact fractions retain precision through division.
const limit=BigInt(Number.MAX_SAFE_INTEGER);
const maxLength=80;
const numberFormat=new Intl.NumberFormat('id-ID');
const gcd=(a,b)=>{a=a<0n?-a:a;while(b){const t=a%b;a=b;b=t}return a||1n};
function fraction(n,d=1n){if(!d)throw Error('Tidak bisa dibagi dengan nol.');if(d<0n){n=-n;d=-d}const g=gcd(n,d);return [n/g,d/g]}
const combine=(a,op,b)=>{
 if(op==='+')return fraction(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
 if(op==='-')return fraction(a[0]*b[1]-b[0]*a[1],a[1]*b[1]);
 if(op==='*')return fraction(a[0]*b[0],a[1]*b[1]);
 return fraction(a[0]*b[1],a[1]*b[0]);
};
export function evaluateAmount(expr){
 const value=String(expr);
 if(!value)return {amount:null,empty:true,rounded:false};
 if(value.length>maxLength||!/^\d+(?:[+*/-]\d+)*$/.test(value))throw Error('Lengkapi perhitungan terlebih dahulu.');
 const parts=value.match(/\d+|[+*/-]/g);
 const read=s=>{const n=BigInt(s);if(n>limit)throw Error('Nominal terlalu besar.');return fraction(n)};
 let result=fraction(0n),term=read(parts[0]),op='+';
 for(let i=1;i<parts.length;i+=2){const next=read(parts[i+1]),operator=parts[i];if(operator==='*'||operator==='/')term=combine(term,operator,next);else{result=combine(result,op,term);op=operator;term=next}}
 const [n,d]=combine(result,op,term);
 if(n<0n)throw Error('Nominal tidak boleh negatif.');
 const rounded=n%d!==0n,amount=(n*2n+d)/(2n*d);
 if(amount>limit)throw Error('Nominal terlalu besar.');
 return {amount:Number(amount),empty:false,rounded};
}
export function displayExpression(expr){return String(expr).replace(/\d+/g,s=>s.replace(/\B(?=(\d{3})+(?!\d))/g,'.')).replace(/\*/g,' × ').replace(/\//g,' ÷ ').replace(/\+/g,' + ').replace(/-/g,' − ')}
export function createAmountKeypad({input,dialog,expressionEl,resultEl,hintEl,doneBtn,canOpen=()=>true}){
 let expression='',replaceNext=false;
 function render(){
  expressionEl.textContent=displayExpression(expression)||'0';
  try{
   const r=evaluateAmount(expression);
   resultEl.textContent='Rp '+numberFormat.format(r.amount??0);
   hintEl.textContent=r.rounded?'Dibulatkan ke rupiah terdekat.':r.amount===0&&!r.empty?'Nominal harus lebih dari Rp 0.':'';
   doneBtn.disabled=!r.empty&&!(r.amount>0);
  }catch(e){resultEl.textContent='—';hintEl.textContent=e.message;doneBtn.disabled=true;}
 }
 function open(){
  if(dialog.open||input.disabled||!canOpen())return;
  expression=input.value.replace(/[^0-9]/g,'');replaceNext=!!expression;render();dialog.showModal();
 }
 function cancel(){if(dialog.open)dialog.close()}
 function finish(){
  if(!dialog.open||input.disabled||!canOpen())return false;
  try{const r=evaluateAmount(expression);if(!r.empty&&r.amount<=0)return false;
   input.value=r.empty?'':numberFormat.format(r.amount);cancel();return true;
  }catch{return false}
 }
 function press(key){
  if(!dialog.open||input.disabled||!canOpen())return;
  if(key==='done'){finish();return}
  if(key==='cancel'){cancel();return}
  if(key==='clear'){expression='';replaceNext=false;}
  else if(key==='backspace'){expression=expression.slice(0,-1);replaceNext=false;}
  else if(key==='='){
   try{const r=evaluateAmount(expression);if(r.amount>0){
    // Keep an exact fractional expression if rounding would change a subsequent calculation.
    if(!r.rounded){expression=String(r.amount);replaceNext=true;}
   }}catch{}
  }else if(/^(?:\d|00)$/.test(key)){
   if(replaceNext)expression='';replaceNext=false;
   if(expression.length+key.length<=maxLength)expression=(expression+key).replace(/(^|[+*/-])0+(?=\d)/g,'$1');
  }else if(/^[+*/-]$/.test(key)&&expression){
   replaceNext=false;
   if(/\d$/.test(expression)&&expression.length<maxLength)expression+=key;
   else if(/[+*/-]$/.test(expression))expression=expression.slice(0,-1)+key;
  }
  render();
 }
 input.addEventListener('click',open);
 input.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '||/^\d$/.test(e.key)){e.preventDefault();open();if(/^\d$/.test(e.key))press(e.key)}});
 function dismiss(){if(!finish())cancel()}
 dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
 dialog.addEventListener('keydown',e=>{
  const k=e.key;
  if(k==='Enter'&&e.target?.tagName!=='BUTTON'){e.preventDefault();press('=')}
  else if(k==='Backspace'||k==='Delete'||/^[\d+*/=\-]$/.test(k)){e.preventDefault();press(k==='Backspace'?'backspace':k==='Delete'?'clear':k)}
 });
 for(const button of dialog.querySelectorAll('[data-calc-key]'))button.onclick=()=>press(button.dataset.calcKey);
 return {open,cancel,dismiss,isOpen:()=>dialog.open,press,finish};
}
