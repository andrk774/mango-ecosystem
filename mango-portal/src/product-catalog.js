import {escape as e} from './security.js';

// Descriptions express the intended scope; implementation notes explain what exists.
// Only verified public destinations receive an Open link.
export const productGroups = [
  {id:'products-apps', title:['Пользовательские продукты','Everyday products'], intro:['Для общения, работы и повседневных дел.','For conversations, work and everyday life.'], products:[
    ['messenger','Messenger','Общение, звонки и командная работа.','Messaging, calls and teamwork.','messenger','/web/'],
    ['socialnet','SocialNet','Люди, сообщества, музыка и истории.','People, communities, music and stories.','social','/'],
    ['cloudbox','CloudBox','Хранение файлов и совместная работа с документами.','File storage and shared documents.','cloud','/'],
    ['store','Store','Каталог приложений Mango для Android.','The Mango app catalog for Android.','portal','/#android-apps'],
    ['kanban','Kanban','Доски, задачи и этапы командных проектов.','Boards, tasks and stages of team projects.','messenger','/web/'],
    ['knowledge','Knowledge','База знаний, инструкции и поиск по материалам.','A knowledge base, guides and content search.'],
    ['mail','Mail','Почта для личного общения и рабочих команд.','Email for personal conversations and teams.'],
    ['forms','Forms','Формы, опросы и сбор заявок.','Forms, surveys and applications.','social','/forms'],
    ['booking','Booking','Онлайн-запись и управление расписанием.','Online bookings and scheduling.','social','/booking'],
    ['workspace','Workspace','Общее пространство для команды и её проектов.','A shared space for teams and their projects.'],
    ['career','Career','Конструктор резюме, подбор вакансий и подготовка к собеседованиям.','CV building, job matching and interview preparation.'],
    ['support','Support','Обращения в поддержку и работа с запросами.','Support tickets and request management.'],
    ['mini-apps','Mini Apps','Небольшие приложения внутри сервисов Mango.','Mini apps inside Mango services.'],
    ['bot-platform','Bot Platform','Боты, уведомления, согласования и автоматизация задач.','Bots, notifications, approvals and task automation.'],
    ['docs','Docs','Редактирование документов и помощь ИИ с оформлением.','Document editing and AI-assisted formatting.']
  ]},
  {id:'products-ai', title:['Искусственный интеллект','Artificial intelligence'], intro:['Помощь с контентом, знаниями и сложными задачами.','Help with content, knowledge and complex tasks.'], products:[
    ['ai-agent','AI Agent','Ассистент для работы с информацией и разрешёнными действиями.','An assistant for information and explicitly permitted actions.'],
    ['rag','RAG','Поиск ответов в собственных документах и базах знаний.','Answers grounded in your own documents and knowledge bases.'],
    ['orchestrator','Orchestrator','Управление последовательностями задач и ИИ-сервисами.','Coordination of workflows and AI services.'],
    ['vision','Vision','Распознавание и анализ изображений.','Image recognition and analysis.'],
    ['enhance','Enhance','Улучшение качества и восстановление изображений.','Image enhancement and restoration.'],
    ['recommendation','Recommendation','Персональные рекомендации контента и продуктов.','Personal content and product recommendations.'],
    ['cloud-doctor','Cloud Doctor','Помощь в диагностике облачных сервисов и инфраструктуры.','Assistance with cloud service and infrastructure diagnostics.'],
    ['distributed-ai','Distributed AI','Распределённое обучение и выполнение ИИ-моделей.','Distributed model training and inference.'],
    ['studio','Studio','Генерация изображений, обработка фото, аватары и контент.','Image generation, photo editing, avatars and content.']
  ]},
  {id:'products-security', title:['Информационная безопасность','Information security'], intro:['Доступ, приватность и инструменты проверки систем.','Access, privacy and tools for inspecting systems.'], products:[
    ['mango-id','Mango ID','Единый аккаунт, вход и управление сеансами.','One account, sign-in and session management.','account'],
    ['privacy','Privacy','Управление приватностью и обработкой личных данных.','Privacy and personal data controls.'],
    ['perimeter','Perimeter','Проверка внешней поверхности собственных систем.','Assessment of your systems’ external attack surface.'],
    ['rbac-analyzer','RBAC Analyzer','Анализ ролей и разрешений в Kubernetes.','Analysis of Kubernetes roles and permissions.'],
    ['devsecops','DevSecOps','Проверки безопасности в процессе разработки и сборки.','Security checks throughout development and builds.'],
    ['k8s-security','K8s Security','Проверка настроек и политик безопасности Kubernetes.','Checks for Kubernetes security configuration and policies.'],
    ['threat-intelligence','Threat Intelligence','Сбор и анализ сведений об угрозах.','Collection and analysis of threat information.'],
    ['security-audit','Security Audit','Аудит приложений, настроек и зависимостей.','Auditing applications, configuration and dependencies.'],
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

// Baseline reviewed on 2026-12-08; Forms, Booking, Docs, approvals and errors updated 2026-12-11.
// A module can require configuration; a prototype is not a deployed service.
export const implementationReviewedOn = '2026-12-12';
export const productStatuses = {
  live: {label:['Запущено','Live'], meaning:['Работает на сервере','Running on the server']},
  module: {label:['Модуль','Module'], meaning:['Часть существующего продукта','Part of an existing product']},
  prototype: {label:['Локальный прототип','Local prototype'], meaning:['Локальная версия для развития','A local version for further development']},
  planned: {label:['Запланировано','Planned'], meaning:['Отдельный продукт ещё не реализован','The standalone product is not implemented yet']}
};
export const productImplementation = {
  messenger: {status:'live', detail:['Работают веб-сервис и Android-приложение. Интерфейс и отдельные функции продолжают развиваться.','The web service and Android app are available. Interface and feature development continues.']},
  socialnet: {status:'live', detail:['Работают веб-сервис и Android-приложение с лентой, сообществами, чатами и музыкой.','The web service and Android app provide a feed, communities, chats and music.']},
  cloudbox: {status:'live', detail:['Работают файлы, папки, общий доступ, версии и синхронизация.','Files, folders, sharing, version history and synchronization are available.']},
  store: {status:'live', detail:['На сайте доступны APK Messenger, SocialNet и CloudBox: описание, версия, размер файла и скачивание.','The website offers Messenger, SocialNet and CloudBox APKs with descriptions, versions, file sizes and downloads.']},
  kanban: {status:'module', detail:['Встроен в Messenger: доски, задачи, исполнители, сроки и комментарии.','Built into Messenger: boards, tasks, assignees, deadlines and comments.']},
  knowledge: {status:'prototype', detail:['Есть локальная база Markdown-материалов с тегами и поиском. ИИ-ответов в ней пока нет.','A local Markdown knowledge base supports tags and search. It does not yet generate AI answers.']},
  mail: {status:'module', detail:['В CloudBox есть клиент IMAP/SMTP для существующих почтовых ящиков. Собственного почтового сервера нет.','CloudBox has an IMAP/SMTP client for existing mailboxes. It is not a hosted mail server.']},
  forms: {status:'module', detail:['На сервере работает приём заявок: файлы передаются в CloudBox, задачи — в Messenger. Повторы без дубликатов проверены. Пока один настроенный получатель, до пяти файлов; конструктора форм нет.','Live intake sends files to CloudBox and tasks to Messenger. Retries without duplicates are verified. One configured recipient and up to five files are supported; there is no form builder yet.']},
  booking: {status:'module', detail:['В SocialNet доступны свободные интервалы, запись и отмена. Повторяющееся расписание, оплата, напоминания и внешние календари пока не поддерживаются.','SocialNet provides available slots, booking and cancellation. Recurring schedules, payments, reminders and external calendars are not supported yet.']},
  workspace: {status:'module', detail:['Основа — задачи Messenger и файлы CloudBox. Единого самостоятельного рабочего пространства пока нет.','Messenger tasks and CloudBox files provide the foundation. A standalone unified workspace is not available yet.']},
  career: {status:'prototype', detail:['В Interview Copilot есть импорт резюме, работа с вакансиями и подготовка к интервью. Полный конструктор и подбор вакансий ещё не готовы.','Interview Copilot supports CV import, job information and interview preparation. A full CV builder and job matching are not ready yet.']},
  support: {status:'module', detail:['Обращения, ответы и инструменты администратора встроены в Messenger и SocialNet.','Tickets, replies and administrator tools are built into Messenger and SocialNet.']},
  'mini-apps': {status:'module', detail:['В SocialNet реализованы каталог, размещение, запуск мини-приложений и SDK.','SocialNet implements a catalog, hosting, runtime and SDK for mini apps.']},
  'bot-platform': {status:'module', detail:['Установлены Bot API, редактор этапов, последовательные согласования, расписания и webhook. Проверены запуск, повтор без дубликата и доставка результатов. Ветвления и произвольные внешние действия не реализованы.','The Bot API, stage editor, sequential approvals, schedules and webhooks are deployed. Launch, deduplication and result delivery are verified. Branching and arbitrary external actions are not implemented.']},
  docs: {status:'module', detail:['Работают редакторы и ИИ-подбор параметров оформления. На рабочем CloudBox проверена сборка отдельного отчёта НИР: титульный лист, исполнители, реферат, содержание, разделы, источники и приложения по структуре ГОСТ 7.32-2017. Требуются обновление полей в редакторе и нормоконтроль автора; полное соответствие произвольного документа не гарантируется.','Editors and AI-assisted formatting are available. Live CloudBox tests verified a separate research report with title page, contributors, abstract, contents, sections, references and appendices following the GOST 7.32-2017 structure. Update fields in an office editor and perform author review; full compliance of arbitrary documents is not guaranteed.']},
  'ai-agent': {status:'module', detail:['Есть текстовые ассистенты в приложениях и локальный помощник Mango Code. Универсального агента экосистемы пока нет.','Apps include text assistants, and Mango Code provides a local coding assistant. There is no universal ecosystem agent yet.']},
  rag: {status:'prototype', detail:['Есть поиск по загруженным документам в Interview Copilot. Общий RAG-сервис экосистемы ещё не развёрнут.','Interview Copilot supports retrieval from imported documents. A shared ecosystem RAG service is not deployed yet.']},
  orchestrator: {status:'planned', detail:['В приложениях есть фоновые задачи и очереди. Единого оркестратора ИИ-сервисов пока нет.','Apps have background tasks and queues. A unified AI service orchestrator is not implemented yet.']},
  vision: {status:'prototype', detail:['Подготовлены просмотр, обрезка и отправка скриншотов в Interview Copilot. Анализ изображений моделью ещё требует проверки.','Interview Copilot supports screenshot preview, cropping and submission. Model-based image analysis still needs verification.']},
  enhance: {status:'planned', detail:['Самостоятельный сервис улучшения и восстановления изображений пока не реализован.','A standalone image enhancement and restoration service is not implemented yet.']},
  recommendation: {status:'module', detail:['В SocialNet есть рекомендации музыки по исполнителям и истории прослушивания. Обучаемая рекомендательная модель ещё не внедрена.','SocialNet recommends music using artists and listening history. A trained recommendation model is not deployed yet.']},
  'cloud-doctor': {status:'planned', detail:['ИИ-диагностика Kubernetes и OpenStack пока не реализована.','AI diagnostics for Kubernetes and OpenStack are not implemented yet.']},
  'distributed-ai': {status:'prototype', detail:['Есть учебный прототип распределённого обучения на CPU. Рабочая платформа с GPU ещё не развёрнута.','An educational CPU distributed-training prototype exists. A production GPU platform is not deployed yet.']},
  studio: {status:'prototype', detail:['Есть локальные Face Swap и Virtual Try-On; генерация изображений также встроена в приложения. Единой публичной студии пока нет.','Local Face Swap and Virtual Try-On projects exist; apps also include image generation. A unified public studio is not available yet.']},
  'mango-id': {status:'live', detail:['Работает единый веб-вход на Keycloak. Подключение всех нативных приложений ещё не завершено.','Keycloak provides shared web sign-in. Integration of all native apps is not complete yet.']},
  privacy: {status:'module', detail:['Есть настройки приватности в приложениях и прототип интерфейса. Отдельного сервиса обезличивания данных нет.','Apps have privacy settings, alongside a UI prototype. There is no standalone data anonymization service.']},
  perimeter: {status:'prototype', detail:['Есть локальный сканер с ограничением области проверки и отчётами. Проверки внешнего периметра ещё не подтверждены.','A local scanner supports defined assessment scopes and reports. External perimeter assessments have not been verified yet.']},
  'rbac-analyzer': {status:'module', detail:['Реализован CLI для ручной проверки привязанных ролей Kubernetes. Установлен на сервере и проверен на рабочем K3s в режиме чтения. Веб-интерфейса и автоматического исправления прав пока нет.','A CLI for manual review of bound Kubernetes roles is installed on the server and verified against the working K3s cluster in read-only mode. A web interface and automatic permission remediation are not available yet.']},
  devsecops: {status:'prototype', detail:['Есть локальный анализатор Dockerfile и проверки в отдельных проектах. Единой платформы DevSecOps пока нет.','A local Dockerfile analyzer and individual project checks exist. A unified DevSecOps platform is not available yet.']},
  'k8s-security': {status:'module', detail:['Реализована ручная проверка настроек контейнеров, ServiceAccount и namespaces с отчётами JSON/HTML. Проверена на рабочем K3s. Постоянный мониторинг и полный аудит безопасности ещё не реализованы.','Manual checks of container, ServiceAccount and namespace configuration with JSON/HTML reports are implemented and verified against the working K3s cluster. Continuous monitoring and a full security audit are not implemented yet.']},
  'threat-intelligence': {status:'planned', detail:['Сервис сбора и анализа сведений об угрозах пока не реализован.','The threat intelligence collection and analysis service is not implemented yet.']},
  'security-audit': {status:'planned', detail:['Есть отчёты и отдельные проверки проектов. Автоматизированный продукт аудита пока не реализован.','Project reports and individual checks exist. An automated audit product is not implemented yet.']},
  'visual-test': {status:'prototype', detail:['Есть сравнение изображений, маски, отчёты и интеграция с CI. Точность на реальных интерфейсах ещё требует проверки.','Image comparisons, masks, reports and CI integration exist. Accuracy on real interfaces still needs verification.']},
  gateway: {status:'live', detail:['Caddy обслуживает HTTPS и маршрутизацию сервисов. Собственный L7-контроллер не реализован.','Caddy serves HTTPS and routes service requests. A custom L7 controller is not implemented.']},
  backup: {status:'live', detail:['Работают зашифрованные копии Restic и еженедельная проверка восстановления. Полное аварийное восстановление ещё не подтверждено.','Encrypted Restic backups and weekly restore checks are running. Full disaster recovery has not been verified yet.']},
  'image-builder': {status:'prototype', detail:['Подготовлен проект Packer/Terraform для OpenStack. Реальная сборка облачного образа ещё не подтверждена.','A Packer/Terraform project for OpenStack is prepared. An actual cloud image build has not been verified yet.']},
  'registry-p2p': {status:'prototype', detail:['Есть локальный прототип OCI-реестра с обменом между узлами. Промышленный сервис ещё не развёрнут.','A local OCI registry prototype supports peer exchange. A production service is not deployed yet.']},
  'storage-migrator': {status:'module', detail:['В CloudBox есть утилита переноса между локальным хранилищем и S3. Работа с реальным S3 ещё требует проверки.','CloudBox includes a local-to-S3 migration utility. Operation with a real S3 service still needs verification.']},
  'k8s-installer': {status:'live', detail:['Есть сценарий установки K3s. На изолированном стенде восстановлены 17 из 17 развёртываний с ненулевым числом реплик; рабочие сайты используют отдельный Docker Compose. Универсальный установщик ещё не готов.','A K3s installation script exists. All 17 deployments with nonzero desired replicas were restored in the isolated stage; live sites use separate Docker Compose deployments. A general-purpose installer is not ready yet.']},
  'ebpf-monitor': {status:'prototype', detail:['Есть локальный Linux-трассировщик, проверенный в WSL2. Постоянный мониторинг рабочих серверов не развёрнут.','A local Linux tracer has been tested in WSL2. Continuous production server monitoring is not deployed.']},
  monitoring: {status:'live', detail:['Работают панель эксплуатации, Prometheus и Grafana. Отдельный публичный сервис мониторинга пока не выделен.','An operations dashboard, Prometheus and Grafana are running. They are not a separate public monitoring service.']},
  'error-tracker': {status:'module', detail:['Сбор ошибок SocialNet работает; отправители Messenger и CloudBox установлены. Проверены веб-диагностика и синтетические события формата Android. Реальные сбои на телефоне и охват всех фоновых задач ещё требуют проверки.','SocialNet error collection is running; Messenger and CloudBox producers are deployed. Web diagnostics and synthetic Android-format events are checked. Real phone crashes and coverage of all background tasks still need verification.']}
};

export const platformLayers = [
  [['Среда выполнения','Runtime'], ['Linux','Docker','Kubernetes','OpenStack']],
  [['Данные и хранение','Data and storage'], ['PostgreSQL','Redis','Qdrant','S3']],
  [['Автоматизация','Automation'], ['Terraform','Ansible','Helm','GitHub Actions']],
  [['Наблюдаемость','Observability'], ['Prometheus','Grafana','Loki']]
];

export function productCatalog({lang='ru', domain='mangoecosystem.ru', account='https://id.mangoecosystem.ru/realms/mango-ecosystem/account/'}={}) {
  const text = pair => e(pair[lang === 'en' ? 1 : 0]);
  const count = productGroups.reduce((n,group)=>n+group.products.length,0);
  const counts = Object.fromEntries(Object.keys(productStatuses).map(status=>[status,productGroups.reduce((n,group)=>n+group.products.filter(([id])=>productImplementation[id].status===status).length,0)]));
  return `<section id="products" class="product-catalog" aria-labelledby="products-title">
    <div class="product-catalog-heading"><div><p class="product-kicker">MANGO ECOSYSTEM</p><h2 id="products-title">${text(['Продукты и направления','Products and roadmap'])}</h2><p class="product-lead">${text(['Всё, что объединяет Mango: от общения и документов до ИИ и облачной инфраструктуры.','Everything Mango brings together: from conversations and documents to AI and cloud infrastructure.'])}</p></div><span class="product-total">${count} ${text(['продукта и направления','products and initiatives'])}</span></div>
    <nav class="product-categories" aria-label="${text(['Разделы каталога','Product categories'])}">${productGroups.map(group=>`<a href="#${group.id}">${text(group.title)}<span>${group.products.length}</span></a>`).join('')}<a href="#cloud-platform">Mango Cloud Platform</a></nav>
    <p class="product-availability">${text(['Описание показывает назначение продукта, а статус и блок «Сейчас» — что уже реализовано. «Запущено» не означает готовность всех задуманных функций. Модулям может требоваться настройка; прототипы работают локально.','Descriptions show the intended scope; the status and “Today” note explain what is implemented. “Live” does not mean every intended feature is complete. Modules may require configuration; prototypes run locally.'])} <span class="product-reviewed">${text(['Последнее обновление','Last updated'])}: <time datetime="${implementationReviewedOn}">${text(['12 декабря 2026','12 December 2026'])}</time>.</span></p>
    <dl class="product-status-summary" aria-label="${text(['Статусы реализации','Implementation status'])}">${Object.entries(productStatuses).map(([status,{label,meaning}])=>`<div><dt><span class="product-status product-status-${status}">${text(label)}</span><strong>${counts[status]}</strong></dt><dd>${text(meaning)}</dd></div>`).join('')}</dl>
    ${productGroups.map((group,index)=>`<section id="${group.id}" class="product-group product-group-${index}" aria-labelledby="${group.id}-title"><div class="product-group-heading"><span class="product-group-number" aria-hidden="true">0${index+1}</span><div><h3 id="${group.id}-title">${text(group.title)}</h3><p>${text(group.intro)}</p></div></div><div class="product-grid">${group.products.map(([id,name,ru,en,host,path])=>{
      const {status,detail} = productImplementation[id];
      const url = host === 'account' ? account : host === 'portal' ? `https://${domain}${path}` : host ? `https://${host}.${domain}${path}` : null;
      return `<article class="product-card" data-product="${id}"><div class="product-card-heading"><h4>${e(name)}</h4><span class="product-status product-status-${status}">${text(productStatuses[status].label)}</span></div><p>${text([ru,en])}</p><p class="product-implementation"><strong>${text(['Сейчас','Today'])}</strong>${text(detail)}</p>${url?`<a class="product-open" href="${e(url)}">${text(id==='kanban'?['Открыть в Messenger','Open in Messenger']:['Открыть','Open'])}<span class="product-sr-only"> ${e(name)}</span><span aria-hidden="true"> ↗</span></a>`:''}</article>`;
    }).join('')}</div></section>`).join('')}
    <section id="cloud-platform" class="product-platform" aria-labelledby="platform-title"><div><p class="product-kicker">${text(['ОСНОВА ЭКОСИСТЕМЫ','ECOSYSTEM FOUNDATION'])}</p><h3 id="platform-title">Mango Cloud Platform</h3><p>${text(['Целевой технологический стек для развития продуктов Mango. Компоненты внедряются поэтапно.','The target technology stack for Mango products. Components are introduced in stages.'])}</p></div><div class="product-platform-grid">${platformLayers.map(([label,technologies])=>`<div><h4>${text(label)}</h4><ul>${technologies.map(technology=>`<li>${e(technology)}</li>`).join('')}</ul></div>`).join('')}</div></section>
  </section>`;
}
