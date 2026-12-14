# Восемь панелей Mango

Кнопка **Проекты** открывает список панелей. На узком экране её обозначают четыре квадрата. Найти сервис можно по названию или по назначению, например «файлы». Галочка отмечает текущий проект. Чтобы закрыть список, нажмите Escape или крестик.

![Меню проектов в Mango ID](screenshots/admin-projects/switch1320.png)

На снимках показаны тестовые данные. Они иллюстрируют оформление и расположение элементов. Состояние рабочих сервисов смотрите в [мониторинге](https://id.mangoecosystem.ru/admin/mango-ecosystem/console/mango/ops).

| Панель | Раздел | Светлая тема | Тёмная тема | Телефон |
| --- | --- | --- | --- | --- |
| [Mango ID](https://id.mangoecosystem.ru/admin/mango-ecosystem/console/mango/) | Состояние сервисов и доступ | [Снимок](screenshots/admin-projects/id1320.png) | [Снимок](screenshots/admin-projects/id-dark.png) | [Снимок](screenshots/admin-projects/id390.png) |
| [SocialNet](https://social.mangoecosystem.ru/admin) | Публикации, пользователи и активность за сутки | [Снимок](screenshots/admin-projects/social1320.png) | [Снимок](screenshots/admin-projects/social-dark.png) | [Снимок](screenshots/admin-projects/social390.png) |
| [Messenger](https://messenger.mangoecosystem.ru/admin/) | Обзор сервера и управление чатами | [Снимок](screenshots/admin-projects/messenger1320.png) | [Снимок](screenshots/admin-projects/messenger-dark.png) | [Снимок](screenshots/admin-projects/messenger390.png) |
| [CloudBox](https://cloud.mangoecosystem.ru/#/admin) | Использование хранилища и квоты | [Снимок](screenshots/admin-projects/cloud1320.png) | [Снимок](screenshots/admin-projects/cloud-dark.png) | [Снимок](screenshots/admin-projects/cloud390.png) |
| [Mango Store](https://id.mangoecosystem.ru/admin/mango-ecosystem/console/mango/admin/apps) | Карточки приложений и обновления Android | [Снимок](screenshots/admin-projects/store1320.png) | [Снимок](screenshots/admin-projects/store-dark.png) | [Снимок](screenshots/admin-projects/store390.png) |
| [Mango Mail](https://mangoecosystem.ru/work/admin/mail) | Сводка доставки и команд | [Снимок](screenshots/admin-projects/mail1320.png) | [Снимок](screenshots/admin-projects/mail-dark.png) | [Снимок](screenshots/admin-projects/mail390.png) |
| [Mango AI](https://mangoecosystem.ru/work/admin/ai) | Запросы к модели и дневные лимиты | [Снимок](screenshots/admin-projects/ai1320.png) | [Снимок](screenshots/admin-projects/ai-dark.png) | [Снимок](screenshots/admin-projects/ai390.png) |
| [Mango Lab](https://id.mangoecosystem.ru/admin/mango-ecosystem/console/mango/lab) | Устройства, бронирование и тесты | [Снимок](screenshots/admin-projects/lab1320.png) | [Снимок](screenshots/admin-projects/lab-dark.png) | [Снимок](screenshots/admin-projects/lab390.png) |

[Переключатель проектов на телефоне](screenshots/admin-projects/switch390.png)

## Примеры оформления

В SocialNet рядом с графиком активности остаётся основное меню сети. На телефоне разделы администрирования можно прокручивать вбок.

![Сводка SocialNet](screenshots/admin-projects/social1320.png)

В CloudBox на первом экране видны занятое место и доля использованной квоты у отдельных пользователей.

![CloudBox в тёмной теме](screenshots/admin-projects/cloud-dark.png)

## Доступ и данные

Меню ведёт на фиксированные адреса сервисов Mango. Ссылки не содержат сведения об учётной записи. Каждый сервис сам проверяет доступ и при необходимости предлагает войти. На автономном домене работает локальная тема, без переходов в общую экосистему. Выбранная тема сохраняется для текущего сайта в браузере.

В Mango Mail и Mango AI сводки доступны владельцам с правом мониторинга. Они предназначены для просмотра. Содержимое писем, адреса получателей и тексты запросов в сводки не попадают. Лимиты AI обновляются в полночь по UTC. Счётчик включает попытки отправки на шлюз, даже если ответ не получен.

CloudBox показывает суммарный размер файлов и до пяти наиболее заполненных пользовательских квот. Пользователи без ограничения объёма в график квот не входят. Если лаборатория отключена, её владелец попадёт в конфигурацию.

## Проверка

В каталоге `mango-portal` выполните `npm test` и `node test/projects-browser.mjs`. Браузерный тест работает с локальными примерами и не запрашивает данные рабочих аккаунтов.

Общие файлы `public/projects.js` и `public/projects.css` поставляются вместе с каждым интерфейсом. В SocialNet и CloudBox их копии находятся в `web/static`, в Messenger — в `backend/app/src/main/resources/admin`. Проектные стили добавлены в конец локального CSS. При изменении списка сервисов обновите локальные копии во всех трёх проектах.
