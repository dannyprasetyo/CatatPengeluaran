// A same-document history guard prevents Android Back from skipping out of CatKeu.
// Native dialogs may consume Back themselves; the guard remains for the next level.
export function createBackNavigation({needsBack,backOne,historyRef=history,eventTarget=window,observe=true}){
 const key='catkeuBackGuard';let handling=false;
 historyRef.scrollRestoration='manual';
 historyRef.replaceState({...historyRef.state,[key]:false},'');
 function sync(){
  if(!handling&&needsBack()&&!historyRef.state?.[key])historyRef.pushState({...historyRef.state,[key]:true},'');
 }
 function onPop(){
  if(handling)return;
  handling=true;
  try{if(needsBack())backOne()}finally{handling=false;sync()}
 }
 eventTarget.addEventListener('popstate',onPop);
 // Includes dynamically-created dropdown dialogs, nested photo viewer, filter panels.
 const observer=observe&&typeof MutationObserver!=='undefined'?new MutationObserver(sync):null;
 observer?.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open','hidden'],childList:true});
 sync();
 return {sync,dispose(){observer?.disconnect();eventTarget.removeEventListener('popstate',onPop)}};
}
