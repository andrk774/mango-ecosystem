// Group each idea under one existing product. The state belongs to the idea,
// independent of the release state of its parent product.
export const ideaStates={
 module:['Есть функция','Available feature'],
 partial:['Частично','Partial'],
 idea:['Идея','Proposed']
};
export const productIdeas={
 socialnet:[
  ['partial','Персональный помощник и подбор событий','Personal assistance and event suggestions'],
  ['module','Шаблоны сообществ для клубов, школ и компаний в веб-версии','Community templates for clubs, schools and companies on the web'],
  ['partial','Маркетплейс с товарами, услугами и отзывами','Marketplace with goods, services and reviews'],
  ['partial','Совместные путешествия и распределение расходов','Group travel and shared expenses'],
  ['partial','Интерактивная карта маршрутов, друзей и событий','Interactive map of routes, friends and events'],
  ['partial','Семейные альбомы, календарь и списки покупок','Family albums, calendar and shopping lists'],
  ['module','Воспоминания из профиля за прошлые годы','Profile memories from previous years'],
  ['idea','Биржа взаимопомощи и обмен вещами','Mutual aid and item exchange'],
  ['partial','Mango Maps · карты и навигация','Mango Maps · maps and navigation'],
  ['partial','Mango Travel · планирование поездок','Mango Travel · trip planning']
 ],
 'mini-apps':[['partial','Конструктор мини-приложений без кода','No-code mini app builder']],
 knowledge:[['module','Личная библиотека текстов с коллекциями','Personal text library with collections']],
 messenger:[
  ['partial','Автоматическая расшифровка голосовых','Automatic voice transcription'],
  ['partial','Синхронный перевод переписки','Live message translation'],
  ['partial','Видеоконференции с показом экрана и общей доской','Video meetings with screen sharing and a whiteboard'],
  ['idea','Отложенная отправка сообщений','Scheduled messages'],
  ['idea','Папки чатов с автоматической сортировкой','Automatically organized chat folders'],
  ['partial','Совместное редактирование документов в чате','Collaborative document editing inside chats'],
  ['idea','Напоминания по содержанию переписки','Reminders from conversations'],
  ['module','Итоги последних 100 загруженных сообщений по локальным правилам','Local rule-based notes for up to 100 loaded messages']
 ],
 'bot-platform':[
  ['partial','Конструктор чат-ботов без программирования','No-code chatbot builder'],
  ['partial','Mango Automation · действия между приложениями','Mango Automation · cross-app actions']
 ],
 workspace:[
  ['partial','Рабочие пространства организаций','Organization workspaces'],
  ['idea','Mango Finance · семейный бюджет','Mango Finance · household budgets'],
  ['idea','Mango Home · умный дом','Mango Home · home automation'],
  ['idea','Mango Learn · курсы и тесты','Mango Learn · courses and quizzes'],
  ['idea','Mango CRM · клиенты и сделки','Mango CRM · customers and deals']
 ],
 cloudbox:[
  ['idea','Поиск по содержимому фотографий','Photo content search'],
  ['partial','Поиск копий по запросу. Фоновая проверка пока недоступна','On-demand duplicate detection. Background checks pending'],
  ['idea','Распознавание текста на сканах и фотографиях','OCR for scans and photos'],
  ['partial','Семейное облако с общими папками','Family cloud with shared folders'],
  ['partial','Электронное согласование документов','Document approval workflows'],
  ['idea','Автосортировка файлов по содержимому','Automatic content-based file sorting'],
  ['partial','Синхронизация выбранных папок компьютера и телефона','Selective desktop and mobile folder sync'],
  ['partial','Восстановление всего облака на выбранную дату','Point-in-time recovery of the entire cloud'],
  ['idea','Редактор PDF','PDF editor'],
  ['partial','Личная база знаний с ИИ','Personal AI knowledge base']
 ],
 'ai-agent':[
  ['partial','Общий интерфейс подключения моделей','Unified model connections'],
  ['partial','Локальные модели на собственном сервере','Self-hosted models'],
  ['module','Подключение облачных провайдеров','Cloud provider connections'],
  ['idea','Создание специализированных ассистентов','Custom assistants'],
  ['module','Бюджеты и квоты запросов','Request budgets and quotas'],
  ['partial','История запросов с настройками приватности','Request history with privacy controls'],
  ['partial','Выбор модели для каждой функции','Per-feature model selection'],
  ['partial','Автономная работа без внешних ИИ-сервисов','Offline operation without external AI services'],
  ['idea','Mango Assistant · голосовой помощник','Mango Assistant · voice assistant']
 ],
 rag:[['module','База знаний RAG с проверкой цитат · SocialNet #41','RAG knowledge base with quote checks · SocialNet #41']],
 vision:[['partial','Распознавание изображений и речи','Image and speech recognition']],
 monitoring:[
  ['partial','Центр обновлений с откатом версий','Update center with rollback'],
  ['partial','Мастера проверки настроек. Единый установщик в планах','Configuration checklists. Shared installer planned'],
  ['module','Мониторинг серверов и служб','Server and service monitoring'],
  ['partial','Включение функций из админ-панели','Feature controls in the admin panel'],
  ['partial','Конструктор тем, логотипов и оформления','Theme, logo and branding editor'],
  ['idea','Управление несколькими организациями','Multi-organization management'],
  ['partial','Диагностика конфигурации и рекомендации','Configuration checks and recommendations']
 ],
 store:[['idea','Магазин устанавливаемых модулей','Installable module marketplace']],
 backup:[['partial','Общий центр копирования и восстановления','Shared backup and recovery center']],
 'mango-id':[
  ['partial','Центр безопасности, события и управление доступом','Security center, events and access controls'],
  ['idea','Mango Vault · хранение паролей','Mango Vault · password storage']
 ],
 mail:[['partial','Mango Mail · почтовый сервер и клиент','Mango Mail · mail server and client']],
 docs:[['partial','Mango Office · документы, таблицы и презентации','Mango Office · documents, spreadsheets and slides']],
 studio:[['partial','Mango Studio · редактор изображений, видео и звука','Mango Studio · image, video and audio editor']]
};

