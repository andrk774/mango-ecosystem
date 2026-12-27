"""Small local nearest-neighbour index fitted to reviewed manual passages on startup."""

import math
import re
from collections import Counter
from pathlib import Path

from insights import normalize

VERSION = "0.5.0"
# Only these explicitly selected paragraphs can be returned. Resolve by prefix,
# not line number, so adding a heading never silently replaces an answer.
SOURCES = [
    (
        "ai-forecast",
        "docs/PREVIEW-05.md",
        "Прогноз Mango AI сравнивает",
        "Прогноз Mango AI",
        "как работает прогноз mango ai выбор метода история темп",
    ),
    (
        "ai-review",
        "docs/PREVIEW-05.md",
        "Mango AI ищет повторы",
        "Повторные расходы",
        "как mango ai ищет повторы дубли расходов",
    ),
    (
        "ai-privacy",
        "docs/PREVIEW-05.md",
        "Вопросы получает только",
        "Приватность Mango AI",
        "куда передаются вопросы mango ai хранятся история помощника",
    ),
    (
        "family",
        "docs/PREVIEW-041.md",
        "Откройте «Финансы» → «Семейный журнал»",
        "Семейный журнал",
        "создать семейный журнал пригласить родственника в семью по логину",
    ),
    (
        "invite",
        "docs/PREVIEW-041.md",
        "Участник видит приглашение на обзоре п",
        "Семейный журнал",
        "срок приглашения сколько дней принять отклонить приглашение",
    ),
    (
        "entry",
        "docs/PREVIEW-041.md",
        "После принятия участник видит общие за",
        "Семейный журнал",
        "удаление общей записи кто может удалить операцию в семейном журнале",
    ),
    (
        "revoke",
        "docs/PREVIEW-041.md",
        "Владелец видит список участников и мож",
        "Семейный журнал",
        "выход из журнала отозвать доступ участника сохраняются записи",
    ),
    (
        "recurring",
        "docs/PREVIEW-041.md",
        "Откройте «Финансы» → «Подписки». Подск",
        "Регулярные расходы",
        "как распознать расходы на подписку три ежемесячных списания",
    ),
    (
        "subscription",
        "docs/PREVIEW-041.md",
        "В карточке видны три исходные даты, су",
        "Регулярные расходы",
        "как скрыть предложение подписки календарь пропустить напоминание",
    ),
    (
        "formula",
        "docs/PREVIEW-041.md",
        "В разделе «Финансы» откройте «Как счит",
        "Показатели и прогноз",
        "как считается прогноз расходы формула показатели",
    ),
    (
        "example",
        "docs/PREVIEW-041.md",
        "Например, за первые 10 дней февраля из",
        "Показатели и прогноз",
        "пример будущая операция влияет прогноз",
    ),
    (
        "search",
        "docs/PREVIEW-041.md",
        "Откройте «Все действия» → «Поиск» и вв",
        "Поиск фразой",
        "как искать кафе прошлую неделю найти операции фильтры",
    ),
    (
        "periods",
        "docs/PREVIEW-041.md",
        "Распознаются окончания «сегодня», «вче",
        "Поиск фразой",
        "периоды вчера поиск фраза даты",
    ),
    (
        "literal",
        "docs/PREVIEW-041.md",
        "Ручные даты, заполненная категория, вы",
        "Поиск фразой",
        "без разбора фразы поиск выключить",
    ),
    (
        "fulfill",
        "docs/PREVIEW-04.md",
        "| 1 | A01 | В оплаченном счёте выберит",
        "Выдача заказа",
        "отметить выдачу оплаченного заказа",
    ),
    (
        "refund",
        "docs/PREVIEW-04.md",
        "| 2 | B01 | В отчёте дня, CSV, поступл",
        "Частичный возврат",
        "частичный возврат сколько сумма остается в отчете резерв неизвестна",
    ),
    (
        "attention",
        "docs/PREVIEW-04.md",
        "| 3 | A02 | В «Что требует внимания» п",
        "Сверка платежей",
        "просроченные сверки что требует внимания",
    ),
    (
        "worker",
        "docs/PREVIEW-04.md",
        "| 4 | X01 | GET /health/worker возвращ",
        "Фоновый обработчик",
        "health worker 503 фоновая проверка",
    ),
    (
        "rights",
        "docs/PREVIEW-04.md",
        "| 5 | C01 | Изменить помощника или пра",
        "Права магазина",
        "права сотруднику магазина выдать доступ помощнику",
    ),
    (
        "selection",
        "docs/PREVIEW-04.md",
        "| 6 | D01 | Поиск и экспорт выборки ис",
        "Экспорт выборки",
        "как выгрузить выборку операций csv поиск",
    ),
    (
        "restore",
        "docs/PREVIEW-04.md",
        "| 7 | E01 | Команда drill-latest восст",
        "Восстановление",
        "восстановление копии drill latest",
    ),
    (
        "partner",
        "docs/PAYMENTS.md",
        "Владелец магазина заключает договор с ",
        "Приём платежей через ЮKassa и Т-Банк",
        "оплата у провайдера безопасно покупатель",
    ),
    (
        "poll",
        "docs/PAYMENTS.md",
        "Первый опрос незавершённого внешнего п",
        "Сверка и отклонения",
        "первый опрос платежа время проверка статуса",
    ),
    (
        "reconcile",
        "docs/PAYMENTS.md",
        "Сверка реестра принимает от 1 до 500 с",
        "Сверка и отклонения",
        "сверка реестра лимит строк json",
    ),
    (
        "return",
        "docs/PAYMENTS.md",
        "- При переходе на `/return` кабинет за",
        "Исполнение и ограничения",
        "переход return подтверждение оплата",
    ),
    (
        "link",
        "docs/PAYMENTS.md",
        "В приложении открыть и скопировать пла",
        "Уведомления и возврат в 0.3.0",
        "скопировать платежную ссылку срок действия",
    ),
    (
        "session",
        "docs/OPERATIONS.md",
        "| Локальные сеансы | До 12 часов, при ",
        "Хранение",
        "сколько длится сеанс вход",
    ),
    (
        "messages",
        "docs/OPERATIONS.md",
        "| Диалоги и документы | 90 дней после ",
        "Хранение",
        "хранение диалогов документы после закрытия",
    ),
    (
        "leads",
        "docs/OPERATIONS.md",
        "| Заявки | Отзыв очищает канал, время ",
        "Хранение",
        "отзыв заявки",
    ),
    (
        "migration",
        "docs/OPERATIONS.md",
        "2. Прогоните миграцию на копии. Версия",
        "Обновление и откат",
        "миграция схема базы",
    ),
    (
        "rollback",
        "docs/OPERATIONS.md",
        "4. При ошибке остановите новый экземпл",
        "Обновление и откат",
        "откат обновления старая версия",
    ),
    (
        "members",
        "docs/OPERATIONS.md",
        "Перед выдачей доступа после восстановл",
        "Семейные данные в 0.4.1",
        "снимок семейные приглашения участники",
    ),
    (
        "stop",
        "README.md",
        "Откройте http://127.0.0.1:18456. На уд",
        "Быстрый старт",
        "остановить сервер без удаления данных docker compose",
    ),
    (
        "demo",
        "README.md",
        "Команда `demo` работает только на пуст",
        "Быстрый старт",
        "команда demo счета пользователи учебные",
    ),
    (
        "transfer",
        "README.md",
        "1. Откройте «Моя карта» и заморозьте е",
        "Как проверить",
        "как заморозить карту учебный перевод",
    ),
    (
        "budget",
        "README.md",
        "2. В «Финансах» добавьте доход и расхо",
        "Как проверить",
        "установить лимит бюджет категории",
    ),
    (
        "csv",
        "README.md",
        "3. Для импорта нужен CSV в UTF-8 с раз",
        "Как проверить",
        "импорт csv какой разделитель лимит записей выписка импортировать",
    ),
    (
        "bill",
        "README.md",
        "4. В «Приёме оплат» создайте учебный с",
        "Как проверить",
        "создать учебный счет прием оплат",
    ),
    (
        "bot",
        "docs/PARTNERS.md",
        "В Telegram Mini App менеджер предлагае",
        "Mango Super Bot",
        "аванс через telegram mini app бот",
    ),
    (
        "ack",
        "docs/PARTNERS.md",
        "Получатель сам запрашивает событие POS",
        "Доставка событий",
        "порядок подтвердить получение события заказа транзакция",
    ),
    (
        "receiver",
        "docs/PARTNERS.md",
        "Приёмник ведёт отдельный журнал. Trave",
        "Доставка событий",
        "приемник задержка доставки предупреждение",
    ),
]

