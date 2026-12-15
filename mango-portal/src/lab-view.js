import {escape as e} from './security.js';
export function labGuidePage(){return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Подключить телефон — Mango Lab</title><link rel="stylesheet" href="/lab.css"></head><body>
<header><a href="/" class="brand">🥭 Mango</a><nav><a href="/lab">Лаборатория</a><a href="/ops">Мониторинг</a></nav></header>
<main><div class="heading"><div><p class="eyebrow">MANGO LAB · ПОДКЛЮЧЕНИЕ</p><h1>Телефон готов к проверке</h1><p>Подключите Android-устройство к компьютеру с настроенным агентом.</p></div></div>
<section class="panel"><h2>Четыре шага до первого снимка</h2><ol><li><h3>Запустите агент</h3><p>На рабочем компьютере нужны Android Platform Tools и Node.js 24. Запустите выданный администратором Start-Lab.ps1.</p></li><li><h3>Подключите телефон</h3><p>Используйте USB-кабель с передачей данных, разблокируйте экран и включите отладку по USB в настройках разработчика.</p></li><li><h3>Разрешите подключение</h3><p>Подтвердите RSA-ключ этого компьютера на телефоне. Устройство появится в лаборатории.</p></li><li><h3>Откройте экран</h3><p>Выберите устройство и нажмите «Обновить экран». Для просмотра включите «Живой экран». Для касаний нужна роль оператора.</p></li></ol><a href="/lab">Перейти в лабораторию →</a></section>
<section class="panel"><h2>Как это работает</h2><p>«Живой экран» передаёт видео с компьютера агента. При слабой связи или отсутствии FFmpeg используются снимки. Установка APK требует подтверждения. Вход, уведомления и звонки проверяет тестировщик на устройстве.</p><p>Агент подключается к Mango по HTTPS. ADB не публикуется в интернете. Файл config.json содержит токен агента — храните его только на рабочем компьютере.</p><p>Если устройство не появилось, проверьте кабель, разрешение отладки и запущенный агент. Для остановки агента используйте Stop-Lab.ps1.</p><a href="/lab-agent-guide.txt" download>Скачать текстовую инструкцию</a></section></main></body></html>`;}
export function labPage(csrf,admin=true){return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="${e(csrf)}"><title>Android-лаборатория — Mango</title><link rel="stylesheet" href="/lab.css"><script type="module" src="/lab-client.js"></script></head><body>
<header><a href="/" class="brand">🥭 Mango</a><nav>${admin?'<a href="/admin/configuration">Конфигурация</a>':''}<a href="/lab/guide">Инструкция</a><a href="/">Главная</a></nav><span class="badge">Mango Lab</span></header>
<main><div class="heading"><div><p class="eyebrow">УСТРОЙСТВА И ПРИЛОЖЕНИЯ</p><h1>Android-лаборатория</h1><p>Выберите проект и телефон для проверки приложения.</p></div><div id="connection" role="status">Подключение…</div></div>
<section class="lab-toolbar">
<label for="group-filter">Проект</label><select id="group-filter"><option value="">Все проекты</option></select>
<button type="button" id="manage" hidden>Группы и роли</button><span id="role"></span></section>
<dialog id="editor" aria-labelledby="editor-title"><form id="project-form">
<div class="section-head"><h2 id="editor-title">Группы и роли</h2><button type="button" id="dismiss" aria-label="Закрыть">×</button></div>
<label>Группа<select id="edit-group"></select></label>
<label>Название проекта<input id="project-name" required maxlength="64" placeholder="Например, SocialNet"></label>
<fieldset><legend>Устройства проекта</legend><div id="assign"></div></fieldset>
<fieldset><legend>Участники</legend>
<p class="hint">Укажите идентификатор пользователя Mango ID (sub). Наблюдатель видит экран. Оператор может управлять телефоном, читать журнал и устанавливать APK.</p>
<div id="members"></div><button type="button" id="add-member">Добавить участника</button></fieldset>
<p role="alert" id="project-error"></p>
<div class="edit-actions"><button type="button" id="remove-group">Удалить группу</button><button class="primary" type="submit">Сохранить</button></div>
</form></dialog>
<div id="notice" role="status" aria-live="polite"></div><div class="layout"><aside class="panel"><h2>Устройства</h2><div id="devices"></div>
<section class="booking"><h3>Бронирование</h3><p id="slot" class="hint"></p>
<form id="reserve" hidden><label>Начало<input type="datetime-local" id="start" required></label>
<label>Длительность<select id="duration"><option value="15">15 минут</option><option value="30" selected>30 минут</option><option value="60">1 час</option><option value="120">2 часа</option><option value="240">4 часа</option></select></label>
<button type="submit" class="primary">Забронировать</button></form>
<div id="schedule"></div></section><p class="hint">Подключите телефон по USB к компьютеру с агентом Mango Lab. Разрешите отладку на экране телефона.</p><a href="/lab-agent-guide.txt">Инструкция подключения</a></aside>
<section class="panel screen-panel"><div class="section-head"><h2 id="device-title">Экран устройства</h2><button id="capture" disabled>Обновить экран</button></div><label class="live"><input id="live" type="checkbox"> Живой экран</label><span id="mode" role="status">Снимки</span><p class="hint">Оператор может нажимать на экран и прокручивать его. При слабой связи видео заменяется снимками.</p><div class="phone"><img id="screen" alt="Экран выбранного телефона" hidden><p id="screen-empty">Выберите подключённое устройство</p></div><p id="screen-time" class="hint"></p><div class="phone-controls"><button data-key="4" disabled>← Назад</button><button data-key="3" disabled>⌂ Домой</button><button data-key="187" disabled>▣ Приложения</button></div></section>
<section class="panel actions"><h2>Инструменты</h2><div class="tools"><button data-action="info" disabled>Сведения об устройстве</button><button data-action="apps" disabled>Установленные приложения</button></div>
<h3>Журнал приложения</h3>
<label for="log-package">Имя пакета</label><input id="log-package" autocomplete="off" list="known-apps" placeholder="Все приложения"><datalist id="known-apps"><option value="com.socialnet.mobile">SocialNet</option></datalist>
<button data-action="logs" disabled>Получить Logcat</button>
<p class="hint" id="log-help">Оставьте поле пустым для общего журнала. Фильтр работает по основному процессу открытого приложения.</p>
<h3>Установить приложение</h3><p class="hint">APK до 150 МБ. Установка начинается после подтверждения. Файл доступен только агенту этой лаборатории.</p><input id="apk" type="file" accept=".apk"><button id="install" disabled>Загрузить и установить APK</button><progress id="upload" max="100" value="0" hidden></progress>
<h3>Открыть приложение</h3><label for="package">Идентификатор пакета</label><input id="package" placeholder="ru.example.app" autocomplete="off"><button id="launch" disabled>Запустить на телефоне</button>
<h3>Проверки Mango</h3><p class="hint">Вход, push и звонок проверяются на телефоне. Статусы ниже отмечает тестировщик — они не выставляются автоматически.</p><label>Приложение <select id="project"><option>SocialNet</option><option>Mango Messenger</option><option>CloudBox</option></select></label><button id="verify-launch" class="primary" disabled>Проверить запуск</button>
<p class="hint">Откроется выбранное приложение. Агент дважды проверит процесс и активное окно. Разблокируйте телефон перед запуском.</p>
<p class="hint" id="launch-status" role="status"></p>
<div id="checklist"></div><button id="report">Скачать отчёт проверок</button></section></div>
<section class="panel journal"><div class="section-head"><h2>Журнал команд</h2><button id="download-log">Скачать выбранный результат</button></div><div id="jobs"></div><pre id="output">Здесь появятся сведения об устройстве и результаты команд.</pre><p class="hint">Журнал команд хранится до часа, снимок экрана — до минуты. Видеозапись не ведётся. Не открывайте конфиденциальные данные во время совместной проверки.</p></section></main></body></html>`;}
