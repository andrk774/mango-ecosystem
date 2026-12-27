"use strict";
const tools = {
  find: ["Поиск", "Search"],
  family: ["Семейный журнал", "Users"],
  goals: ["Цели", "ChartPie"],
  calendar: ["Календарь", "CalendarDays"],
  files: ["Документы", "ReceiptText"],
  approvals: ["Второе подтверждение", "Users"],
  panic: ["Срочная помощь", "ShieldCheck"],
  send: ["Перевод", "ArrowUpRight"],
  entry: ["Записать расход", "Plus"],
  issue: ["Новый счёт", "Plus"],
};
const channels = {
  "": "Без предпочтений",
  chat: "Чат",
  text: "Только письменно",
  phone: "По телефону",
  email: "По почте",
};
const rights = {
  read: "просмотр",
  issue: "счета",
  check: "сверка",
  export: "экспорт",
  finance: "расходы",
  payroll: "реестры",
};
function quickBar() {
  const pins = data.pins.filter(
    (k) => k !== "issue" || data.rights.includes("issue"),
  );
  return (
    '<div class="quick actions">' +
    pins
      .map((k) => btn("tool", tools[k][0], tools[k][1], "shortcut", k))
      .join("") +
    btn("assistant", "Mango AI", "Sun", "ai-shortcut") +
    btn("allTools", "Все действия", "LayoutDashboard", "link") +
    (data.family_invites
      ? choose("family", "Приглашения в семью · " + data.family_invites)
      : "") +
    (data.pending
      ? choose("approvals", "На подтверждение · " + data.pending)
      : "") +
    (pins.includes("panic")
      ? ""
      : btn("panic", "Срочная помощь", "ShieldCheck", "urgent")) +
    "</div>"
  );
}
function shopLabel() {
  const p = data.shops.find((x) => x.name === data.owner);
  return p ? p.label + " · @" + p.name : "Выберите магазин";
}
function shopBar() {
  if (!data.shops.length) return "";
  const current = data.shops.find((x) => x.name === data.owner);
  return (
    '<div class="scope">' +
    (data.shops.length > 1
      ? btn("switchShop", shopLabel(), "ChevronDown", "secondary")
      : "<b>" + esc(shopLabel()) + "</b>") +
    (current
      ? "<small>" +
        current.modes.map((x) => modes[x]).join(" / ") +
        " · " +
        current.rights.map((x) => rights[x]).join(", ") +
        "</small>"
      : "") +
    "</div>"
  );
}
function commerceBar() {
  return (
    '<div class="actions quick">' +
    choose("v4attention", "Что требует внимания") +
    (data.owner === data.user.name
      ? choose("v4access", "Права магазина")
      : "") +
    choose("wizard", "Как принимать оплату") +
    choose("business", "Расходы и резерв") +
    (data.rights.includes("check") ? choose("reviews", "Контрагенты") : "") +
    (data.rights.includes("payroll")
      ? choose("payroll", "Проверить реестр")
      : "") +
    choose("find", "Поиск") +
    "</div>"
  );
}
function timeline(b) {
  const events = {
    "bill.created": "Счёт создан",
    "checkout.unknown": "Нет ответа при создании",
    "checkout.pending": "Ссылка получена",
    "check.start": "Запрошена сверка",
  };
  return (
    (b.domain
      ? item(
          b.domain,
          "Ссылка доступна в Mango до " +
            stamp(b.expires) +
            ". У провайдера срок может отличаться. Истечение срока не подтверждает оплату.",
        )
      : "") +
    (b.gateway === "demo"
      ? ""
      : "<small>Последняя сверка · " + stamp(b.checked) + "</small>") +
    (b.timeline
      ? "<details><summary>История счёта</summary>" +
        b.timeline
          .map((t) =>
            item(
              events[t.event] ||
                states[t.event.replace("status.", "")] ||
                "Ошибка сверки",
              stamp(t.at),
            ),
          )
          .join("") +
        "</details>"
      : "") +
    (data.rights.includes("issue")
      ? choose("clone", "Создать по образцу", b.id)
      : "")
  );
}
function dispute(t) {
  if (!t.payment) return "";
  const link = {
    tbank: ["Т-Банк", "https://www.tbank.ru/business/help/"],
    yookassa: ["ЮKassa", "https://yookassa.ru/support/"],
  }[t.payment.gateway];
  return (
    '<aside class="hint">Заказ ' +
    esc(t.bill) +
    " · " +
    stamp(t.created) +
    ". Это внутреннее обращение. Оно не отправляет претензию в банк. " +
    (link
      ? 'Обратитесь к продавцу, в свой банк или в <a rel="noreferrer" target="_blank" href="' +
        link[1] +
        '">поддержку ' +
        link[0] +
        "</a>. Запишите дату и номер ответа в диалоге."
      : "Учебный заказ без списания.") +
    "</aside>"
  );
}
function allTools() {
  dialog(
    "Все действия",
    '<p>Откройте нужный раздел. На обзор можно вынести до трёх действий.</p><div class="toolgrid">' +
      Object.entries(tools)
        .filter(([k]) => k !== "issue" || data.rights.includes("issue"))
        .map(([k, [title, ico]]) => btn("tool", title, ico, "secondary", k))
        .join("") +
      "</div>" +
      choose("v4wallets", "Свои кошельки и бюджет на день") +
      choose("v4holds", "Переводы на паузе") +
      choose("v4attention", "Что требует внимания") +
      choose("pins", "Настроить обзор"),
  );
}
function selectPins() {
  const options = Object.fromEntries(
    Object.entries(tools)
      .filter(([k]) => k !== "issue" || data.rights.includes("issue"))
      .map(([k, v]) => [k, v[0]]),
  );
  dialog(
    "Быстрые действия",
    [0, 1, 2]
      .map((i) =>
        selectBox(
          "Действие " + (i + 1),
          "pin" + i,
          { "": "Не закреплять", ...options },
          data.pins[i],
        ),
      )
      .join(""),
    "Сохранить",
    async (d) => {
      await api("pins", { actions: Object.values(d).filter(Boolean) });
      await changed("Обзор обновлён");
    },
  );
}
async function searchPage(filters = {}, page = 0) {
  const sources = {
    all: "Везде",
    ledger: "Демо-счёт",
    entries: "Личный журнал",
    ...(data.owner ? { bills: "Счета магазина" } : {}),
  };
  const result = await api("find", { ...filters, page });
  const phrase = result.parsed ? filters.q : "";
  if (result.parsed) filters = { ...filters, ...result.parsed, literal: true };
  const downloadable =
    !data.owner ||
    !!filters.category ||
    data.rights.includes("export") ||
    ["ledger", "entries"].includes(filters.source);
  dialog(
    "Поиск операций",
    field(
      "Название, сумма в ₽, номер или фраза",
      "q",
      'maxlength="100" placeholder="Кафе за прошлую неделю"',
      filters.q,
    ) +
      (phrase
        ? '<p class="hint" role="status">«' +
          esc(phrase) +
          "» · " +
          esc(filters.start) +
          " — " +
          esc(filters.end) +
          " (UTC)" +
          (filters.category ? " · категория " + esc(filters.category) : "") +
          ". Фильтры можно изменить.</p>"
        : "<small>Например, «кафе за прошлую неделю» или «метро вчера». Даты определяются по UTC.</small>") +
      field(
        "Категория",
        "category",
        'maxlength="32" list="cats" placeholder="Любая"',
        filters.category,
      ) +
      catList() +
      '<label class="match-literal"><input name="literal" type="checkbox" value="1" ' +
      (filters.literal ? "checked" : "") +
      ">Искать без разбора фразы</label>" +
      choose("find", "Сбросить фильтры") +
      selectBox("Где искать", "source", sources, filters.source) +
      '<div class="datepair">' +
      field("С", "start", 'type="date"', filters.start) +
      field("По", "end", 'type="date"', filters.end) +
      '</div><div id="matches">' +
      (downloadable
        ? choose("v4csv", "Скачать выборку CSV", JSON.stringify(filters))
        : "<small>Для выгрузки счетов нужно право экспорта. Для личной выписки выберите журнал.</small>") +
      group(result.items, (e) =>
        item(
          e.title + " · " + rub(e.amount),
          e.day +
            " · " +
            sources[e.source] +
            " · " +
            e.ref +
            " · " +
            (e.source === "bills"
              ? e.detail
                  .split(" · ")
                  .map((v) => modes[v] || states[v] || v)
                  .join(" · ")
              : e.detail),
          e.source === "bills" ? choose("inspect", "Счёт", e.ref) : "",
        ),
      ) +
      (page
        ? choose("findNext", "Назад", JSON.stringify([filters, page - 1]))
        : "") +
      (result.more
        ? choose("findNext", "Далее", JSON.stringify([filters, page + 1]))
        : "") +
      "</div>",
    "Найти",
    (d) =>
      searchPage(Object.fromEntries(Object.entries(d).filter(([, v]) => v))),
  );
  const form = modal.querySelector("form");
  const results = $("#matches");
  form.append(results);
  form.addEventListener("input", () => (results.hidden = true));
  form.addEventListener("change", () => (results.hidden = true));
}
async function documents() {
  const x = await api("files");
  dialog(
    "Документы и выписки",
    "<h3>Личный журнал</h3>" +
      group(x.months, (m) =>
        item(
          m.month,
          m.count + " операций · текущая версия",
          '<a class="btn secondary" href="/api/export?month=' +
            m.month +
            '">Выписка CSV</a>',
        ),
      ) +
      "<h3>Справки по обращениям</h3>" +
      group(x.docs, (d) =>
        item(
          docNames[d.kind] + " · v" + d.revision,
          "№ " +
            d.ticket +
            " · " +
            topics[d.topic] +
            " · " +
            stamp(d.created) +
            (d.closed ? " — " + stamp(d.closed) + " · закрыто" : " · открыто") +
            (d.bill ? " · заказ " + d.bill : ""),
          '<a class="btn secondary" href="/api/support/' +
            d.ticket +
            "/documents/" +
            d.kind +
            "/" +
            d.revision +
            '">Скачать TXT</a>',
        ),
      ) +
      "<h3>История импортов</h3>" +
      group(x.imports, (f) =>
        item(
          "@" + f.author + " · " + stamp(f.created),
          (f.created
            ? "Принято " +
              f.imported +
              " на " +
              rub(f.total) +
              ", совпало " +
              f.matches +
              ", пропущено " +
              f.skipped
            : "Архивная загрузка без статистики") +
            ". Сейчас в журнале " +
            f.remaining +
            " на " +
            rub(f.balance) +
            " · " +
            f.batch.slice(0, 10),
          choose("v4undo", "Отменить импорт", f.batch),
        ),
      ),
  );
}
async function goals() {
  const { goals } = await api("plans");
  dialog(
    "Цели",
    "<p>Виртуальные суммы. Баланс и расходы не меняются. План включает текущий месяц и месяц цели.</p>" +
      group(
        goals,
        (g) =>
          item(
            g.title + " · " + rub(g.saved) + " из " + rub(g.target),
            "До " + g.deadline + " · " + rub(g.monthly) + " в месяц",
          ) +
          '<progress aria-label="' +
          esc(g.title) +
          '" value="' +
          g.saved +
          '" max="' +
          g.target +
          '"></progress>',
      ) +
      choose("newGoal", "Добавить цель") +
      (goals.length ? choose("move", "Распределить сумму") : ""),
  );
}
const dateField = (label, name = "day", future = true) =>
  field(
    label,
    name,
    'required type="date" ' +
      (future ? "min" : "max") +
      '="' +
      data.today +
      '"',
    data.today,
  );
