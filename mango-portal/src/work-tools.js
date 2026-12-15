import {escape as e} from './security.js';

export const workTools={
 '/work/knowledge':['Knowledge','База знаний','Личные заметки, коллекции и теги. Материалы доступны только вам после входа через Mango ID.'],
 '/work/orchestrator':['Orchestrator','Цепочки задач','Соберите последовательность операций. На вход следующего этапа передаётся результат предыдущего.'],
 '/work/career':['Career','Резюме и вакансии','Сравните резюме с выбранными вакансиями и подготовьтесь к разговору. Данные остаются на этом устройстве.'],
 '/work/enhance':['Enhance','Обработка фото','Исправьте освещение, цвет и резкость. Выбранный файл остаётся в браузере.'],
 '/work/vision':['Vision','Анализ снимка','Оцените освещение и палитру изображения. Расчёт выполняется на устройстве.'],
 '/work/studio':['Studio','Студия аватаров','Выберите фрагмент фотографии или создайте аватар из инициалов. Редактор работает в браузере.']
};
export function workPage(path,csrf){
 const [name,title,intro]=workTools[path];
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="csrf" content="${e(csrf)}"><title>${name} · Mango</title><link rel="icon" href="/favicon.svg">
 <link rel="stylesheet" href="/team.css"><link rel="stylesheet" href="/work-tools.css">
 <script type="module" src="/work-tools.js"></script></head>
 <body><header><a href="/" class="brand"><img src="/favicon.svg" alt="" width="35" height="35">Mango</a>
 <b>Рабочее пространство</b><a class="return" href="/work">← Почта и календарь</a></header>
 <div class="wrap"><aside><nav class="toolnav" aria-label="Инструменты">
 ${Object.entries(workTools).map(([url,[label,caption]])=>`<a href="${url}" ${url===path?'aria-current="page"':''}>${label}<small>${caption}</small></a>`).join('')}
 </nav></aside><main><div id="content"><div class="hero"><div><h1>${title}</h1><p>${intro}</p></div></div>
 <div id="tool" class="stack"><p>Загружаем инструменты…</p></div>
 <div id="feedback" role="status"></div></div></main></div></body></html>`;
}
