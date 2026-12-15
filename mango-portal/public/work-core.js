export function localSummary(input,question){
 // Extractive relevance ranking. No model request, no state saved.
 const parts=input.split(/\n+|(?<=[.!?])\s+/u).map(t=>t.trim()).filter(Boolean).slice(0,300);
 const terms=s=>s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
 const wanted=new Set(terms(question)),freq=new Map();
 const lines=parts.map((text,i)=>{
  const words=[...new Set(terms(text))];
  for(const w of words)freq.set(w,(freq.get(w)||0)+1);
  return {i,text,words};
 });
 for(const row of lines)row.score=row.words.reduce((n,w)=>n+(wanted.has(w)?10:0)+Math.log(freq.get(w)),0)/Math.sqrt(1+row.words.length);
 return lines.sort((a,b)=>b.score-a.score).slice(0,4).sort((a,b)=>a.i-b.i).map(r=>'• '+r.text).join('\n').slice(0,2400);
}

export const operations={
 tidy:'Привести пробелы и строки в порядок',
 unique:'Убрать повторяющиеся строки',
 match:'Оставить строки со словами из запроса',
 summary:'Сделать выдержку до четырёх предложений',
 list:'Собрать список задач Markdown',
 model:'Запросить ответ Mango AI'
};
const words=text=>new Set(text.toLowerCase().replaceAll('ё','е').match(/[\p{L}\p{N}][\p{L}\p{N}+#.]*/gu)?.map(x=>x.replace(/\.+$/u,''))||[]);
export function validateSteps(steps){
 if(!Array.isArray(steps)||steps.length<1||steps.length>6||
    !steps.every(x=>typeof x==='string'&&Object.hasOwn(operations,x))||steps.filter(x=>x==='model').length>1)
  throw Error('Выберите от 1 до 6 этапов. Запрос к модели возможен один раз.');
}
export async function runFlow(steps,text,question,model,progress){
 validateSteps(steps);
 if(!text.trim()||text.length>12000)throw Error('Введите до 12 000 знаков.');
 const wanted=words(question);
 if(steps.includes('match')&&!wanted.size||steps.includes('model')&&!question.trim())throw Error('Введите запрос.');
 let output=text.trim();
 for(const [i,step] of steps.entries()){
  const lines=output.split(/\r?\n/);
  if(step==='tidy')output=lines.map(x=>x.trim().replace(/\s+/gu,' ')).filter(Boolean).join('\n');
  if(step==='unique')output=[...new Set(lines)].join('\n');
  if(step==='match')output=lines.filter(x=>[...words(x)].some(w=>wanted.has(w))).join('\n');
  if(step==='summary')output=localSummary(output,question);
  if(step==='list')output=lines.filter(x=>x.trim()).map(x=>'- [ ] '+x.trim().replace(/^[•*-]\s+/u,'')).join('\n');
  if(step==='model'){
   if(output.length>12000)throw Error('Для Mango AI сократите результат до 12 000 знаков.');
   output=await model(output,question);
  }
  if(!output.trim())throw Error('На этапе «'+operations[step]+'» нет результатов. Измените запрос или порядок действий.');
  progress?.(i,step,output);
 }
 return output;
}

export function compareJobs(cv,text){
 const resume=words(cv);
 const jobs=text.trim().split(/\r?\n[ \t]*---[ \t]*\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!resume.size||!jobs.length||jobs.length>20)throw Error('Добавьте резюме и от 1 до 20 описаний вакансий.');
 const ignore=words('что для это как при или наш ваша вас наш нужно нужен работы опыт работа умение навыки знание требуется and for the with you our have are');
 return jobs.map(job=>{
  const [title,...lines]=job.split(/\r?\n/);
  const terms=[...words(lines.join(' ')||title)].filter(x=>!ignore.has(x)&&(x.length>2||['go','js','bi','ui','ux','ai','c','1с','hr','qa','c#'].includes(x)));
  const matches=terms.filter(x=>resume.has(x)),missing=terms.filter(x=>!resume.has(x));
  return {title,matches,missing,score:terms.length?Math.round(100*matches.length/terms.length):null};
 }).sort((a,b)=>(b.score??-1)-(a.score??-1));
}
