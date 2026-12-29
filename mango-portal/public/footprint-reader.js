/* Classic worker. No user-controlled URL ever leaves this worker as a request. */
'use strict';
importScripts('./footprint-decoder.js');

function dimensions(buffer) {
  const b = new DataView(buffer);
  if (b.byteLength < 24) throw new Error();
  if (b.getUint32(0) === 0x89504e47 && b.getUint32(4) === 0x0d0a1a0a &&
      b.getUint32(8) === 13 && b.getUint32(12) === 0x49484452) {
    return [b.getUint32(16), b.getUint32(20)];
  }
  if (b.getUint16(0) !== 0xffd8) throw new Error();
  let p = 2;
  while (p+9 < b.byteLength && b.getUint8(p) === 255) {
    while (p < b.byteLength && b.getUint8(p) === 255) p++;
    const marker = b.getUint8(p++);
    const length = b.getUint16(p);
    if (length < 2 || p+length > b.byteLength || marker === 0xda) break;
    if ([0xc0,0xc1,0xc2].includes(marker) && length >= 8)
      return [b.getUint16(p+5),b.getUint16(p+3)];
    p += length;
  }
  throw new Error();
}

function decode(image) {
  const scale = Math.min(1, 1500 / Math.max(image.width,image.height));
  const w=Math.round(image.width*scale), h=Math.round(image.height*scale);
  const surface=new OffscreenCanvas(w,h);
  const ctx=surface.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,w,h);
  ctx.drawImage(image,0,0,w,h);
  const hits=[];
  const scan=(left,top,width,height)=>{
    if (width<28 || height<28 || hits.length>=6) return false;
    const {data}=ctx.getImageData(left,top,width,height);
    const match=self.jsQR(data,width,height,{inversionAttempts:'attemptBoth'});
    if(!match) return false;
    const pos=match.location;
    const corners=[pos.topLeftCorner,pos.topRightCorner,pos.bottomLeftCorner,pos.bottomRightCorner];
    const xs=corners.map(p=>p.x+left), ys=corners.map(p=>p.y+top);
    const x=Math.max(0,Math.floor(Math.min(...xs))), y=Math.max(0,Math.floor(Math.min(...ys)));
    const right=Math.min(w,Math.ceil(Math.max(...xs))), bottom=Math.min(h,Math.ceil(Math.max(...ys)));
    if(!(right>x && bottom>y))return false;
    ctx.fillRect(x-2,y-2,right-x+4,bottom-y+4);
    const xp=Math.round((x+right)*50/w), yp=Math.round((y+bottom)*50/h);
    if(hits.some(o=>Math.abs(o.x-xp)<3&&Math.abs(o.y-yp)<3))return false;
    hits.push({x:xp,y:yp,text:match.data});
    return true;
  };
  while(scan(0,0,w,h)) { /* Mask the last region before looking for others. */ }
  // Separate adjacent symbols if their alignment patterns confused the full-frame pass.
  if (hits.length<2) {
    for(const f of [0,0.44])scan(Math.floor(f*w),0,Math.floor(w*0.56),h);
    for(const f of [0,0.44])scan(0,Math.floor(f*h),w,Math.floor(h*0.56));
  }
  return hits.sort((a,b)=>Math.abs(a.y-b.y)>10?a.y-b.y:a.x-b.x);
}

self.onmessage=async({data:file})=>{
  let image;
  try {
    if (!(file instanceof Blob) || file.size>8*1024*1024) throw new Error();
    const [w,h]=dimensions(await file.slice(0,512*1024).arrayBuffer());
    if(w<28 || h<28 || w*h>16000000 || Math.max(w,h)>8192)throw new Error();
    image=await createImageBitmap(file);
    if (image.width*image.height!==w*h) throw new Error();
    self.postMessage({hits:decode(image)});
  } catch { self.postMessage({error:true}); }
  finally { image?.close(); }
};
