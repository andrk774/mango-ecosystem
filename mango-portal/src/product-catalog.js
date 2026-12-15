import {ideaStates, productIdeas, releaseNotes} from './product-ideas.js';
import {escape as e} from './security.js';

// Descriptions express the intended scope; implementation notes explain what exists.
// Owner-only destinations require the normal Mango ID access checks.
export const productGroups = [
  {id:'products-apps', title:['Пользовательские продукты','Everyday products'], intro:['Для общения, работы и повседневных дел.','For conversations, work and everyday life.'], products:[
    ['messenger','Messenger','Общение, звонки и командная работа.','Messaging, calls and teamwork.','messenger','/web/'],
    ['socialnet','SocialNet','Люди, сообщества, музыка и истории.','People, communities, music and stories.','social','/'],
    ['cloudbox','CloudBox','Хранение файлов и совместная работа с документами.','File storage and shared documents.','cloud','/'],
    ['store','Store','Каталог приложений Mango для Android.','The Mango app catalog for Android.','portal','/#android-apps'],
    ['kanban','Kanban','Доски, задачи и этапы командных проектов.','Boards, tasks and stages of team projects.','messenger','/web/'],
    ['knowledge','Knowledge','База знаний, инструкции и поиск по материалам.','A knowledge base, guides and content search.','team','/work/knowledge'],
    ['mail','Mail','Почта для личного общения и рабочих команд.','Email for personal conversations and teams.','team','/work#mail'],
    ['forms','Forms','Формы, опросы и сбор заявок.','Forms, surveys and applications.','social','/forms'],
    ['booking','Booking','Онлайн-запись и управление расписанием.','Online bookings and scheduling.','social','/booking'],
    ['workspace','Workspace','Общее пространство для команды и её проектов.','A shared space for teams and their projects.','team','/work#calendar'],
    ['career','Career','Конструктор резюме, подбор вакансий и подготовка к собеседованиям.','CV building, job matching and interview preparation.','team','/work/career'],
    ['support','Support','Обращения в поддержку и работа с запросами.','Support tickets and request management.'],
    ['mini-apps','Mini Apps','Небольшие приложения внутри сервисов Mango.','Mini apps inside Mango services.'],
    ['bot-platform','Bot Platform','Боты, уведомления, согласования и автоматизация задач.','Bots, notifications, approvals and task automation.'],
    ['docs','Docs','Редактирование документов и помощь ИИ с оформлением.','Document editing and AI-assisted formatting.']
  ]},
  {id:'products-ai', title:['Искусственный интеллект','Artificial intelligence'], intro:['Помощь с контентом, знаниями и сложными задачами.','Help with content, knowledge and complex tasks.'], products:[
    ['ai-agent','AI Agent','Ассистент для работы с информацией и разрешёнными действиями.','An assistant for information and explicitly permitted actions.','team','/work#ai'],
    ['rag','RAG','Поиск ответов в собственных документах и базах знаний.','Answers grounded in your own documents and knowledge bases.'],
    ['orchestrator','Orchestrator','Управление последовательностями задач и ИИ-сервисами.','Coordination of workflows and AI services.','team','/work/orchestrator'],
    ['vision','Vision','Распознавание и анализ изображений.','Image recognition and analysis.','team','/work/vision'],
    ['enhance','Enhance','Улучшение качества и восстановление изображений.','Image enhancement and restoration.','team','/work/enhance'],
    ['recommendation','Recommendation','Персональные рекомендации контента и продуктов.','Personal content and product recommendations.'],
    ['cloud-doctor','Cloud Doctor','Помощь в диагностике облачных сервисов и инфраструктуры.','Assistance with cloud service and infrastructure diagnostics.','team','/ops/doctor'],
    ['distributed-ai','Distributed AI','Распределённое обучение и выполнение ИИ-моделей.','Distributed model training and inference.'],
    ['studio','Studio','Генерация изображений, обработка фото, аватары и контент.','Image generation, photo editing, avatars and content.','team','/work/studio']
  ]},
  {id:'products-security', title:['Информационная безопасность','Information security'], intro:['Доступ, приватность и инструменты проверки систем.','Access, privacy and tools for inspecting systems.'], products:[
    ['mango-id','Mango ID','Единый аккаунт, вход и управление сеансами.','One account, sign-in and session management.','account'],
    ['privacy','Privacy','Управление приватностью и обработкой личных данных.','Privacy and personal data controls.'],
    ['perimeter','Perimeter','Проверка внешней поверхности собственных систем.','Assessment of your systems’ external attack surface.'],
    ['rbac-analyzer','RBAC Analyzer','Анализ ролей и разрешений в Kubernetes.','Analysis of Kubernetes roles and permissions.'],
    ['devsecops','DevSecOps','Проверки безопасности в процессе разработки и сборки.','Security checks throughout development and builds.'],
    ['k8s-security','K8s Security','Проверка настроек и политик безопасности Kubernetes.','Checks for Kubernetes security configuration and policies.'],
    ['threat-intelligence','Threat Intelligence','Сбор и анализ сведений об угрозах.','Collection and analysis of threat information.','team','/ops/bulletins'],
    ['security-audit','Security Audit','Аудит приложений, настроек и зависимостей.','Auditing applications, configuration and dependencies.','team','/ops/audit'],
    ['visual-test','Visual Test','Поиск визуальных регрессий в интерфейсах.','Detection of visual regressions in interfaces.']
  ]},
  {id:'products-cloud', title:['Облачная инфраструктура','Cloud infrastructure'], intro:['Инструменты для развёртывания и эксплуатации сервисов.','Tools for deploying and operating services.'], products:[
    ['gateway','Gateway','Единая точка входа и маршрутизация запросов.','A shared entry point and request routing.'],
    ['backup','Backup','Резервное копирование и проверка восстановления.','Backups and recovery verification.'],
    ['image-builder','Image Builder','Воспроизводимая сборка образов виртуальных машин.','Reproducible virtual machine image builds.'],
    ['registry-p2p','Registry P2P','Распределённое хранение и доставка контейнерных образов.','Distributed storage and delivery of container images.'],
    ['storage-migrator','Storage Migrator','Перенос данных между хранилищами.','Data migration between storage systems.'],
    ['k8s-installer','K8s Installer','Установка и настройка кластеров Kubernetes.','Kubernetes cluster installation and configuration.'],
    ['ebpf-monitor','eBPF Monitor','Наблюдение за процессами, сетью и событиями Linux.','Visibility into Linux processes, networking and events.'],
    ['monitoring','Monitoring','Метрики, журналы и состояние сервисов.','Metrics, logs and service health.'],
    ['error-tracker','Error Tracker','Сбор ошибок, группировка сбоев и уведомления.','Error collection, issue grouping and alerts.']
  ]}
];

