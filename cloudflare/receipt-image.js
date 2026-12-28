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
 const scale=Math.min(3,3200/Math.max(region.w,region.h),Math.max(1,1200/region.w));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(region.w*scale));canvas.height=Math.max(1,Math.round(region.h*scale));
 const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:enhance});if(!ctx)throw Error('Pemrosesan foto tidak tersedia.');
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(image,region.x,region.y,region.w,region.h,0,0,canvas.width,canvas.height);
 if(enhance){const frame=ctx.getImageData(0,0,canvas.width,canvas.height);enhanceReceiptPixels(frame.data);ctx.putImageData(frame,0,0)}
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Foto hasil potong belum dapat dibuat.');
 return blob;
}
