(() => {
  const root = document.querySelector('#products');
  const form = root?.querySelector('.catalog-filter');
  if (!form) return;
  const {term,stage,scope} = form.elements;
  const en = document.documentElement.lang === 'en';
  const normalize = value => value.toLowerCase().replaceAll('ё','е').trim();
  const groups = [...root.querySelectorAll('.product-group')].map(group=>({
    group,
    link:root.querySelector('.product-categories a[href="#'+group.id+'"]'),
    cards:[...group.querySelectorAll('.product-card')].map(card=>({
      card, text:normalize([...card.querySelectorAll('h4,p,.product-status')].map(el=>el.textContent).join(' ')),
      rows:[...card.querySelectorAll('[data-idea]')].map(el=>({el, words:normalize(el.textContent)})),
      ideas:card.querySelector('.catalog-ideas'),
      release:!!card.querySelector('.catalog-review'), open:!!card.querySelector('.product-open')
    }))
  }));
  const total=groups.reduce((n,g)=>n+g.cards.length,0);
  const counters=[...root.querySelectorAll('[data-stage-count]')];
  function filter(){
    const counts=new Map();
    const words=normalize(term.value).split(/\s+/).filter(Boolean);
    const ideaState=scope.value.startsWith('idea-') ? scope.value.slice(5) : '';
    let count=0,matchedIdeas=0;
    for(const {group,link,cards} of groups){
      let visible=0;
      for(const item of cards){
        const {card,ideas,rows,text}=item;
        const remaining=words.filter(w=>!text.includes(w));
        const matching=rows.filter(row=>{
          row.el.hidden=!!((ideaState&&row.el.dataset.idea!==ideaState)||!remaining.every(w=>row.words.includes(w)));
          return !row.el.hidden;
        });
        card.hidden=!!((stage.value && stage.value!==card.dataset.stage) ||
          (scope.value && !ideaState && !item[scope.value]) ||
          ((remaining.length||ideaState)&&!matching.length));
        if(!card.hidden){
          visible++;matchedIdeas+=matching.length;
          const status=card.dataset.stage;
          counts.set(status,(counts.get(status)??0)+1);
        }
        if(ideas){
          const summary=ideas.querySelector('summary');
          summary.textContent=summary.textContent.split(' · ')[0]+' · '+matching.length;
          const expand=ideaState||scope.value==='ideas'||remaining.length;
          if(expand&&!ideas.open){ideas.open=true;ideas.dataset.auto='1';}
          if(!expand&&ideas.dataset.auto){ideas.open=false;delete ideas.dataset.auto;}
        }
      }
      count+=visible;
      group.hidden=link.hidden=!visible;
      link.querySelector('span').textContent=visible;
    }
    for(const counter of counters) counter.textContent=String(counts.get(counter.dataset.stageCount)??0);
    form.querySelector('output').textContent=count
      ? (en?'Showing ':'Показано ')+count+(en?' of ':' из ')+total+
        (ideaState||scope.value==='ideas'?(en?' · Ideas shown ':' · Идей найдено ')+matchedIdeas:'')
      : (en?'No matches. Try another search or clear filters.':'Совпадений нет. Измените запрос или сбросьте фильтры.');
  }
  form.addEventListener('input',filter);
  form.addEventListener('change',filter);
  form.addEventListener('submit',e=>{e.preventDefault();filter();});
  form.addEventListener('reset',()=>requestAnimationFrame(()=>{filter();term.focus();}));
  form.hidden=false;
  filter();
})();