export const releaseNotes={
 messenger:['Итоги обсуждения, создание задачи и проверка настроек сервера','Discussion notes, tasks and server configuration checks'],
 socialnet:["В веб-версии добавлены воспоминания в профиле, отложенная публикация, голосования в музыкальных комнатах, списки концертов и графики аудитории для администраторов. Для расшифровки речи нужны подключённая модель и согласие. В кабинете автора на сайте доступны удержание аудитории клипов, приглашения в соавторы и отметки товаров. Пробный показ длится до 24 часов. В сообществах можно настроить модерацию и доступ к материалам за внутренние монеты.", "Web updates include profile memories, scheduled publishing, music room voting, concert lists and audience charts for admins. Transcription requires a configured speech model and consent. On the web, creators can track clip retention, invite collaborators and tag products. Trial distribution lasts up to 24 hours. Communities can configure moderation and offer access to posts for internal coins."],
 cloudbox:['Сравнение текста версий, поиск одинаковых файлов и проверка настроек входа и ИИ','Text comparison between revisions, duplicate files and a sign-in and AI checklist'],
 store:["На портале снято ограничение в 256 МиБ для загрузки APK. Для публикации нужны свободное место и проверка файла. Версии доступных приложений указаны в каталоге Android.", "The portal no longer limits APK uploads to 256 MiB. Publishing requires free space and file scanning. See the Android catalog for available app versions."],
 rag:["Поиск внутри PDF и DOCX, проверка цитат и оценка стоимости запросов в SocialNet.", "SocialNet supports PDF and DOCX search, citation checks and query cost estimates."]
};
