# Mango AI Quality

Общий инструмент для SocialNet, Mango Messenger, CloudBox и Mango Docs.
Использует официальные библиотеки OpenAI, Anthropic и tiktoken. Версии зафиксированы в `pyproject.toml` и `requirements.lock`.

## Установка и проверка

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.lock
.venv/Scripts/python.exe -m pip install --no-deps -e .
.venv/Scripts/python.exe -m unittest discover -s tests -v
```

В каждом подключённом проекте есть `scripts/ai-quality.py` и `tools/ai-quality.json`.
Запускайте скрипт Python из этой среды. `doctor`, `validate` и `tokens` не вызывают модели.
Первый запуск tiktoken может скачать публичную таблицу токенизатора; текст файла остаётся локальным.

```powershell
$aiPython = (Resolve-Path '.venv/Scripts/python.exe').Path
$messengerRoot = Read-Host 'Путь к репозиторию mango-messenger'
& $aiPython (Join-Path $messengerRoot 'scripts/ai-quality.py') validate
& $aiPython (Join-Path $messengerRoot 'scripts/ai-quality.py') run --provider openai --model <model> --limit 3 --report result.json
```

Для выполнения `run` нужен `OPENAI_API_KEY` либо `ANTHROPIC_API_KEY`. Каждый случай делает один платный запрос, без повторов, с пределом 512 выходных токенов и тайм-аутом 45 секунд. По умолчанию 3 случая, максимум 10. Это ограничение запросов и токенов, не денежный лимит провайдера.

`MANGO_AI_PROXY` — прокси только для этих запросов. `MANGO_AI_BASE_URL` — доверенный HTTPS API. Системные прокси не наследуются; HTTP-перенаправления отключены. Отчёт не содержит ключей или полного ответа. Он явно обозначает проверку синтетических запросов к провайдеру, не E2E-проверку продукта.

## Подготовка текста

`tokens FILE --encoding o200k_base --chunk-size 800` считает текст и проверяет разбиение. `--chunks-out FILE.jsonl` дополнительно сохраняет фрагменты. Кириллица, эмодзи и китайские символы сохраняются без потерь; каждый фрагмент укладывается в заданный предел. Служебные токены чата, изображения и вызовы инструментов не учитываются. Кодировка задаётся явно; соответствие модели следует проверять отдельно.

## OpenAI Evals

`registry/` и `MangoCompletionFn` совместимы с интерфейсом Completion Functions официального OpenAI Evals. Сам большой пакет Evals не включён в базовую установку. При отдельной установке Evals:

```powershell
$env:MANGO_AI_MODEL = '<model>'
oaieval mango/openai mango-socialnet --registry_path ./registry
```

Этот вариант использует точное сравнение текста JSON; основной `run` сравнивает разобранные JSON-объекты и не зависит от пробелов или порядка ключей.

Источники: [OpenAI SDK](https://github.com/openai/openai-python), [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-python), [tiktoken](https://github.com/openai/tiktoken), [Evals Completion Functions](https://github.com/openai/evals/blob/main/docs/completion-fns.md).

Проверки не устанавливают отсутствие уязвимостей, готовность E2EE, резервного восстановления или мобильной доставки уведомлений.

## Сравнение двух моделей в Promptfoo

В каталоге `tools/ai-quality` установите Python-зависимости по инструкции выше и Node.js 24. В PowerShell укажите путь к Python виртуальной среды через `$env:PYTHON = $aiPython`. Модуль сравнения использует те же профили, лимиты и строгую проверку JSON.

```sh
npm ci --prefix compare --ignore-scripts
node compare/eval.mjs ../../mango-docs/tools/ai-quality.json
```

Без имён моделей проверка локальная. Два тестовых источника возвращают эталон и заведомо неверный ответ. В отчёте ожидаются все успешные проверки у первого и ноль у второго. Этот режим проверяет механизм оценки. Качество реальных моделей он не измеряет.

Для платного прогона укажите два разных аргумента вида `openai:MODEL` или `anthropic:MODEL` после пути к профилю. Используйте только синтетические профили. Первая десятка примеров отправляется обоим провайдерам, максимум 20 запросов. Диагностика содержит названия моделей, количество совпадений и номера несовпавших примеров с единицы. Несовпадение хотя бы у одной модели завершает команду с ошибкой. Ответы и тексты профиля обрабатываются внутри Python-адаптера. В Promptfoo поступают только номера и результаты проверок.
