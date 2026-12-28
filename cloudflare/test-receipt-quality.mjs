import assert from 'node:assert/strict';
import {detectReceiptRect,cropPixels,adaptiveReceiptPixels,enhanceReceiptPixels} from '../dist/receipt-image.js';
import {parseReceipt,chooseReceiptReading} from '../dist/receipt-parser.js';
const w=180,h=240,pixels=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=(y*w+x)*4;const paper=x>=43&&x<138&&y>=62&&y<225;const ink=paper&&y%13===2&&x%8<4;
 pixels[i]=paper?(ink?85:220):50;pixels[i+1]=paper?(ink?85:223):75;pixels[i+2]=paper?(ink?85:226):65;pixels[i+3]=255;
}
const rect=detectReceiptRect(pixels,w,h);assert.ok(rect);const r=cropPixels(rect,w,h);
assert.ok(r.x<=43&&r.y<=62&&r.x+r.w>=138&&r.y+r.h>=225);assert.ok(r.w<w&&r.h<h);
assert.equal(detectReceiptRect(new Uint8ClampedArray(w*h*4).fill(255),w,h),null);
const shade=new Uint8ClampedArray(100*60*4);
for(let y=0;y<60;y++)for(let x=0;x<100;x++){const i=(y*100+x)*4,v=140+Math.floor(x*.8)-(x>=40&&x<44?55:0);shade[i]=shade[i+1]=shade[i+2]=v;shade[i+3]=255;}
adaptiveReceiptPixels(shade,100,60);assert.equal(shade[(30*100+42)*4],0);assert.equal(shade[(30*100+55)*4],255);
console.log('PASS: automatic paper crop encloses receipt, ignores uniform background, adaptive local threshold detects dark text despite uneven illumination.');
