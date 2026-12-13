# Mango Ecosystem

[Продукты и направления Mango — готовность и список идей](docs/PRODUCT_REVIEW_2026-12-12.md).

**Продолжение в Codex Cloud:** [репозитории, настройка, проверенный выпуск и оставшиеся задачи](docs/CODEX_CLOUD_HANDOFF_2026-12-12.md).

**Развитие SocialNet:** [общение, сообщества и собственные функции — план и фактические результаты](docs/SOCIALNET_ROADMAP_2026-12-12.md).

**Дополнительная приёмка, 12 декабря:** отчёт НИР в CloudBox, локализация SocialNet,
примеры API Messenger и расширение антивирусного охвата почтовых вложений.
[Проверенные сценарии и оставшиеся ограничения](docs/VERIFIED_COVERAGE_2026-12-12.md).

**12 декабря:** восстановлены 17 развёртываний изолированного K3s-стенда,
установлено управление ClamAV и проверены Forms, Docs AI, MP4 и отдельный поиск.
[Фактические результаты и незакрытые границы](docs/OPERATIONS_2026-12-12.md).

**Антивирус вложений:** [настройка общего ClamAV](infra/antivirus/README.md)
и [результаты включения в Messenger, SocialNet и CloudBox](docs/ANTIVIRUS_2026-12-11.md).

Исходники общих компонентов Mango и инструкции запуска. Это публичный снимок подготовленных исходников; он не содержит рабочие БД, ключи, APK и резервные копии. Он не является автоматическим клоном рабочего VPS.

**Начать: [подробный запуск отдельно и вместе](docs/RUNNING_RU.md).**

**11 декабря:** [фактические результаты и оставшиеся ограничения](docs/STATUS_2026-12-11.md).
Уточнены статусы Forms, Booking, Docs, согласований и сбора ошибок в каталоге.

[Проверка формулировок README и границ готовности](docs/WORDING_REVIEW_2026-12-11.md):
публичный экземпляр, новая установка, шифрование и результаты тестов описываются отдельно.

[Применимость CVE-2025-48757](docs/CVE_2025_48757_2026-12-11.md) и
[результат очистки кэша сборок](docs/DISK_CAPACITY_2026-12-11.md).

![Mango Portal](docs/screenshots/portal.png)

| Проект | Инструкция | Режим |
| --- | --- | --- |
| Общая инфраструктура | [Запуск](docs/RUNNING_RU.md) | Локальное ядро ID + Portal |
| Mango ID | [Запуск](mango-id/docs/RUNNING_RU.md) | Отдельный IdP или единый вход |
| Mango Portal | [Запуск](mango-portal/docs/RUNNING_RU.md) | Требует OIDC + Redis |
| Mango Docs | [Запуск](mango-docs/docs/RUNNING_RU.md) | Отдельный стенд или расширение CloudBox |
| Android Lab | [Запуск](mango-android-lab/docs/RUNNING_RU.md) | Агент + защищённый Portal |
| Identity Sync | [Запуск](mango-identity-sync/docs/RUNNING_RU.md) | Дополнительный координатор логинов |
| SocialNet | [Запуск](https://github.com/andrk774/socialnet/blob/master/docs/RUNNING_MODES_RU.md) | Отдельно / hybrid / ecosystem при наличии интеграции |
| CloudBox | [Запуск](https://github.com/andrk774/cloudbox/blob/main/docs/RUNNING_MODES_RU.md) | Отдельно / hybrid / ecosystem при наличии интеграции |
| Messenger | [Запуск](https://github.com/andrk774/mango-messenger/blob/main/docs/RUNNING_MODES_RU.md) | Отдельно / hybrid / ecosystem при наличии интеграции |
| Mango Code | [Запуск](https://github.com/andrk774/mango-code/blob/main/docs/RUNNING_MODES_RU.md) | Собственная Gitea, единый Mango ID не подтверждён |
| Mango IDE | [Запуск](https://github.com/andrk774/mango-ide/blob/main/docs/RUNNING_MODES_RU.md) | Локальный редактор |

## Состав публикации

Включены исходники портала, аккаунт-темы/генератора Mango ID, Docs, лабораторного агента и координатора логинов. Производственные скрипты с привязкой к конкретному VPS, частные настройки, бинарные провайдеры Keycloak и результаты с пользовательскими данными исключены. Сервисы в собственных репозиториях не скопированы сюда.

Свежие анонимные скриншоты сняты 3 декабря 2026; закрытые демонстрационные экраны подписаны отдельно. [Галерея и происхождение](docs/SCREENSHOTS.md). [Проверки и ограничения](docs/VALIDATION.md).

Существующие уведомления о лицензиях сторонних компонентов сохранены. Новый общий лицензионный режим на чужие компоненты не назначается; Mango Docs сохраняет исходную LICENSE. Рабочие секреты не входят в поставку.