IGNORED = set(
    "как когда что кто где или нужен нужна какой какое какая сколько какого какие зачем есть если можно почему при после мне меня этом этот такое его для более мой моя всем может надо было мне уже там чем будет".split()
)


def words(text):
    tokens = re.findall(r"[а-яa-z0-9]+", normalize(text))
    return {w for w in tokens if len(w) >= 3 and w not in IGNORED}


def stem(w):
    return (
        w[:4] if w.startswith("сумм") else (w[:5] if re.fullmatch("[а-я]+", w) else w)
    )


def vector(tokens):
    out = Counter()
    for w in tokens:
        out[stem(w)] += 1
        out["=" + w] += 0.6
        for i in range(len(w) - 2):
            out["#" + w[i : i + 3]] += 0.12
    return out


def passages():
    files = {}
    for key, source, prefix, title, aliases in SOURCES:
        if source not in files:
            try:
                files[source] = (
                    (Path(__file__).parent / source)
                    .read_text(encoding="utf8")
                    .splitlines()
                )
            except (OSError, UnicodeError):
                files[source] = []
        matched = [
            (i, x) for i, x in enumerate(files[source], 1) if x.startswith(prefix)
        ]
        if len(matched) != 1:
            continue  # Omit stale passages. Packaging tests require the complete index.
        line, body = matched[0]
        if body.startswith("|"):
            parts = [s.strip() for s in body.split("|") if s.strip()]
            body = parts[-1] if len(parts) == 3 else " — ".join(parts)
        body = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", body).replace(chr(96), "")
        body = re.sub(r"^(?:\d+\.|-) ", "", body)
        doc = dict(
            id=key, source=source, line=line, version=VERSION, section=title, text=body
        )
        yield doc, words(aliases), words(body)