// See TEAM.md for the portal modules and docs/PRODUCT_REVIEW_2026-12-12.md for the earlier baseline.
// A module can require configuration; a prototype is not a deployed service.
export const implementationReviewedOn = '2026-12-15';
export const productStatuses = {
  live: {label:['Запущено','Live'], meaning:['Работает на сервере','Running on the server']},
  module: {label:['Модуль','Module'], meaning:['Встроенная функция или отдельная утилита','Integrated feature or standalone tool']},
  prototype: {label:['Локальный прототип','Local prototype'], meaning:['Локальная версия для развития','A local version for further development']},
  planned: {label:['Запланировано','Planned'], meaning:['Отдельный продукт ещё не реализован','The standalone product is not implemented yet']}
};
export const productImplementation = {
  'messenger': {status:'live', detail:["Доступны веб-чат и Android, звонки и доски задач. Из итогов обсуждения можно создать задачу. Для расшифровки голосовых нужен настроенный сервис речи.", "Web and Android messaging, calls and task boards are available. Turn discussion notes into a task. Voice transcription requires a configured speech service."]},
  'socialnet': {status:'live', detail:["В веб-версии доступны реакции, ответы, важные сообщения, обсуждения и отчёты о походах. Есть общие альбомы и календарь с напоминаниями при открытом сайте. Администратор может включить почтовые копии уведомлений. Автор может вернуть удалённое сообщение из корзины в течение 30 дней. В жалобу на зашифрованное сообщение можно вручную добавить фрагмент текста.", "The web app offers reactions, replies, starred messages, discussions, pinned posts, shared albums and trip reports. Calendar reminders work while the site is open. Admins can enable email copies of notifications. Authors can restore deleted messages for 30 days. A reporter can manually include an excerpt of an encrypted message."]},
  'cloudbox': {status:'live', detail:["Доступны общий доступ к файлам, совместное редактирование документов, синхронизация и поиск по тексту. Можно сравнить текст двух версий документа и найти одинаковые файлы.", "File sharing, document collaboration, sync and text search are available. Users can compare the text of two document versions and find duplicate files."]},
  'store': {status:'live', detail:["Каталог Android показывает версию и размер APK для Messenger, SocialNet и CloudBox. Публикацией управляет администратор.", "The Android catalog lists APK versions and sizes for Messenger, SocialNet and CloudBox. Administrators manage releases."]},
  'kanban': {status:'module', detail:["Доски Messenger объединяют задачи, исполнителей, сроки и комментарии. Откройте раздел задач в приложении.", "Messenger boards group tasks, assignees, deadlines and comments. Open Tasks in Messenger."]},
  'knowledge': {status:'module', detail:["Личные заметки и коллекции доступны после входа в Mango ID. Ищите по тексту и тегам, импортируйте TXT или Markdown и передавайте выбранную заметку в Orchestrator.", "Sign in with Mango ID for private notes and collections. Search text and tags, import TXT or Markdown and pass a selected note to Orchestrator."]},
  'mail': {status:'module', detail:["После входа через Mango ID откройте почту и скопируйте свой адрес. Письма доставляются между созданными ящиками @mail.mangoecosystem.ru. Для внешней доставки требуется почтовый шлюз. CloudBox подключает ящики по IMAP и SMTP, а SocialNet поддерживает почтовые копии уведомлений.", "Sign in with Mango ID and open Mail to copy your address. Registered @mail.mangoecosystem.ru mailboxes can exchange messages internally. External delivery requires a configured relay. CloudBox connects to IMAP and SMTP. SocialNet supports email copies of notifications."]},
  'forms': {status:'module', detail:["Заявка из SocialNet создаёт задачу в Messenger и передаёт до пяти файлов в CloudBox. Проверена повторная отправка без дубликатов. Получатель один.", "A SocialNet submission creates a Messenger task and sends up to five files to CloudBox. Retries are deduplicated. One recipient is configured."]},
  'booking': {status:'module', detail:["В веб-версии SocialNet можно открыть от 2 до 26 встреч с повтором каждый день или каждую неделю. Запись и отмена доступны для каждой встречи отдельно. Оплата и синхронизация внешних календарей пока недоступны.", "SocialNet on the web supports 2 to 26 daily or weekly time slots. Each can be booked or cancelled separately. Payments and external calendar sync are pending."]},
  'workspace': {status:'module', detail:["Создайте календарь и пригласите участников по адресу Mango Mail. Команда может бронировать переговорные, выгружать встречи в календарь и вместе редактировать карточки на доске.", "Create a calendar and invite members by their Mango Mail address. Reserve rooms, export events and edit cards on a shared board."]},
  'career': {status:'module', detail:["Составьте резюме или загрузите текст и сравните до 20 описаний вакансий по ключевым словам. Подсказки для интервью формируются в браузере. Внешних источников вакансий нет.", "Build a CV or import text, then compare up to 20 pasted job descriptions by keyword and prepare for interviews. Processing stays in the browser. No external job feeds."]},
  'support': {status:'module', detail:["В Messenger и SocialNet есть обращения и ответы администраторов. Единой очереди всех продуктов пока нет.", "Messenger and SocialNet support tickets and administrator replies. A cross-product inbox is pending."]},
  'mini-apps': {status:'module', detail:["В SocialNet можно разместить и запустить мини-приложение через каталог. Разработчикам доступен SDK.", "SocialNet supports publishing and launching mini apps from a catalog. An SDK is available."]},
  'bot-platform': {status:'module', detail:["В Messenger есть Bot API, редактор этапов, последовательное согласование, расписания и вебхуки. Произвольные ветвления пока недоступны.", "Messenger offers a Bot API, a step editor, sequential approvals, schedules and webhooks. Arbitrary branching is pending."]},
  'docs': {status:'module', detail:["В CloudBox доступны редакторы и подбор параметров оформления с ИИ. Проверена сборка отдельного отчёта НИР. Итоговые поля и соответствие ГОСТ проверяет автор.", "CloudBox offers editors and AI formatting suggestions. A research report was tested. Authors still need to verify fields and standards compliance."]},
  'ai-agent': {status:'module', detail:["Выберите письмо, встречу, заметки с доски или вставьте текст из приложений. Портал выделит важные предложения. Для ответа модели требуется подключение шлюза и подтверждение отправки.", "Select a message, meeting or board notes, or paste text from your apps. The portal extracts key sentences. Model answers require a configured gateway and explicit confirmation."]},
  'rag': {status:'module', detail:["Поиск в сообществах SocialNet учитывает права доступа к публикациям, wiki и документам, включая PDF и DOCX с текстом. Для ответов ИИ со ссылками нужны настройка модели и согласие пользователя. Единого индекса всех продуктов пока нет.", "SocialNet community search respects access to posts, wiki pages and documents, including text-based PDFs and DOCX files. Cited AI answers require model setup and user consent. A shared cross-product index is not yet available."]},
  'orchestrator': {status:'module', detail:["Соберите до шести этапов обработки текста и проверьте промежуточные результаты. Для одного запроса к модели нужны настроенный шлюз и подтверждение отправки.", "Combine up to six text processing steps and review each result. One optional model call requires a configured gateway and explicit approval."]},
  'vision': {status:'module', detail:["По снимку можно оценить освещение и контраст, извлечь палитру и скачать отчёт. Анализ выполняется в браузере. Распознавание объектов не подключено.", "Check brightness and contrast, extract a color palette and download a report in your browser. Object recognition is not connected."]},
  'enhance': {status:'module', detail:["Автокоррекция, яркость, контраст, насыщенность и резкость доступны без загрузки на сервер. Сравните с оригиналом и скачайте PNG до 2048 пикселей по длинной стороне. Нейросетевого восстановления нет.", "Auto correction, brightness, contrast, saturation and sharpening run locally. Compare with the original and export PNG up to 2048 pixels on the long edge. No AI restoration."]},
  'recommendation': {status:'module', detail:["В ленте SocialNet есть объяснения рекомендаций и настройки тем и авторов. Для музыки учитываются исполнители и история прослушивания.", "SocialNet explains recommendations and offers topic and author controls. Music suggestions use artists and listening history."]},
  'cloud-doctor': {status:'module', detail:["Владельцам портала доступна диагностика по данным мониторинга. Правила выделяют сбои, медленные ответы и устаревшие данные. Автоматического исправления нет.", "Portal owners can review rule-based diagnostics for outages, slow responses and stale monitoring data. No automatic remediation."]},
  'distributed-ai': {status:'prototype', detail:["Доступен учебный пример обучения на нескольких процессах CPU. Рабочего GPU-кластера для обучения нет.", "An educational CPU training example exists. A production GPU training cluster is unavailable."]},
  'studio': {status:'module', detail:["Соберите круглый или квадратный аватар из снимка или инициалов и скачайте PNG. Виртуальная примерка остаётся прототипом.", "Crop a photo or use initials to create a round or square PNG avatar. Virtual try-on remains a prototype."]},
  'mango-id': {status:'live', detail:["Для единого входа на сайты используется Keycloak. Подключение всех мобильных приложений пока не подтверждено.", "Web sign-in uses Keycloak. Integration across all mobile apps is unverified."]},
  'privacy': {status:'module', detail:["В SocialNet администратор может завершить сеансы и потребовать смену пароля. Новый пароль выбирает владелец по ссылке из письма. Настройки приватности остаются в каждом приложении.", "SocialNet admins can sign users out and require a password change. Account owners choose a new password using an emailed link. Privacy settings remain app-specific."]},
  'perimeter': {status:'prototype', detail:["Есть локальный прототип отчётности. Публичной службы и подтверждённых результатов для внешнего контура нет.", "A local reporting prototype exists. No public service or verified external coverage is available."]},
  'rbac-analyzer': {status:'module', detail:["Консольный инструмент проверен на K3s в режиме чтения. Веб-панели и автоматического изменения ролей нет.", "The command-line tool was tested in read-only mode on K3s. It has no web panel or automatic role changes."]},
  'devsecops': {status:'prototype', detail:["Часть проектов запускает проверки в CI. Есть локальный анализатор Dockerfile. Единой платформы пока нет.", "Some projects run checks in CI. A local Dockerfile analyzer exists. A shared platform is pending."]},
  'k8s-security': {status:'module', detail:["На стенде K3s проверены отчёты о конфигурации в JSON и HTML. Постоянный мониторинг в модуль пока не входит.", "JSON and HTML configuration reports were verified on the K3s test environment. Continuous monitoring is pending."]},
  'threat-intelligence': {status:'module', detail:["Владельцы портала ведут журнал сводок, указывают источник, приоритет и ответственных. Доступны фильтры и выгрузка JSON. Внешние ленты и автоматические оповещения не подключены.", "Portal owners can record bulletins with sources, priorities and teams, filter records and export JSON. External feeds and automated alerts are not connected."]},
  'security-audit': {status:'module', detail:["Владельцы портала планируют проверки, назначают сроки и фиксируют подтверждения и результаты в журнале с историей. Аудит проводится вручную.", "Portal owners can schedule reviews, assign due dates and record evidence and results with change history. Audits are performed manually."]},
  'visual-test': {status:'prototype', detail:["Прототип сравнивает снимки, поддерживает маски и формирует отчёты CI. Точность требует проверки на разных экранах.", "The prototype compares screenshots, supports masks and produces CI reports. Accuracy across displays needs verification."]},
  'gateway': {status:'live', detail:["HTTPS и маршрутизацию рабочих сайтов обеспечивает Caddy. Отдельный контроллер Mango пока не реализован.", "Caddy provides HTTPS and routes traffic for the production sites. A dedicated Mango controller is pending."]},
  'backup': {status:'live', detail:["Настроены зашифрованные копии Restic и еженедельные проверки восстановления. Полное восстановление всей системы не подтверждено.", "Encrypted Restic backups and weekly restore checks are configured. Full system recovery is unverified."]},
  'image-builder': {status:'prototype', detail:["Подготовлены шаблоны Packer и Terraform для OpenStack. Реальная сборка образа в облаке пока не подтверждена.", "Packer and Terraform templates exist for OpenStack. A real cloud image build is unverified."]},
  'registry-p2p': {status:'prototype', detail:["Локальный прототип OCI-реестра поддерживает обмен между узлами. На рабочей инфраструктуре не развёрнут.", "The local OCI registry prototype supports peer exchange. It is not deployed in production."]},
  'storage-migrator': {status:'module', detail:["Утилита CloudBox переносит данные между локальным диском и S3. Проверка с действующим S3 ещё требуется.", "CloudBox includes a local disk and S3 migration tool. Verification against a live S3 service is pending."]},
  'k8s-installer': {status:'module', detail:["На отдельном стенде K3s восстановлены 17 из 17 развёртываний с ненулевым числом реплик. Рабочие сайты используют Docker Compose.", "All 17 deployments with nonzero replicas were restored on a separate K3s environment. Production sites use Docker Compose."]},
  'ebpf-monitor': {status:'prototype', detail:["Локальный инструмент Linux проверен в WSL2. Постоянного сбора на рабочих серверах нет.", "The local Linux tool was tested in WSL2. Continuous production collection is unavailable."]},
  'monitoring': {status:'live', detail:["Панель эксплуатации показывает состояние сервисов. Работают Prometheus и Grafana. Для доступа нужны права.", "The operations panel shows service health. Prometheus and Grafana are running. Access requires permission."]},
  'error-tracker': {status:'module', detail:["Подключены SocialNet, Messenger и CloudBox. Проверены веб-диагностика и тестовые события Android. Реальные сбои на телефоне ещё требуют проверки.", "SocialNet, Messenger and CloudBox are connected. Web diagnostics and synthetic Android events were checked. Real phone crashes remain unverified."]},
};

