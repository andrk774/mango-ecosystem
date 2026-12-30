// The same recognizers run in the offline Presidio check and on the gateway boundary.
export const patterns=[
 ['EMAIL',String.raw`[\w.+%-]+@[a-z0-9.-]+\.[a-z]{2,}`],
 ['TOKEN',String.raw`(?:Bearer\s+|(?:api[_-]?key|token|password|пароль)\s*[:=]\s*)[^\s,;]+`],
 ['SNILS',String.raw`(?<!\d)\d{3}-\d{3}-\d{3}[- ]?\d{2}(?!\d)`],
 ['PASSPORT',String.raw`(?<!\d)\d{2} ?\d{2} \d{6}(?!\d)`],
 ['CARD',String.raw`(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)`],
 ['PHONE',String.raw`(?<!\d)(?:(?:\+7|7|8)[ (.-]*)?\d{3}[ ).-]*\d{3}[ .-]*\d{2}[ .-]*\d{2}(?!\d)`],
 ['ID',String.raw`(?<!\d)\d{10,12}(?!\d)`],
 ['IP',String.raw`(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)`]
]
const rules=patterns.map(([name,pattern])=>[name,new RegExp(pattern,'giu')])
export function redact(input){
  return rules.reduce((s,[name,re])=>s.replace(re,'['+name+']'),input)
}
