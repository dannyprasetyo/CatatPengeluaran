// All image processing happens locally. Crop coordinates are normalized to the original photo.
export function cropRect(a,b){
 const clamp=n=>Math.max(0,Math.min(1,n));
 const x=clamp(Math.min(a.x,b.x)),y=clamp(Math.min(a.y,b.y)),r=clamp(Math.max(a.x,b.x)),d=clamp(Math.max(a.y,b.y));
 return {x,y,w:r-x,h:d-y};
}
export function cropPixels(rect,width,height){
 const x=Math.max(0,Math.min(width-1,Math.floor(rect.x*width))),y=Math.max(0,Math.min(height-1,Math.floor(rect.y*height)));
 return {x,y,w:Math.max(1,Math.min(width-x,Math.ceil(rect.w*width))),h:Math.max(1,Math.min(height-y,Math.ceil(rect.h*height)))};
}
export function enhanceReceiptPixels(data){
 const hist=new Uint32Array(256);
 for(let i=0;i<data.length;i+=4){const n=Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);hist[n]++;data[i]=data[i+1]=data[i+2]=n;}
 const count=data.length/4;let low=0,high=255,sum=0;
 for(let i=0;i<256;i++){sum+=hist[i];if(sum>=count*.025){low=i;break}}
 sum=0;for(let i=255;i>=0;i--){sum+=hist[i];if(sum>=count*.025){high=i;break}}
 if(high-low<24)return data;
 for(let i=0;i<data.length;i+=4){const n=Math.max(0,Math.min(255,Math.round((data[i]-low)*255/(high-low))));data[i]=data[i+1]=data[i+2]=n;}
 return data;
}
export async function prepareReceiptCrop(image,rect,enhance=true){
 const width=image.naturalWidth,height=image.naturalHeight;if(!width||!height)throw Error('Foto belum siap. Coba lagi.');
 const region=cropPixels(rect,width,height);if(region.w<32||region.h<32)throw Error('Area potong terlalu kecil.');
 const scale=Math.min(3,3200/Math.max(region.w,region.h),Math.sqrt(3500000/(region.w*region.h)),Math.max(1,1500/region.w));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(region.w*scale));canvas.height=Math.max(1,Math.round(region.h*scale));
 const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:enhance});if(!ctx)throw Error('Pemrosesan foto tidak tersedia.');
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(image,region.x,region.y,region.w,region.h,0,0,canvas.width,canvas.height);
 if(enhance){const frame=ctx.getImageData(0,0,canvas.width,canvas.height);if(enhance==='adaptive')adaptiveReceiptPixels(frame.data,canvas.width,canvas.height);else enhanceReceiptPixels(frame.data);ctx.putImageData(frame,0,0)}
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Foto hasil potong belum dapat dibuat.');
 return blob;
}
// Find a bright, low-saturation connected paper region in a small preview.
// This is a heuristic, used only as an alternative OCR pass; never changes the attachment.
export function detectReceiptRect(data,width,height){
 const n=width*height,mask=new Uint8Array(n),queue=new Int32Array(n);
 for(let i=0;i<n;i++){const j=i*4,r=data[j],g=data[j+1],b=data[j+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b);if((r+g+b)/3>=140&&hi-lo<=55)mask[i]=1;}
 let best=null,score=0;
 for(let i=0;i<n;i++){
  if(!mask[i])continue;mask[i]=0;let head=0,end=1,minX=i%width,maxX=minX,minY=Math.floor(i/width),maxY=minY;queue[0]=i;
  while(head<end){const k=queue[head++],x=k%width,y=Math.floor(k/width);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   for(const p of [x>0?k-1:-1,x<width-1?k+1:-1,y>0?k-width:-1,y<height-1?k+width:-1])if(p>=0&&mask[p]){mask[p]=0;queue[end++]=p;}
  }
  const w=maxX-minX+1,h=maxY-minY+1,area=w*h,frac=area/n,fill=end/area,aspect=w/h;
  if(frac<.045||frac>.88||fill<.48||aspect<.22||aspect>1.65||minX===0&&maxX===width-1||minY===0&&maxY===height-1)continue;
  const cx=(minX+w/2)/width,cy=(minY+h/2)/height,center=1-Math.min(.8,Math.hypot(cx-.5,cy-.5));
  const val=end*fill*center;if(val<=score)continue;
  score=val;const dx=Math.max(2,w*.10),dy=Math.max(2,h*.09);
  best=cropRect({x:(minX-dx)/width,y:(minY-dy)/height},{x:(maxX+1+dx)/width,y:(maxY+1+dy)/height});
 }
 return best;
}
export function adaptiveReceiptPixels(data,width,height){
 if(data.length!==width*height*4)return enhanceReceiptPixels(data);
 const stride=width+1,integral=new Uint32Array(stride*(height+1));
 for(let y=0;y<height;y++){let sum=0;for(let x=0;x<width;x++){const i=(y*width+x)*4,n=Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);data[i]=data[i+1]=data[i+2]=n;sum+=n;integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;}}
 const radius=Math.max(8,Math.min(35,Math.round(width/75)));
 for(let y=0;y<height;y++){const t=Math.max(0,y-radius),b=Math.min(height,y+radius+1);for(let x=0;x<width;x++){const l=Math.max(0,x-radius),r=Math.min(width,x+radius+1),avg=(integral[b*stride+r]-integral[t*stride+r]-integral[b*stride+l]+integral[t*stride+l])/((b-t)*(r-l)),i=(y*width+x)*4;
  const v=data[i]<avg-12?0:255;data[i]=data[i+1]=data[i+2]=v;}}
 return data;
}
export async function receiptImage(url){return new Promise((resolve,reject)=>{const img=new Image();const timer=setTimeout(()=>reject(Error('Foto belum siap.')),10000);img.onload=()=>{clearTimeout(timer);resolve(img)};img.onerror=()=>{clearTimeout(timer);reject(Error('Foto belum siap.'))};img.src=url;});}
export function autoReceiptCrop(image){
 const ratio=Math.min(1,240/Math.max(image.naturalWidth,image.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(image.naturalWidth*ratio));c.height=Math.max(1,Math.round(image.naturalHeight*ratio));const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,c.width,c.height);return detectReceiptRect(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height);
}
