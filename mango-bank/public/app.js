"use strict";
const $ = (q) => document.querySelector(q),
  app = $("#app"),
  modal = $("#modal");
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name, n = 20) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const logo = `<div class="brand"><img src="/static/mango.svg" alt="">Mango<span>Bank</span></div>`;
const btn = (action, title, symbol, cls = "", id = "") =>
  `<button type="button" data-act="${action}" data-id="${esc(id)}" class="${cls}">${symbol ? icon(symbol, 18) : ""}${esc(title)}</button>`;
const mini = (a, label, ico, id = "") =>
  `<button type="button" data-act="${a}" data-id="${esc(id)}" class="mini" aria-label="${label}" title="${label}">${icon(ico)}</button>`;
const field = (title, key, props = "", val = "") =>
  `<label>${title}<input name="${key}" value="${esc(val)}" ${props}></label>`;
const amount = () =>
  field(
    "Сумма, ₽",
    "amount",
    'inputmode="decimal" placeholder="0,00" required maxlength="14"',
  );
const names = { demo: "Учебная оплата", yookassa: "ЮKassa", tbank: "Т-Банк" };
const modes = { demo: "Демо", test: "Тест", live: "Реальные платежи" };
const states = {
  paid: "Оплачен",
  pending: "Ожидает оплаты",
  cancelled: "Отменён",
  unknown: "Уточняем",
  refunded: "Возвращён",
  partial_refund: "Частичный возврат",
};
const colors = [
  "#4766f3",
  "#23b99a",
  "#ffad48",
  "#ac83f7",
  "#f26e8d",
  "#88b7e7",
];
const types = {
  Продукты: "ShoppingBasket",
  Транспорт: "Car",
  Кафе: "Coffee",
  Подписки: "Tv",
  Переводы: "ArrowRightLeft",
  Пополнение: "Wallet",
  Покупки: "ShoppingCart",
  Дом: "House",
  Зарплата: "Banknote",
};
const routes = {
  home: ["Обзор", "LayoutDashboard"],
  payments: ["Платежи", "Wallet"],
  send: ["Переводы", "ArrowRightLeft"],
  budget: ["Финансы", "ChartPie"],
  bills: ["Приём оплат", "ReceiptText"],
};
let data,
  view = "home",
  hidden = false,
  month = "",
  handler = null,
  timer,
  revision = 0;
