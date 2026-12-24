import {readFileSync} from 'node:fs';
export function validSubject(value) {
  return typeof value==='string' && value.length>0 && value.length<=255 &&
    value===value.trim() && !/[\x00-\x1f\x7f]/.test(value);
}
// A failed central lookup must never implicitly enable the local policy.
export function centralOwner(subject,file,issuer,now=Date.now()) {
  try {
    if (!validSubject(subject) || !issuer) return false;
    const url=new URL(issuer);
    if (url.protocol!=='https:' || url.username || url.password || url.hash || url.search) return false;
    const data=JSON.parse(readFileSync(file,'utf8'));
    return data.issuer===issuer && Number.isSafeInteger(data.expires) &&
      data.expires*1000>now && data.expires*1000<=now+120000 &&
      Array.isArray(data.subjects) && data.subjects.every(validSubject) && data.subjects.includes(subject);
  } catch {return false;}
}
