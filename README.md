# Mango Ecosystem

**[Портал](https://mangoecosystem.ru/) · [Установка](docs/RUNNING_RU.md) · [Настройка приложений](docs/QUICK_SETUP_2026-12-13.md) · [Состояние проектов](docs/CLOUD_PROGRESS_2026-12-12.md) · [Архив обновлений](PROJECT_HISTORY.md)**

Mango ID объединяет вход в приложения. Портал помогает выбрать сервис, найти документацию и получить опубликованные сборки Android.

![Главная страница с каталогом SocialNet, Messenger и CloudBox](docs/screenshots/portal-overview.png)

## Выберите продукт

| Приложение | Что можно сделать | Репозиторий |
| --- | --- | --- |
| [SocialNet](https://social.mangoecosystem.ru/) | Создать сообщество, собрать материалы встречи или поделиться клипом | [Исходники и запуск](https://github.com/andrk774/socialnet) |
| [Messenger](https://messenger.mangoecosystem.ru/web/) | Обсудить работу, поставить задачу и следить за её выполнением на доске | [Исходники и запуск](https://github.com/andrk774/mango-messenger) |
| [Mango Bank](https://github.com/andrk774/mango-bank) | Демо-переводы, личный бюджет и приём оплат продавцом через внешнюю платёжную страницу | [Запуск и подключение](https://github.com/andrk774/mango-bank) |
| [Mango Studio](https://github.com/andrk774/mango-studio) | Собирать схемы и проходить трассы в симуляторе FPV | [Автономный HTML](https://github.com/andrk774/mango-studio/blob/main/Mango-Studio.html) |
| [Mango AI Workspace](https://github.com/andrk774/mango-ai-workspace) | Редактировать рабочие копии, обсуждать код с локальной моделью и запускать команды в одноразовых контейнерах | [Установка на сервер и Mango NAS](https://github.com/andrk774/mango-ai-workspace) |
| [CloudBox](https://cloud.mangoecosystem.ru/) | Открыть доступ к папке, сравнить версии документа и найти копии файлов | [Исходники и запуск](https://github.com/andrk774/cloudbox) |

Для каждого приложения есть отдельная инструкция запуска. При подключении общего входа проверьте адреса возврата, права и доступность служб в [мастере настройки](docs/QUICK_SETUP_2026-12-13.md). [Каталог продуктов](docs/PRODUCT_REVIEW_2026-12-12.md) и [план SocialNet](docs/SOCIALNET_ROADMAP_2026-12-12.md) разделяют реализованные сценарии и запланированные изменения.

## Командная работа

Войдите в [Mango Mail](https://mangoecosystem.ru/work#mail) и скопируйте свой адрес. Когда коллега откроет свой ящик, пригласите его в [команду](https://mangoecosystem.ru/work#people). Приняв приглашение, он сможет назначать встречи и вместе с вами редактировать карточки. Почта остаётся личной. Сейчас письма доставляются внутри Mango.

![Общая доска команды фестиваля](docs/screenshots/team-board.png)

<details>
<summary>Посмотреть команду, календарь, почту и Mango AI</summary>

Владелец может переименовать общее пространство в блоке «Календарь и доска». Нажмите «Изменить» и сохраните новое название. Список участников, карточки и встречи сохранятся.

![Настройка названия календаря и доски и роли участников](docs/screenshots/team-people.png)

![Входящие письма в Mango Mail](docs/screenshots/team-mail.png)

![Выбор дня и бронирование переговорной](docs/screenshots/team-calendar.png)

![Выбор источника и файла в Mango AI](docs/screenshots/team-ai.png)

</details>

[Календарь](https://mangoecosystem.ru/work#calendar) · [Доска](https://mangoecosystem.ru/work#board) · [Mango AI](https://mangoecosystem.ru/work#ai) · [Устройство и настройка](mango-portal/TEAM.md)

*Снимки рабочего пространства сделаны в Chromium с демонстрационными пользователями и событиями.*

## Mango Studio

**[Mango Studio 0.7.0 Preview](https://github.com/andrk774/mango-studio)** объединяет мастерскую электроники и симулятор Mango FPV. [Скачайте автономный HTML](https://github.com/andrk774/mango-studio/blob/main/Mango-Studio.html) через **Download raw file**. Соберите виртуальную лампу, пройдите [лётную школу](https://github.com/andrk774/mango-studio/blob/main/docs/FPV.md) и изучите графики полёта в лаборатории. Учётная запись не нужна.

Перед обновлением сохраните копию профиля в JSON или ZIP. [Инструкция по запуску и восстановлению](https://github.com/andrk774/mango-studio/blob/main/docs/studio07.md) · [Что реализовано и что осталось проверить](https://github.com/andrk774/mango-studio/blob/main/docs/STATUS-070.md)

### Лаборатория Android

![Панель лаборатории с бронированием, экраном и фильтром журнала](docs/screenshots/lab.png)

*Снимки сделаны локально в Chromium. В лаборатории показаны имитация агента и демонстрационный экран веб-клиента SocialNet. Физический телефон в этой проверке не участвовал.*

Назначьте устройства проекту, предоставьте доступ наблюдателю или оператору и забронируйте время. Для живого экрана нужны [агент на компьютере](mango-android-lab/README.md), FFmpeg и включённая передача. При перебоях интерфейс возвращается к снимкам. Оператор может отфильтровать журнал по приложению.

## Установка компонентов

Для локального ядра начните с Mango ID и Portal. Затем подключите нужные приложения и [проверку вложений](infra/antivirus/README.md). Публикация кода и установка на рабочий сервер учитываются отдельно.

| Проект | Инструкция | Режим |
| --- | --- | --- |
| Общая инфраструктура | [Запуск](docs/RUNNING_RU.md) | Локальное ядро ID + Portal |
| Mango ID | [Запуск](mango-id/docs/RUNNING_RU.md) | Отдельный IdP или единый вход |
| Mango Portal | [Запуск](mango-portal/docs/RUNNING_RU.md) | Требует OIDC + Redis |
| Mango Docs | [Запуск](mango-docs/docs/RUNNING_RU.md) | Отдельный стенд или расширение CloudBox |
| Mango Bank | [Запуск и подключение](https://github.com/andrk774/mango-bank) | Учебный режим и отдельное подключение Mango ID |
| Mango AI Workspace | [Установка и Mango NAS](https://github.com/andrk774/mango-ai-workspace) | Автономно или с Mango ID |
| Mango Studio | [Запуск и сборка](https://github.com/andrk774/mango-studio) · [Гонки](https://github.com/andrk774/mango-studio/blob/main/docs/ARENA.md) | Один HTML или локальный сервер |
| Android Lab | [Запуск](mango-android-lab/docs/RUNNING_RU.md) | Агент + защищённый Portal |
| Identity Sync | [Запуск](mango-identity-sync/docs/RUNNING_RU.md) | Дополнительный координатор логинов |
| SocialNet | [Запуск](https://github.com/andrk774/socialnet/blob/master/docs/RUNNING_MODES_RU.md) | Отдельно / hybrid / ecosystem при наличии интеграции |
| CloudBox | [Запуск](https://github.com/andrk774/cloudbox/blob/main/docs/RUNNING_MODES_RU.md) | Отдельно / hybrid / ecosystem при наличии интеграции |
| Messenger | [Запуск](https://github.com/andrk774/mango-messenger/blob/main/docs/RUNNING_MODES_RU.md) | Отдельно / hybrid / ecosystem при наличии интеграции |
| Mango Code | [Запуск](https://github.com/andrk774/mango-code/blob/main/docs/RUNNING_MODES_RU.md) | Собственная Gitea, единый Mango ID не подтверждён |
| Mango IDE | [Запуск](https://github.com/andrk774/mango-ide/blob/main/docs/RUNNING_MODES_RU.md) | Локальный редактор |

## Состав публикации

Исходники [Mango Bank](mango-bank/README.md), [Mango Studio](mango-lab/README.md) и [Mango AI Workspace](mango-ai-workspace/README.md) перенесены в отдельные репозитории. Эти ссылки ведут к инструкциям перехода. Настройки общего входа остались в Mango ID. Для ссылок из портала задайте отдельные HTTPS-адреса в `MANGO_BANK_URL` и `MANGO_WORKSPACE_URL`. Перед обновлением сохраните данные и настройки, затем измените пути к каталогам в командах сборки.

Включены исходники портала, аккаунт-темы/генератора Mango ID, Docs, лабораторного агента и координатора логинов. Производственные скрипты с привязкой к конкретному VPS, частные настройки, бинарные провайдеры Keycloak и результаты с пользовательскими данными исключены. Сервисы в собственных репозиториях не скопированы сюда.

[Архив снимков и сведения о происхождении](docs/screenshots/capture.json).

Существующие уведомления о лицензиях сторонних компонентов сохранены. Новый общий лицензионный режим на чужие компоненты не назначается; Mango Docs сохраняет исходную LICENSE. Рабочие секреты не входят в поставку.