export const platformLayers = [
  [['Среда выполнения','Runtime'], ['Linux','Docker','Kubernetes','OpenStack']],
  [['Данные и хранение','Data and storage'], ['PostgreSQL','Redis','Qdrant','S3']],
  [['Автоматизация','Automation'], ['Terraform','Ansible','Helm','GitHub Actions']],
  [['Наблюдаемость','Observability'], ['Prometheus','Grafana','Loki']]
];

export function productCatalog({showStore=true,lang='ru', domain='mangoecosystem.ru', account='https://id.mangoecosystem.ru/realms/mango-ecosystem/account/'}={}) {
  const text = pair => e(pair[lang === 'en' ? 1 : 0]);
  const ideas = Object.values(productIdeas).flat().length;
  const count = productGroups.reduce((n,group)=>n+group.products.length,0);
  const counts = Object.fromEntries(Object.keys(productStatuses).map(status=>[status,productGroups.reduce((n,group)=>n+group.products.filter(([id])=>productImplementation[id].status===status).length,0)]));
  return `<section id="products" class="product-catalog" aria-labelledby="products-title">
    <div class="product-catalog-heading"><div><p class="product-kicker">MANGO ECOSYSTEM</p><h2 id="products-title">${text(['Продукты и направления','Products and roadmap'])}</h2><p class="product-lead">${text(['Всё, что объединяет Mango: от общения и документов до ИИ и облачной инфраструктуры.','Everything Mango brings together: from conversations and documents to AI and cloud infrastructure.'])}</p></div><span class="product-total">${count} ${text(['продукта и направления','products and initiatives'])}</span></div>
    <nav class="product-categories" aria-label="${text(['Разделы каталога','Product categories'])}">${productGroups.map(group=>`<a href="#${group.id}">${text(group.title)}<span>${group.products.length}</span></a>`).join('')}<a href="#cloud-platform">Mango Cloud Platform</a></nav>
    <p class="product-availability">${text(['Счётчики учитывают выбранные фильтры. Готовность отдельных идей указана в карточках. Обновления сайта и Android выходят отдельно.','Counts reflect your filters. Each card lists the progress of individual ideas. Web and Android updates ship separately.'])} <span class="product-reviewed">${text(['Сверено','Reviewed'])} <time datetime="${implementationReviewedOn}">${text(['15 декабря 2026','15 December 2026'])}</time></span></p>
    <form class="catalog-filter" hidden role="search" aria-label="${text(['Поиск в каталоге','Search catalog'])}">
      <label>${text(['Найти продукт или идею','Find a product or idea'])}<input type="search" name="term" maxlength="120" placeholder="${text(['Например, документы или RAG','Try documents or RAG'])}"></label>
      <label>${text(['Готовность продукта','Product status'])}<select name="stage"><option value="">${text(['Все статусы','All statuses'])}</option>${Object.entries(productStatuses).map(([id,v])=>`<option value="${id}">${text(v.label)}</option>`).join('')}</select></label>
      <label>${text(['Дополнительно','Show'])}<select name="scope"><option value="">${text(['Весь каталог','Full catalog'])}</option><option value="open">${text(['Есть ссылка','With a link'])}</option><option value="release">${text(['Последние изменения','Recent changes'])}</option><option value="ideas">${text(['Все идеи','All ideas'])} (${ideas})</option><optgroup label="${text(['Готовность идей','Idea status'])}">${Object.entries(ideaStates).map(([state,label])=>`<option value="idea-${state}">${text(label)} (${Object.values(productIdeas).flat().filter(([key])=>key===state).length})</option>`).join('')}</optgroup></select></label>
      <button type="reset">${text(['Сбросить','Clear'])}</button>
      <output aria-live="polite"></output>
    </form>
    <dl class="product-status-summary" aria-label="${text(['Статусы реализации','Implementation status'])}">${Object.entries(productStatuses).map(([status,{label,meaning}])=>`<div><dt><span class="product-status product-status-${status}">${text(label)}</span><strong data-stage-count="${status}">${counts[status]}</strong></dt><dd>${text(meaning)}</dd></div>`).join('')}</dl>
    ${productGroups.map((group,index)=>`<section id="${group.id}" class="product-group product-group-${index}" aria-labelledby="${group.id}-title"><div class="product-group-heading"><span class="product-group-number" aria-hidden="true">0${index+1}</span><div><h3 id="${group.id}-title">${text(group.title)}</h3><p>${text(group.intro)}</p></div></div><div class="product-grid">${group.products.map(([id,name,ru,en,host,path])=>{
      const {status,detail} = productImplementation[id];
      const release = releaseNotes[id];
      const list = productIdeas[id] || [];
      const changes = release ? `<p class="catalog-review"><strong>${text(['Последние изменения','Recent changes'])}</strong> ${text(release)}</p>` : '';
      const roadmap = list.length ? `<details class="catalog-ideas"><summary>${text(['Идеи и готовность','Ideas and progress'])} · ${list.length}</summary><ul>${list.map(([state,ruIdea,enIdea])=>`<li data-idea="${state}"><span>${text(ideaStates[state])}</span> ${text([ruIdea,enIdea])}</li>`).join('')}</ul></details>` : '';
      const url = host === 'team' ? path : host === 'account' ? account : host === 'portal' ? (showStore ? '#android-apps' : null) : host ? `https://${host}.${domain}${path}` : null;
      return `<article class="product-card" id="product-${id}" data-product="${id}" data-stage="${status}"><div class="product-card-heading"><h4><a class="catalog-anchor" href="#product-${id}">${e(name)}</a></h4><span class="product-status product-status-${status}">${text(productStatuses[status].label)}</span></div><p>${text([ru,en])}</p><p class="product-implementation"><strong>${text(['Текущий статус','Current status'])}</strong> ${text(detail)}</p>${changes}${roadmap}${url?`<a class="product-open" href="${e(url)}">${text(url.startsWith('/ops/')?['Для владельцев','Owners only']:id==='kanban'?['Открыть в Messenger','Open in Messenger']:['Открыть','Open'])}<span class="product-sr-only"> ${e(name)}</span><span aria-hidden="true"> ↗</span></a>`:''}</article>`;
    }).join('')}</div></section>`).join('')}
    <section id="cloud-platform" class="product-platform" aria-labelledby="platform-title"><div><p class="product-kicker">${text(['ОСНОВА ЭКОСИСТЕМЫ','ECOSYSTEM FOUNDATION'])}</p><h3 id="platform-title">Mango Cloud Platform</h3><p>${text(['Целевой технологический стек для развития продуктов Mango. Компоненты внедряются поэтапно.','The target technology stack for Mango products. Components are introduced in stages.'])}</p></div><div class="product-platform-grid">${platformLayers.map(([label,technologies])=>`<div><h4>${text(label)}</h4><ul>${technologies.map(technology=>`<li>${e(technology)}</li>`).join('')}</ul></div>`).join('')}</div></section>
  </section>`;
}
