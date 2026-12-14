import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

function acceptsGzip(value){
 const items=String(value||'').toLowerCase().split(',').map(s=>s.trim().split(/\s*;\s*/));
 const item=items.find(([alg])=>alg==='gzip')||items.find(([alg])=>alg==='*');
 if(!item)return false;
 const quality=item.slice(1).find(p=>p.startsWith('q='));
 return !quality||Number(quality.slice(2))>0;
}

// Never compress account pages, login responses, API payloads or APK downloads here.
export function publicResponse(req,res,text,type,asset=false){
 const plain=Buffer.from(text);
 const headers={'Content-Type':type,'Vary':'Accept-Encoding'};
 if(asset){
  headers['Cache-Control']='public, max-age=0, must-revalidate';
  const tag='W/"'+createHash('sha256').update(plain).digest('hex')+'"';
  headers.ETag=tag;
  if(req.headers['if-none-match']===tag){res.writeHead(304,headers);res.end();return}
 }
 const zip=plain.length>=1024&&acceptsGzip(req.headers['accept-encoding']);
 const body=zip?gzipSync(plain,{level:4}):plain;
 if(zip)headers['Content-Encoding']='gzip';
 headers['Content-Length']=body.length;
 res.writeHead(200,headers);res.end(body);
}