function message(text) {
  clearTimeout(timer);
  const box = $("#toast");
  box.textContent = text;
  box.hidden = false;
  timer = setTimeout(() => (box.hidden = true), 4500);
}
function rub(cents, force = false) {
  if (hidden && !force) return "•••• ₽";
  return (
    (cents / 100).toLocaleString("ru-RU", {
      minimumFractionDigits: cents % 100 ? 2 : 0,
      maximumFractionDigits: 2,
    }) + " ₽"
  );
}
function money(str, max = 100000000) {
  const clean = str.trim().replace(",", ".");
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(clean))
    throw Error("Введите сумму в рублях, до двух знаков после запятой");
  const [a, b = ""] = clean.split("."),
    v = Number(a) * 100 + Number(b.padEnd(2, "0"));
  if (!v || v > max)
    throw Error("Допустимая сумма от 0,01 до " + rub(max, true));
  return v;
}
function key() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function initials(label) {
  return esc(
    label
      .split(" ")
      .slice(0, 2)
      .map((x) => x[0])
      .join("")
      .toUpperCase(),
  );
}
function date(day, opts = { day: "numeric", month: "short" }) {
  return new Date(day + "T12:00:00").toLocaleDateString("ru-RU", opts);
}
async function api(path, body, scope = data?.owner) {
  const actor = data?.user.name;
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Mango": "1",
      ...(actor && (path === "assistant" || path.startsWith("payment-prefs"))
        ? { "X-Mango-User": actor }
        : {}),
      ...(scope ? { "X-Mango-Shop": scope } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const val = await r.json().catch(() => ({ detail: "Нет ответа сервера" }));
  if (!r.ok) {
    if (r.status === 401 && data) login();
    if (r.status === 428 && data) {
      await api("logout", {});
      login();
    }
    throw Error(val.detail || "Ошибка запроса");
  }
  if (
    actor !== data?.user.name ||
    (!path.startsWith("state?") &&
      scope !== data?.owner &&
      !path.startsWith("desk"))
  )
    throw Error("Контекст изменился. Обновите страницу");
  return val;
}
modal.addEventListener("close", () => {
  if (!modal.open && modal.querySelector(".ai-shell")) {
    modal.replaceChildren();
    handler = null;
  }
});
function close() {
  modal.close();
  modal.replaceChildren();
  handler = null;
}
function dialog(title, html, label = "", callback = null) {
  handler = callback;
  modal.innerHTML = `<div class="line"><h2 id="dialog-title">${esc(title)}</h2>${mini("close", "Закрыть", "X")}</div>
 <form id="action">${html}<div role="alert"></div>${label ? `<button class="primary" type="submit">${esc(label)}</button>` : ""}</form>`;
  if (!modal.open) modal.showModal();
  modal.querySelector("[data-act=close]").focus();
  modal.scrollTop = 0;
}
function login() {
  clearTimeout(timer);
  $("#toast").hidden = true;
  revision++;
  clearDesk();
  data = null;
  month = "";
  view = "home";
  hidden = false;
  close();
  app.innerHTML = `<main class="auth"><div class="loginHero">${logo}<h1>Деньги<br>под контролем</h1><p>Планируйте бюджет, следите за расходами и пробуйте переводы на демо-счёте.</p>${plastic("0248")}</div>
 <form id="signin"><div class="mobilelogo">${logo}</div><h1>Вход в Mango Bank</h1><p>Введите данные своей учётной записи.</p>${field("Логин", "name", 'required autocomplete="username" autofocus placeholder="Ваш логин"')}${field("Пароль", "password", 'required type="password" autocomplete="current-password" placeholder="Ваш пароль"')}<div role="alert"></div><button class="primary">Войти ${icon("ArrowRight")}</button><small>Демо-счёт работает на учебных данных. Банковские услуги не предоставляются.</small></form></main>`;
  api("identity")
    .then((v) => {
      if (v.enabled)
        $("#signin")?.insertAdjacentHTML(
          "beforeend",
          '<a class="btn" href="/auth/start">Войти через Mango ID</a>',
        );
    })
    .catch(() => {});
}
function plastic(suffix) {
  return `<div class="plastic"><div class="line"><b>Mango</b>${icon("Wifi", 22)}</div><div class="chip"></div><div class="line"><strong>•••• &nbsp;${esc(suffix)}</strong><span>DEMO</span></div></div>`;
}
function empty(msg) {
  return `<div class="empty">${icon("ReceiptText", 30)}${esc(msg)}</div>`;
}
function title(t, r = "") {
  return `<div class="line heading"><h2>${esc(t)}</h2>${r}</div>`;
}
function transactions(items, personal = false) {
  if (!items.length) return empty("За этот месяц операций пока нет");
  return items
    .map((e) => {
      const i = Object.keys(types).indexOf(e.category),
        amount = (e.amount > 0 ? "+" : "−") + rub(Math.abs(e.amount));
      return `<div class="entry"><div class="symbol c${i < 0 ? 5 : i % 6}">${icon(i < 0 ? "ReceiptText" : types[e.category], 21)}</div>
 <div class="grow"><b>${esc(e.title)}</b><small>${esc(e.category)} · ${date(e.day)}${e.counterparty ? " · @" + esc(e.counterparty) : ""}</small></div>
 <b class="value ${e.amount > 0 ? "positive" : ""}">${amount}</b>${personal ? mini("v4edit", "Изменить запись", "Pencil", e.id) + mini("remove", "Удалить запись", "Trash2", e.id) : ""}</div>`;
    })
    .join("");
}
function chart(list) {
  const total = list.reduce((s, e) => s + e.amount, 0);
  if (!total) return empty("Нет расходов за этот месяц");
  const parts =
    list.length > 5
      ? [
          ...list.slice(0, 4),
          {
            category: "Остальное",
            amount: list.slice(4).reduce((n, e) => n + e.amount, 0),
          },
        ]
      : list;
  let prev = 0;
  const rings = parts
    .map((e, i) => {
      const size = (e.amount * 100) / total,
        gap = parts.length > 1 ? Math.min(size / 3, 0.95) : 0;
      const segment = `<circle cx="70" cy="70" r="60" fill="none" stroke-width="16" pathLength="100" stroke="${colors[i]}" stroke-dasharray="${size - gap} 100" stroke-dashoffset="-${prev}" transform="rotate(-90 70 70)" />`;
      prev += size;
      return segment;
    })
    .join("");
  return `<div class="chart"><div class="ring"><svg viewBox="0 0 140 140" aria-hidden="true">${rings}</svg><div><small>Всего</small><b class="${total >= 10000000 ? "dense" : ""}">${rub(total)}</b></div></div>
 <div class="legend">${parts.map((e, i) => `<div class="line"><span><i class="dot d${i}"></i>${esc(e.category)}</span><b>${rub(e.amount)}</b></div>`).join("")}</div></div>`;
}
function contacts() {
  return `<div class="contacts">${data.contacts.map((p, i) => `<button data-act="send" data-id="${esc(p.name)}"><span class="avatar c${(i + 3) % 6}">${initials(p.label)}</span>${esc(p.label.split(" ")[0])}</button>`).join("")}<button data-act="send"><span class="avatar dashed">${icon("Plus")}</span>Другой</button></div>`;
}
function home() {
  return `<div class="grid">
 <section class="hero"><div class="hero-content"><div class="hero-label">Доступный баланс ${mini("hide", hidden ? "Показать суммы" : "Скрыть суммы", hidden ? "EyeOff" : "Eye")}</div>
 <div class="balance">${rub(data.balance)}</div>
 <div class="sub">Демо-счёт · @${esc(data.user.name)}</div>
 <div class="actions">${btn("send", "Перевести", "ArrowUpRight", "white") + btn("card", data.user.frozen ? "Заморожена" : "Моя карта", "CreditCard", "glass")}</div></div>
 ${plastic(data.user.suffix)}</section>
 <section class="panel summary">${title("Расходы", "<small>Демо-счёт</small>")}${chart(data.expenses)}</section>
 <section class="panel recent">${title("Последние операции", btn("history", "Все", "ChevronRight", "link"))}${transactions(data.history.slice(0, 5))}</section>
 <div class="stack"><section class="panel">${title("Быстрый перевод")}${contacts()}</section>
 <section class="panel guide"><div class="symbol c0">${icon("PieChart", 24)}</div><h2>Личный бюджет</h2><p>Добавьте расходы или загрузите выписку. Демо-переводы учитываются отдельно.</p>${btn("budget", "Открыть финансы", "ArrowRight", "link")}</section></div>
 </div>`;
}
function sendForm(to = "") {
  return `<div class="grid"><section class="panel">${title("Перевод по логину", btn("payments", "Все платежи", "Wallet", "link"))}<form id="transfer">
 ${field("Получатель", "recipient", 'required pattern="[a-z][a-z0-9_.\\-]{1,39}" placeholder="Логин без @" maxlength="40"', to)}
 ${amount()}${field("Сообщение", "note", 'maxlength="80" placeholder="Необязательно"')}
 <p>Доступно на демо-счёте · ${rub(data.balance)}</p><div role="alert"></div>
 ${data.user.frozen ? btn("card", "Разморозить карту", "Snowflake", "primary") : '<button class="primary">Проверить перевод</button>'}
 ${btn("paySave", "Сохранить шаблон", "Copy", "secondary")}</form></section>
 <div class="stack"><section class="panel">${title("Получатели")}${contacts()}</section><section class="panel">${title("Переводы за месяц")}${transactions(data.history.filter((e) => e.category === "Переводы").slice(0, 6))}</section></div></div>`;
}
function budgets() {
  return (
    data.budgets
      .map((e) => {
        const spent =
          data.personal.find((x) => x.category === e.category)?.amount || 0;
        return `<div class="budget"><div class="line"><b>${esc(e.category)}</b>${mini("budgetEdit", "Изменить лимит", "Pencil", e.category)}</div>
 <progress max="${e.amount}" value="${Math.min(e.amount, spent)}" class="${spent > e.amount ? "over" : ""}"></progress><small>${rub(spent)} из ${rub(e.amount)}${spent > e.amount ? " · превышение на " + rub(spent - e.amount) : ""}</small></div>`;
      })
      .join("") || empty("Установите лимит на категорию")
  );
}
function finance() {
  const t = data.totals;
  return `<div class="metrics">${[
    ["Доходы", t.income, "TrendingUp"],
    ["Расходы", t.spent, "TrendingDown"],
    ["Разница", t.income - t.spent, "Wallet"],
  ]
    .map(
      ([label, value, name], i) =>
        `<div class="panel metric"><span class="symbol c${[1, 2, 0][i]}">${icon(name)}</span><div><small>${label}</small><h2>${rub(value)}</h2>${financeHint(i)}</div></div>`,
    )
    .join("")}</div>
 <div class="grid"><section class="panel recent">
 ${title("Личные операции", btn("add", "Добавить", "Plus", "primary"))}
 <div class="actions csv">${btn("upload", "Импорт CSV", "Upload", "secondary")}<a class="btn secondary" href="/api/export?month=${month}">${icon("Download", 17)} Скачать CSV</a></div>
 <div class="actions">${btn("report", "Отчёт и прогноз", "ChartPie", "link")}${btn("family", "Семейный журнал", "Users", "link")}${btn("calendar", "Подписки", "CalendarDays", "link")}</div>${transactions(data.entries, true)}${t.count > 500 ? "<p>Показано 500 операций. Весь месяц доступен в CSV.</p>" : ""}</section>
 <div class="stack"><section class="panel">${title("Бюджеты", btn("budgetEdit", "Лимит", "Plus", "link"))}${budgets()}</section>
 <section class="panel summary">${title("По категориям")}${chart(data.personal)}</section></div></div>`;
}
function invoicePage() {
  return (
    commerceBar() +
    `<section class="panel"><div class="line heading"><h2>Счета на оплату</h2>${data.rights.includes("issue") ? btn("issue", "Создать счёт", "Plus", "primary") : ""}</div>
 <p>Оплата по ссылке на стороне партнёра. Деньги поступают продавцу по договору с провайдером. Демо-счёт остаётся без изменений.</p>
 <div class="actions">${Object.entries(data.gateways)
   .map(
     ([gateway, m]) =>
       `<span class="pill ${m}">${names[gateway]} · ${modes[m]}</span>`,
   )
   .join("")}</div>
 ${btn("desk", "Сверка и контроль", "ShieldCheck", "link", "store")}${data.bills.length ? data.bills.map((b) => `<button class="entry bill" data-act="detail" data-id="${b.id}"><span class="symbol c0">${icon("ReceiptText")}</span><div class="grow"><b>${esc(b.title)}</b><small>${names[b.gateway]} · ${modes[b.mode]} · ${states[b.status]}</small></div><b>${rub(b.amount)}</b>${icon("ChevronRight", 16)}</button>`).join("") : empty("Создайте первый счёт")}</section>`
  );
}
function render(to = "") {
  const u = data.user;
  if (view === "bills" && !u.merchant) view = "home";
  const activeTab = view === "send" ? "payments" : view;
  const menu = Object.entries(routes)
    .filter(([k]) => k !== "send" && (k !== "bills" || u.merchant))
    .map(([k, [title, ico]]) => btn(k, title, ico, activeTab === k ? "active" : ""))
    .join("");
  const now = date(month + "-01", { year: "numeric", month: "long" }).replace(
    " г.",
    "",
  );
  app.innerHTML = `<header><div class="bar">${logo}<nav>${menu}</nav><div class="profile">${btn("desk", "Сервисы", "Settings", "desklink")}<span class="avatar">${initials(u.label)}</span><b>${esc(u.label.split(" ")[0])}</b>${mini("logout", "Выйти", "LogOut")}</div></div></header>
 <main><div class="line pageTitle"><div class="actions"><h1>${view === "desk" ? "Сервисы" : view === "budget" ? "Личные финансы" : routes[view][0]}</h1>
 ${["home", "send", "payments"].includes(view) ? '<span class="pill demo">Демо-режим</span>' : ""}</div>
 ${view === "payments" ? payScanButton() : !["bills", "desk"].includes(view) ? `<label class="period">${icon("CalendarDays", 17)}${now}${icon("ChevronDown", 16)}<input type="month" value="${month}" aria-label="Месяц"></label>` : ""}</div>
 ${["home", "desk", "bills"].includes(view) ? shopBar() : ""}${view === "home" ? quickBar() : ""}${view === "home" && data.notices.length ? notices() : ""}${view === "desk" ? deskView() : view === "home" ? home() : view === "payments" ? paymentsPage() : view === "send" ? sendForm(to) : view === "budget" ? finance() : invoicePage()}
 <footer>${icon("ShieldCheck", 16)} Mango Bank · Учебные счета и личный учёт. Сервис не является банком.</footer></main>`;
  $("nav .active")?.setAttribute("aria-current", "page");
  if (view === "payments") setupPayments();
}
async function load(to = "", keepDraft = false) {
  const tick = ++revision;
  const info = await api("state?month=" + encodeURIComponent(month));
  if (data && data.user.name !== info.user.name) {
    location.reload();
    return;
  }
  const desk =
    view === "desk"
      ? await api(
          "desk" + (deskDay ? "?day=" + deskDay : ""),
          undefined,
          info.owner,
        )
      : null;
  if (view === "payments") {
    const [prefs, plans] = await Promise.all([
      api("payment-prefs", undefined, info.owner),
      api("plans", undefined, info.owner),
    ]);
    info.payPrefs = prefs;
    info.calendar = plans.calendar;
  }
  if (tick !== revision) return;
  const transfer = keepDraft && view === "send" && $("#transfer");
  const draft = transfer && new FormData(transfer);
  if (data && data.owner !== info.owner) close();
  deskData = desk;
  data = info;
  month = info.month;
  render(draft ? draft.get("recipient") : to);
  if (draft) {
    for (const field of ["amount", "note"])
      $("#transfer").elements[field].value = draft.get(field);
  }
}
const catList = () =>
  '<datalist id="cats">' +
  [
    ...new Set([
      ...Object.keys(types),
      ...data.budgets.map((x) => x.category),
      ...data.personal.map((x) => x.category),
    ]),
  ]
    .map((c) => `<option value="${esc(c)}"></option>`)
    .join("") +
  "</datalist>";
const category = (val = "") =>
  field(
    "Категория",
    "category",
    'maxlength="32" placeholder="Например, продукты" list="cats" required',
    val,
  ) + catList();
function detail(b) {
  const waiting = b.status === "pending";
  const allowed = data.rights.includes("check");
  if (b.status === "unknown" && data.preferences.optin)
    api("experiment/unknown_shown", {}).catch(() => {});
  dialog(
    "Счёт на оплату",
    `<span class="pill ${b.mode}">${names[b.gateway]} · ${modes[b.mode]}</span><h1>${rub(b.amount, true)}</h1><b>${esc(b.title)}</b><p>${states[b.status]}</p>
 <small>Номер заказа</small><code>${b.id}</code>
 ${statusHelp(b)}${v4bill(b)}${timeline(b)}
 <span hidden data-order="${esc(b.id)}"></span>${data.owner === data.user.name ? (b.ticket ? btn("thread", "Открыть обращение № " + b.ticket, "Users", "link", b.ticket) : btn("ticket", "Вопрос по счёту", "Users", "link", b.id)) : ""}
 ${waiting && data.owner === data.user.name ? btn("remind", "Напомнить об оплате", "Bell", "link", b.id) : ""}
 ${waiting && b.url ? `${btn("checkout", "Открыть оплату", "ExternalLink", "primary", b.id)}${btn("copy", "Скопировать ссылку", "Copy", "secondary", b.id)}` : ""}
 ${
   !allowed
     ? ""
     : b.gateway === "demo"
       ? waiting
         ? "<p>Имитация оплаты. Деньги не списываются.</p>" +
           btn("paid", "Смоделировать оплату", "Check", "primary", b.id) +
           btn("cancelled", "Отменить счёт", "X", "secondary", b.id)
         : ""
       : (b.status === "unknown"
           ? field(
               "ID платежа в кабинете продавца",
               "remote",
               'required maxlength="64"',
             )
           : "") +
         "<p>Проверьте статус через API партнёра перед выдачей заказа.</p>"
 }`,
    allowed && b.gateway !== "demo" ? "Проверить статус" : "",
    async (d) => {
      if (b.status === "unknown" && data.preferences.optin)
        await api("experiment/retry_intent", {});
      await api("bills/" + b.id + "/check", d);
      await load();
      detail(await api("bills/" + b.id));
    },
  );
}
async function changed(msg) {
  close();
  await load();
  message(msg);
}
async function act(a, id, button) {
  if (/^pay[A-Z]/.test(a)) return paymentAction(a, id, button);
  if (a === "assistant" || a.startsWith("ai")) return aiAction(a, id);
  if (a.startsWith("family")) return familyAction(a, id);
  if (a.startsWith("v4")) return v4action(a, id, button);
  if (a === "close") return close();
  if (a === "logout") {
    await api("logout", {});
    return login();
  }
  if (Object.hasOwn(routes, a)) {
    if (modal.open) close();
    view = a;
    await load(id);
    window.scrollTo(0, 0);
    return;
  }
  if (a === "hide") {
    hidden = !hidden;
    return render();
  }
  if (a === "card") {
    const frozen = !!data.user.frozen;
    return dialog(
      "Моя демо-карта",
      `<div class="cardbox">${plastic(data.user.suffix)}</div><b>${frozen ? "Карта заморожена" : "Карта активна"}</b><p>Заморозка запрещает исходящие демо-переводы. Получать переводы можно в любом случае. Номер карты учебный.</p>`,
      frozen ? "Разморозить" : "Заморозить",
      async () => {
        await api("card", { frozen: !frozen });
        await changed(frozen ? "Карта активна" : "Карта заморожена");
      },
    );
  }
  if (a === "history")
    return dialog(
      "История демо-счёта",
      transactions(data.history) +
        (data.history.length === 500
          ? "<p>Показаны последние 500 операций.</p>"
          : ""),
    );
  if (a === "add") {
    return dialog(
      "Личная операция",
      '<label>Вид операции<select name="sign"><option value="-1">Расход</option><option value="1">Доход</option></select></label>' +
        field("Описание", "title", 'required maxlength="80"') +
        amount() +
        category() +
        btn("suggest", "Подсказать категорию", "Search", "link") +
        '<small id="suggestion"></small>' +
        field(
          "Дата",
          "day",
          'type="date" required',
          month === data.today.slice(0, 7) ? data.today : month + "-01",
        ),
      "Сохранить",
      async (d) => {
        await api("entries", {
          day: d.day,
          title: d.title,
          category: d.category,
          amount: money(d.amount, 1000000000) * Number(d.sign),
        });
        month = d.day.slice(0, 7);
        await changed("Запись сохранена");
      },
    );
  }
  if (a === "remove")
    return dialog(
      "Удалить запись?",
      `<p>${esc(data.entries.find((e) => e.id === Number(id)).title)}. Итоги месяца будут пересчитаны.</p>`,
      "Удалить",
      async () => {
        await api("entries/" + id + "/delete", {});
        await changed("Запись удалена");
      },
    );
  if (a === "budgetEdit") {
    const item = data.budgets.find((b) => b.category === id);
    return dialog(
      item ? "Изменить бюджет" : "Лимит на месяц",
      (item ? `<b>${esc(id)}</b>` : category()) +
        field(
          "Лимит, ₽",
          "amount",
          'inputmode="decimal" required maxlength="14"',
          item ? (item.amount / 100).toFixed(2) : "",
        ) +
        (item ? "<small>Укажите 0, чтобы убрать лимит.</small>" : ""),
      "Сохранить",
      async (d) => {
        await api("budgets", {
          month,
          category: item ? id : d.category,
          amount: item && d.amount === "0" ? 0 : money(d.amount, 1000000000),
        });
        await changed("Лимиты обновлены");
      },
    );
  }
  if (a === "upload")
    return dialog(
      "Выписка CSV",
      "<p>Файл UTF-8 до 500 операций. Укажите расходы со знаком минус. Не включайте номера карт и реквизиты.</p><pre>date;description;amount;category\n" +
        data.today +
        ';Ужин;-1250,50;Кафе</pre><input type="file" name="source" accept=".csv" required>',
      "Проверить выписку",
      async (d) => {
        if (d.source.size > 500000)
          throw Error("Размер файла превышает 500 КБ");
        const text = new TextDecoder("utf-8", { fatal: true }).decode(
          await d.source.arrayBuffer(),
        );
        const r = await api("import", { text });
        dialog(
          "Проверка выписки",
          `<p>Операций — ${r.count}. Изменение за период — ${rub(r.total, true)}. Показаны первые ${r.sample.length}.</p>${transactions(r.sample)}${overlapPrompt(r.duplicates)}`,
          "Добавить операции",
          async (choice) => {
            const res = await api("import", {
              text,
              confirm: r.fingerprint,
              ...choice,
            });
            month = res.month;
            await changed("Выписка загружена");
          },
        );
      },
    );
  if (a === "issue" || a === "clone") {
    const base = a === "clone" ? await api("bills/" + id) : null;
    const request = key();
    dialog(
      "Новый счёт",
      field(
        "Назначение",
        "title",
        'required maxlength="80" placeholder="Например, заказ № 15"',
        base?.title,
      ) +
        (base
          ? field(
              "Сумма, ₽",
              "amount",
              'required inputmode="decimal"',
              (base.amount / 100).toFixed(2),
            )
          : amount()) +
        v4editor(base?.cart) +
        `<label>Способ оплаты<select name="gateway">${Object.entries(
          data.gateways,
        )
          .map(
            ([k, m]) =>
              `<option value="${k}">${names[k]} · ${modes[m]}</option>`,
          )
          .join("")}</select></label>` +
        (Object.keys(data.gateways).length === 1
          ? "<small>Для подключения ЮKassa и Т-Банка нужны настройки магазина. В учебном профиле доступна только имитация.</small>"
          : ""),
      "Продолжить",
      async (d) => {
        v4read(d);
        const mode = data.gateways[d.gateway],
          amt = money(d.amount);
        dialog(
          "Проверьте счёт",
          `<span class="pill ${mode}">${modes[mode]}</span><h2>${rub(amt, true)}</h2><b>${esc(d.title)}</b>${v4cart(d.cart)}<p>Получатель · ${esc(shopLabel())}</p><p>${names[d.gateway]}${mode === "live" ? " · Ссылка позволит покупателю оплатить заказ реальными деньгами." : ""}</p>`,
          mode === "live" ? "Создать реальную ссылку" : "Создать счёт",
          async () => {
            const b = await api("bills", {
              ...d,
              amount: amt,
              mode,
              key: request,
              confirm_live: mode === "live",
            });
            await load();
            detail(await api("bills/" + b.id));
          },
        );
      },
    );
    return v4sync();
  }
  if (a === "copy") {
    const b = await api("bills/" + id);
    if (!b.url) {
      detail(b);
      throw Error("Ссылка недоступна");
    }
    await navigator.clipboard.writeText(b.url);
    return message("Ссылка скопирована");
  }
  if (a === "detail") return detail(await api("bills/" + id));
  if (["paid", "cancelled"].includes(a)) {
    const r = await api("bills/" + id + "/simulate", { result: a });
    await load();
    detail(await api("bills/" + r.id));
    return;
  }
  return pilotAction(a, id);
}
function fail(err) {
  const alert = modal.open ? $("dialog [role=alert]") : $("main [role=alert]");
  if (alert) {
    alert.textContent = err.message;
    alert.tabIndex = -1;
    alert.focus();
  } else message(err.message);
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  b.disabled = true;
  try {
    await act(b.dataset.act, b.dataset.id || "", b);
  } catch (err) {
    fail(err);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    button = f.querySelector("button:not([type=button])");
  if (!button || button.disabled) return;
  button.disabled = true;
  const d = Object.fromEntries(new FormData(f));
  try {
    if (f.id === "signin") {
      await api("login", d);
      await load();
    } else if (f.id === "transfer") {
      const args = { ...d, key: key(), amount: money(d.amount) };
      const to = await api("transfer/preview", args);
      dialog(
        "Подтвердите перевод",
        `<span class="pill demo">Учебные средства</span><h1>${rub(args.amount, true)}</h1><b>${esc(to.label)} · @${esc(to.recipient)}</b><p>${esc(d.note)}</p>${to.pause ? "<p>Первый крупный перевод этому получателю. Через минуту понадобится повторное подтверждение.</p>" : ""}${to.helper ? "<small>Нужно подтверждение @" + esc(to.helper) + "</small>" : ""}`,
        to.pause
          ? "Поставить на паузу"
          : to.helper
            ? "Запросить подтверждение"
            : "Перевести",
        async () => {
          const result = await api("transfer", args);
          if (result.hold) return v4holds();
          view = "home";
          month = "";
          await changed(
            result.pending
              ? "Ждём подтверждения помощника"
              : "Демо-перевод выполнен",
          );
        },
      );
    } else await handler?.(d);
  } catch (err) {
    fail(err);
  } finally {
    button.disabled = false;
  }
});
document.addEventListener("change", async (e) => {
  if (e.target.type === "month" && e.target.value) {
    month = e.target.value;
    try {
      await load();
    } catch (err) {
      fail(err);
    }
  }
});
document.addEventListener("click", (e) => {
  if (e.target.type === "month") e.target.showPicker?.();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !data) return;
  const open = modal.open && modal.querySelector("[data-order]")?.dataset.order;
  if (modal.open && !open) return;
  try {
    await load("", true);
    if (open && modal.open) {
      const b = await api("bills/" + open);
      if (modal.querySelector("[data-order]")?.dataset.order === open)
        detail(b);
    }
  } catch (err) {
    fail(err);
  }
});
load().catch(() => login());
