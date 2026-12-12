---
name: mango-cloud-start
description: Resume the four Mango checkouts with user-owned tools and isolated PostgreSQL databases.
---

# Работа с Mango в облаке

Сначала прочитайте `docs/CODEX_CLOUD_HANDOFF_2026-12-12.md` и
`docs/CLOUD_PROGRESS_2026-12-12.md` в mango-ecosystem. Сверьте текущие ветки,
HEAD, рабочие изменения и результаты PR. Сохраняйте изменения других авторов.

Ожидаются четыре соседних checkout в `/workspace`. Для другого размещения
задайте `MANGO_REPOSITORIES_ROOT` и `MANGO_CLOUD_ROOT`. Скрипт установки
подготовлен для Debian 13 x86_64 с Node, Python, curl, tar, dpkg-deb,
FFmpeg и Chromium. Системные библиотеки берутся из базового образа.
Проверен повторный запуск в текущей среде. Чистый новый экземпляр ещё
не проверен, публикация шаблона окружения не выполнялась.

Из каталога mango-ecosystem выполните подготовку и запуск.

```sh
bash tools/cloud/install.sh
source tools/cloud/environment.sh
bash tools/cloud/start.sh
```

Инструменты и кеши находятся в `MANGO_CLOUD_ROOT`. Архивы проверяются по
закреплённым SHA-256. Go берётся версии 1.27.5, JDK версии 21.0.13.1,
PostgreSQL версии 17.12, Rust версии 1.91.0, wasm-bindgen версии 0.2.130.
Python и Node-зависимости перечислены в requirements.txt и package-lock.json.
Gradle загружается wrapper проекта. Скрипт собирает WASM штатным способом
с проверкой происхождения. LibreOffice и Android SDK сюда не входят.

PostgreSQL слушает только `127.0.0.1:55432`. Этот отдельный кластер использует
trust-аутентификацию для локальных тестов. Start проверяет каталог данных,
создаёт только отсутствующие тестовые БД и не очищает существующие данные.
Сами тесты сбрасывают схему своей тестовой БД. Параметры рабочего сервера
в этих скриптах не используются.

Для SocialNet задавайте только его БД в конкретном запуске.

```sh
cd /workspace/socialnet
MANGO_ENV=TEST MANGO_ANTIVIRUS_MODE=disabled \
TEST_DATABASE_URL='postgres://mango_audit:local-test-only@127.0.0.1:55432/socialnet_test?sslmode=disable' \
go test -count=1 ./internal/i18n ./internal/httpapi \
  -run 'TestCatalogValidation|TestLocalizationReviewPublish|TestAuthFlow' -timeout 5m
node web/tools/test-security-localization.cjs
```

CloudBox использует `cloudbox_test`. Для тестов с БД задавайте обе переменные
`TEST_DATABASE_URL` и `CB_TEST_DATABASE_URL` с этим именем. Восстановление
резервных копий дополнительно требует согласованной версии клиента PostgreSQL
и своего admin URL. Такая проверка в этой сессии не выполнялась.

Для выбранных регрессий Messenger используйте отдельную БД и штатную сборку.

```sh
cd /workspace/mango-messenger/backend
MANGO_ENV=TEST MANGO_ANTIVIRUS_MODE=disabled \
MANGO_AUDIT_TEST_DB_URL=jdbc:postgresql://127.0.0.1:55432/mango_audit_cloud \
MANGO_AUDIT_TEST_DB_PASSWORD=local-test-only \
MANGO_AUDIT_TEST_DB_RESET=dedicated-disposable-database \
python3 /workspace/mango-ecosystem/tools/cloud/run-gradle.py \
  --no-daemon --max-workers=2 :app:test \
  --tests '*AutomationReplayIntegrationTest' \
  --tests '*BackupTest' --tests '*BackupIntegrationTest' :app:installDist
```

Обёртка Gradle использует предоставленный HTTPS-прокси и системное хранилище
доверенных сертификатов, когда оно доступно. Проверка TLS остаётся включённой.
Если песочница запрещает сеть или локальные сокеты, используйте штатный
механизм повышения разрешений команды.

Продолжайте изменения, проверки и PR по очереди. Учитывайте отдельно
реализацию, локальную проверку, CI, публикацию ветки/PR, слияние и установку.
Проверки браузера с подставными API отмечайте явно. Не переносите результаты
исторического рабочего выпуска на новые коммиты. Galaxy остаётся отложенным.