async function planList() {
  const [{ calendar }, suggestions] = await Promise.all([
    api("plans"),
    api("subscriptions/suggestions"),
  ]);
  dialog(
    "Календарь",
    "<p>Напоминания в кабинете за три дня по UTC. Списаний нет. Подписки повторяются ежемесячно.</p>" +
      (suggestions.length
        ? "<h3>Возможные подписки</h3>" +
          suggestions.map(suggestionCard).join("") +
          "<h3>Мои платежи</h3>"
        : "") +
      group(calendar, (p) =>
        item(
          p.title + " · " + rub(p.amount),
          p.day +
            " · " +
            (p.kind === "subscription" ? "Подписка" : "Обязательство") +
            (p.notified ? " · напоминание отправлено" : ""),
          choose("stop", "Отключить", p.id),
        ),
      ) +
      choose("plan", "Добавить платёж") +
      "<details><summary>Сложно платить по кредиту</summary><p>Сверьте сумму и дату с договором. До срока платежа свяжитесь с кредитором через его официальное приложение. Уточните условия реструктуризации или каникул, запросите письменный ответ и новый график. До согласования действует прежний договор. Mango не выдаёт кредиты и не меняет их условия.</p></details>",
  );
}
async function approvals() {
  const x = await api("guardian"),
    status = {
      allow: "Выполнено",
      deny: "Отклонено",
      pending: "Ожидает",
      cancel: "Отменено",
      revoked: "Согласие отозвано",
      expired: "Срок вышел",
    };
  dialog(
    "Второе подтверждение",
    "<p>Только демо-переводы. Помощник увидит сумму и логины на 24 часа. Отзыв отменит все ожидающие запросы. Средства не резервируются.</p>" +
      field(
        "Логин помощника без @",
        "helper",
        'maxlength="40" placeholder="Оставьте пустым для отзыва"',
        x.helper,
      ) +
      (x.helper ? choose("revokeHelper", "Отозвать согласие") : "") +
      "<h3>Вам на проверку</h3>" +
      group(x.incoming, (r) =>
        item(
          "@" + r.owner + " → @" + r.recipient + " · " + rub(r.amount, true),
          "До " + stamp(r.expires),
          choose("decision", "Одобрить", r.id + "/allow") +
            choose("decision", "Отклонить", r.id + "/deny"),
        ),
      ) +
      "<h3>Ваши запросы</h3>" +
      group(x.outgoing, (r) =>
        item(
          "@" + r.recipient + " · " + rub(r.amount),
          status[r.state] + " · @" + r.helper,
          r.state === "pending"
            ? choose("decision", "Отменить", r.id + "/cancel")
            : "",
        ),
      ),
    "Сохранить выбор",
    async (d) => {
      await api("guardian", d);
      await changed("Настройки подтверждения обновлены");
    },
  );
}
async function businessView() {
  const x = await api("business");
  dialog(
    "Расходы и резерв",
    "<b>" +
      esc(shopLabel()) +
      "</b><small>Поступления с " +
      x.start +
      " по " +
      x.cutoff +
      " UTC. После возвратов. Неизвестные суммы показаны отдельно. Доля " +
      x.rate +
      "% для планирования, без расчёта налога и перевода денег.</small>" +
      group(x.income, (r) =>
        item(
          names[r.gateway] + " · " + modes[r.mode],
          (r.total === null
            ? "Итог неизвестен"
            : rub(r.total) + " · резерв " + rub(r.reserve)) + v4bracket(r),
        ),
      ) +
      (data.rights.includes("finance")
        ? choose("rate", "Изменить долю", x.rate) +
          "<h3>Расходы за равное число дней</h3>" +
          x.periods
            .map(
              (p) =>
                "<details><summary>" +
                p.start +
                " — " +
                p.end +
                " · " +
                rub(p.total) +
                "</summary>" +
                group(p.items, (e) =>
                  item(
                    e.title + " · " + rub(e.amount),
                    e.day +
                      " · № " +
                      e.id +
                      (e.original ? " · возврат к № " + e.original : "") +
                      " · @" +
                      e.actor,
                  ),
                ) +
                "</details>",
            )
            .join("") +
          item(
            "Изменение расходов",
            rub(x.periods[0].total - x.periods[1].total),
          ) +
          choose("expense", "Добавить расход") +
          (x.refundable.length
            ? choose("refund", "Учесть возврат расхода")
            : "")
        : "<small>Для учёта расходов нужны финансовые права.</small>"),
  );
}
async function reviews() {
  const x = await api("business");
  dialog(
    "Контрагенты",
    "<p>Внутренние заметки сотрудника. Источники проверяются вручную. Отметки не блокируют платежи.</p>" +
      choose("review", "Новая отметка") +
      group(x.reviews, (r) =>
        item(
          r.party +
            " · " +
            (r.removed_at ? "Снята" : r.source ? "Проверить" : "Нет данных"),
          (r.source
            ? r.source +
              " от " +
              r.day +
              " · " +
              Math.floor(
                (Date.parse(data.today) - Date.parse(r.day)) / 86400000,
              ) +
              " дн."
            : "Без источника") +
            " · " +
            r.reason +
            " · @" +
            r.actor +
            " · " +
            stamp(r.created) +
            (r.removed_at
              ? "\\nСнял @" +
                r.removed_by +
                " · " +
                stamp(r.removed_at) +
                " · " +
                r.removal
              : ""),
          r.removed_at ? "" : choose("unmark", "Снять", r.id),
        ),
      ),
  );
}
function wizard() {
  dialog(
    "Как принимать оплату",
    selectBox("Где продаёте", "channel", {
      web: "Сайт или переписка",
      store: "Торговая точка",
      partner: "Mango Travel или бот",
    }) +
      "<small>" +
      esc(shopLabel()) +
      "</small>",
    "Проверить готовность",
    async (d) => {
      const shop = (await api("desk")).shop;
      if (d.channel === "partner")
        return dialog(
          "Учебная интеграция",
          "<p>Администратор настраивает отдельный ключ партнёра по инструкции docs/PARTNERS.md. По внешнему номеру создаётся только демо-счёт.</p>" +
            choose("find", "Найти заказ"),
        );
      dialog(
        "Подключение оплаты",
        (d.channel === "store"
          ? "<p>Касса, терминал и QR здесь не подключаются. Для оплаты по ссылке отправьте её через согласованный канал.</p>"
          : "") +
          "<p>Потребуются договор, фискализация, HTTPS, тестовый платёж и разрешение администратора для рабочего магазина. Проверьте режим перед отправкой.</p>" +
          ["yookassa", "tbank"]
            .map((k) =>
              item(
                names[k],
                (modes[data.gateways[k]] || "Недоступно") +
                  " · тест " +
                  (shop.tested.includes(k) ? "пройден" : "не подтверждён") +
                  " · допуск " +
                  (shop.approval.some((v) => v.gateway === k)
                    ? "записан"
                    : "отсутствует"),
              ),
            )
            .join("") +
          (data.rights.includes("issue")
            ? choose("issue", "Перейти к созданию счёта")
            : "<small>Обратитесь к сотруднику с правом выставления счетов.</small>"),
      );
    },
  );
}
async function pilotAction(a, id) {
  switch (a) {
    case "tool":
      close();
      return act(id === "entry" ? "add" : id, "");
    case "pins":
      return selectPins();
    case "allTools":
      return allTools();
    case "switchShop":
      return dialog(
        "Выбор магазина",
        group(data.shops, (p) =>
          item(
            p.label + " · @" + p.name,
            p.modes.map((x) => modes[x]).join(" / ") +
              " · " +
              p.rights.map((x) => rights[x]).join(", "),
            choose(
              "selectShop",
              p.name === data.owner ? "Выбран" : "Выбрать",
              p.name,
            ),
          ),
        ),
      );
    case "selectShop":
      await api("select", { owner: id });
      close();
      clearDesk();
      view = "bills";
      app.replaceChildren();
      await load();
      return;
    case "find":
      return searchPage();
    case "findNext":
      return searchPage(...JSON.parse(id));
    case "files":
      return documents();
    case "goals":
      return goals();
    case "newGoal":
      return dialog(
        "Новая цель",
        field("Название", "title", 'required maxlength="60"') +
          amount() +
          dateField("Срок", "deadline"),
        "Создать",
        async (d) => {
          await api("goals", {
            title: d.title,
            deadline: d.deadline,
            target: money(d.amount, 1000000000),
          });
          await goals();
        },
      );
    case "move": {
      const options = {
        0: "Вне целей",
        ...Object.fromEntries(
          (await api("plans")).goals.map((g) => [
            g.id,
            g.title + " · " + rub(g.saved),
          ]),
        ),
      };
      return dialog(
        "Распределение",
        selectBox("Откуда", "origin", options, "0") +
          selectBox("Куда", "dest", options, Object.keys(options)[1]) +
          amount(),
        "Перенести",
        async (d) => {
          await api("goals/move", {
            origin: +d.origin,
            dest: +d.dest,
            amount: money(d.amount, 1000000000),
          });
          await goals();
        },
      );
    }
    case "subscribeYes":
    case "subscribeNo":
      await api("subscriptions/suggestions/" + id, {
        accept: a === "subscribeYes",
      });
      return planList();
    case "calendar":
      return planList();
    case "plan":
      return dialog(
        "Добавить платёж",
        selectBox("Тип", "kind", {
          subscription: "Подписка · ежемесячно",
          obligation: "Обязательство · один раз",
        }) +
          field("Название", "title", 'required maxlength="60"') +
          dateField("Когда") +
          amount(),
        "Сохранить",
        async (d) => {
          await api("plans", { ...d, amount: money(d.amount, 1000000000) });
          if (view === "payments") await load();
          await planList();
        },
      );
    case "stop":
      await api("plans/" + id + "/stop", {});
      await load();
      return planList();
    case "approvals":
      return approvals();
    case "revokeHelper":
      await api("guardian", { helper: "" });
      return changed("Помощник отключён");
    case "decision": {
      const [pid, decision] = id.split("/");
      return dialog(
        "Подтвердите выбор",
        "<p>" +
          esc(
            {
              allow: "Разрешить этот демо-перевод?",
              deny: "Отклонить запрос?",
              cancel: "Отменить запрос?",
            }[decision],
          ) +
          "</p>",
        "Подтвердить",
        async () => {
          await api("guardian/" + pid, { decision });
          await changed("Решение сохранено");
        },
      );
    }
    case "panic":
      return dialog(
        "Срочная помощь",
        "<p>При подозрении на мошенничество сразу позвоните в свой банк по номеру на карте. Заблокируйте реальные карты через официальный канал. Не сообщайте коды. Сохраните дату и номер операции.</p><p>Здесь можно заморозить демо-карту, отменить ожидающие согласования и закрыть все ваши сеансы Mango Bank. Это не останавливает реальные операции и не завершает сеансы Mango ID.</p>",
        "Заморозить и выйти везде",
        async () => {
          await api("security/panic", {});
          login();
          message("Демо-карта заморожена. Сеансы Mango Bank завершены.");
        },
      );
    case "wizard":
      return wizard();
    case "business":
      return businessView();
    case "rate":
      return dialog(
        "План резерва",
        field(
          "Доля поступлений, %",
          "rate",
          'required type="number" min="0" max="100"',
          id,
        ),
        "Применить",
        async (d) => {
          await api("reserve", { rate: +d.rate });
          await businessView();
        },
      );
    case "expense":
    case "refund": {
      const refund = a === "refund",
        request = key();
      const opts = refund ? (await api("business")).refundable : [];
      return dialog(
        refund ? "Возврат расхода" : "Расход магазина",
        (refund
          ? selectBox(
              "Исходная запись",
              "original",
              Object.fromEntries(
                opts.map((e) => [
                  e.id,
                  "№ " + e.id + " · " + e.title + " · до " + rub(e.available),
                ]),
              ),
            )
          : "") +
          field("Описание", "title", 'required maxlength="80"') +
          amount() +
          dateField("Дата UTC", "day", false) +
          "<small>Только запись в учёте. Деньги не переводятся.</small>",
        "Записать",
        async (d) => {
          await api("expenses", {
            ...d,
            key: request,
            amount: money(d.amount, 1000000000),
            original: +d.original || 0,
          });
          await businessView();
        },
      );
    }
    case "reviews":
      return reviews();
    case "review":
      return dialog(
        "Новая отметка",
        field("Контрагент", "party", 'required maxlength="80"') +
          field("Источник, если доступен", "source", 'maxlength="150"') +
          field("Дата данных", "day", 'type="date" max="' + data.today + '"') +
          textarea("reason", "Основание решения", 200),
        "Добавить",
        async (d) => {
          await api("reviews", { ...d, day: d.day || null });
          await reviews();
        },
      );
    case "unmark":
      return dialog(
        "Снять отметку",
        textarea("reason", "Причина", 200),
        "Снять",
        async (d) => {
          await api("reviews/" + id + "/remove", d);
          await reviews();
        },
      );
    case "payroll":
      return dialog(
        "Учебный реестр",
        "<p>Только синтетические коды. Вставьте CSV с суммами в копейках. Файл не хранится. Отправка выплат отключена.</p><pre>code;kopecks\nTEST-001;10000\nTEST-002;20000</pre>" +
          textarea("text", "Реестр", 30000) +
          field(
            "Ожидаемый итог, ₽",
            "expected",
            'inputmode="decimal" required',
          ),
        "Проверить",
        async (d) => {
          const r = await api("payroll", {
            ...d,
            expected: money(d.expected, 50000000000),
          });
          dialog(
            r.ok ? "Итог совпадает" : "Исправьте реестр",
            item(
              "Принято строк · " + r.count,
              rub(r.total) + " · Выплаты не отправлялись",
            ) +
              r.errors.map((e) => item(e)).join("") +
              choose("payroll", "Проверить другой"),
          );
        },
      );
    case "channel":
      return dialog(
        "Способ ответа",
        selectBox("Как удобнее получить ответ", "channel", channels, id) +
          "<small>Выбор увидит менеджер. Для удаления выберите «Без предпочтений».</small>",
        "Сохранить",
        async (d) => {
          await api("meeting/channel", d);
          await changed("Предпочтение обновлено");
        },
      );
    default:
      return deskAction(a, id);
  }
}
