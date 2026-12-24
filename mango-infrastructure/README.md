# Общая инфраструктура

[Подробный запуск](../docs/RUNNING_RU.md). Локальный Compose запускает ядро ID + Portal, а не все приложения.

[Доступ и резервное копирование](OPERATIONS_RU.md)

## Комплект Mango 32

Команда `node scripts/projects.mjs prepare` в этом каталоге подготавливает файлы для локальной установки. Команда `node scripts/projects.mjs check` проверяет объединённую конфигурацию compose.local.yaml и compose.projects.yaml без запуска контейнеров. Подробности запуска и границы проверки описаны в [MANGO32_RU.md](MANGO32_RU.md). Папки secrets, generated и .runtime содержат локальные данные. Храните их отдельно и не передавайте другим людям.