class Index:
    def __init__(self):
        entries = list(passages())
        df = Counter()
        for _, labels, body in entries:
            df.update(vector(labels | body).keys())
        self.idf = {
            w: 1 + math.log((1 + len(entries)) / (1 + n)) for w, n in df.items()
        }
        self.candidates = []
        for doc, labels, body in entries:
            features = {stem(w) for w in labels | body}
            self.candidates.append((doc, features, self.unit(labels), self.unit(body)))

    def unit(self, tokens):
        raw = {k: v * self.idf.get(k, 4) for k, v in vector(tokens).items()}
        norm = math.sqrt(sum(w * w for w in raw.values())) or 1
        return {k: v / norm for k, v in raw.items()}

    def query(self, text):
        terms = words(text)
        required = {stem(w) for w in terms}
        q = self.unit(terms)
        ranked = []
        for doc, features, labels, body in self.candidates:
            hits = len(features & required)
            if hits < max(2, math.ceil(len(required) * 0.5)):
                continue
            score = sum(
                v * (labels.get(k, 0) * 0.65 + body.get(k, 0) * 0.35)
                for k, v in q.items()
            )
            if score >= 0.12:
                ranked.append((score, doc))
        ranked.sort(key=lambda item: -item[0])
        if not ranked:
            return dict(kind="unknown")
        return dict(kind="help", items=[v for _, v in ranked[:2]])


index = Index()
