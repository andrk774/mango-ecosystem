"use strict";

// Fictional providers. The service flow only records a personal journal entry.
const payCategories = [
  ["Мобильная связь", "Smartphone", "телефон сотовая", [
    ["mango-mobile", "Манго Мобайл"], ["orbit", "Орбита Мобайл"]]],
  ["Интернет, телефон и ТВ", "Wifi", "телевидение сеть", [
    ["line", "Домашняя линия"], ["tv", "Манго ТВ"]]],
  ["Игры и сервисы", "Ticket", "подписки", [
    ["city", "Mango City"], ["cloud", "CloudBox"]]],
  ["Коммунальные услуги", "House", "жкх квартплата свет вода", [
    ["water", "Городская вода"], ["energy", "Город Энерго"]]],
  ["Транспорт", "TrainFront", "проезд метро", [
    ["metro", "Метро Сити"], ["bus", "Городской автобус"]]],
  ["Госуслуги", "Landmark", "налоги пошлины штрафы", [
    ["fees", "Городские пошлины"], ["parking", "Штрафы за парковку"]]],
  ["Школы, вузы и детсады", "FileText", "образование детские сады", [
    ["school", "Школьное питание"], ["academy", "Манго Академия"]]],
  ["Финансы и страхование", "ShieldCheck", "полис", [
    ["travel", "Страхование поездок"], ["home", "Защита дома"]]],
  ["Благотворительность", "HandCoins", "помощь", [
    ["garden", "Сады города"], ["paw", "Добрые лапы"]]],
  ["Покупки и досуг", "ShoppingCart", "кино магазин", [
    ["market", "Манго Маркет"], ["cinema", "Кино на крыше"]]],
];
const payProviders = new Map();
payCategories.forEach(([category, symbol, tags, list], i) => {
  for (const [id, name] of list) {
    payProviders.set(id, { id, name, category, symbol, tags, index: i });
  }
});
const payMethods = [
  ["send", "По логину", "Send"],
  ["v4wallets", "Между своими", "ArrowRightLeft"],
  ["payContacts", "Контакты", "Users"],
  ["payRequest", "Запросить деньги", "HandCoins"],
  ["payRepeat", "Повторить перевод", "History"],
  ["v4holds", "На паузе", "CalendarDays"],
  ["approvals", "С помощником", "ShieldCheck"],
  ["payTemplates", "По шаблону", "Copy"],
];
const payArt = {
  star: '<path d="M12 3 15 9l6.5 1-4.7 4.6 1.1 6.4L12 18l-5.9 3 1.1-6.4L2.5 10 9 9Z"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><path d="M14 14h3v3h4v4m-7-1v1m7-7v.3"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
};
const payIcon = (name) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${payArt[name]}</svg>`;
const payScanButton = () =>
  `<div class="pay-shortcuts">${mini("payFind", "Найти услугу", "Search")}<button class="primary pay-scan" data-act="payScan" aria-label="Сканировать QR-код">${payIcon("qr")}<span>Сканировать </span>QR</button></div>`;
const paySymbol = (symbol, i) =>
  `<span class="pay-symbol c${i % 6}">${icon(symbol)}</span>`;
const paySum = (cents) => (cents / 100).toFixed(2).replace(".", ",");

function payRail() {
  return `<section class="panel pay-methods">
    <div class="line"><h2>Переводы</h2>
      <div class="pay-arrows"><button type="button" data-act="payPrev" aria-label="Предыдущие способы перевода">${payIcon("back")}</button>
      <button type="button" data-act="payNext" aria-label="Следующие способы перевода">${icon("ChevronRight")}</button></div>
    </div>
    <div class="pay-rail" role="group" aria-label="Способы перевода">
      ${payMethods.map(([action,label,symbol], i) =>
        `<button type="button" data-act="${action}">${paySymbol(symbol, i)}<span>${label}</span></button>`).join("")}
    </div>
  </section>`;
}

function payUpcoming() {
  const plans = data.calendar.filter(p => p.day >= data.today);
  const next = plans[0];
  return `<section class="panel pay-upcoming">
    <div class="line"><h2>Предстоящие платежи</h2>${mini("payCalendar", "Календарь платежей", "CalendarDays")}</div>
    ${next ? `<div class="pay-due"><span>${next.day === data.today ? "Сегодня" : date(next.day, {day:"numeric", month:"long", year:"numeric"})} · ${next.kind === "subscription" ? "Подписка" : "Разовый платёж"}</span>
        <strong>${rub(next.amount)}</strong><b>${esc(next.title)}</b></div>`
      : `<p>Добавьте дату и сумму. В календаре появится напоминание без автосписания.</p>`}
    ${plans.slice(1, 3).map(p => `<div class="pay-later"><span>${date(p.day)} · ${esc(p.title)}</span><b>${rub(p.amount)}</b></div>`).join("")}
    <div class="actions">${btn("plan", "Напомнить", "Plus", "white")}${next ? btn("calendar", "Все даты", "ChevronRight", "glass") : ""}</div>
  </section>`;
}

function payFavorite(p) {
  const saved = data.payPrefs.favorites.includes(p.id);
  const label = (saved ? "Убрать из избранного" : "В избранное") + " · " + p.name;
  return `<button type="button" data-act="payFavorite" data-id="${p.id}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${saved}">${payIcon("star")}</button>`;
}

function payProviderRow(p) {
  return `<div class="pay-row"><button type="button" class="pay-item" data-act="payService" data-id="${p.id}">
    ${paySymbol(p.symbol, p.index)}<span><b>${esc(p.name)}</b><small>${esc(p.category)}</small></span>
    </button>${payFavorite(p)}</div>`;
}

function payTemplateRow(t) {
  const recipient = t.kind === "service" ? payProviders.get(t.target)?.name || "Услуга недоступна" : "@" + t.target;
  return `<div class="pay-row">
    <button type="button" class="pay-item" data-act="payTemplate" data-id="${t.id}">
      ${paySymbol(t.kind === "service" ? "Receipt" : "Send", 0)}
      <span><b>${esc(t.label)}</b><small>${esc(recipient)} · ${rub(t.amount)}</small></span>
    </button>${mini("payDelete", "Удалить шаблон «" + esc(t.label) + "»", "Trash2", t.id)}
  </div>`;
}

function paySaved() {
  const { favorites, templates } = data.payPrefs;
  const known = favorites.map(id => payProviders.get(id)).filter(Boolean);
  const section = (label, list, row, action) => list.length ?
    `<div class="pay-group"><div class="line"><small>${label}</small>${list.length > 3 ? btn(action, "Все · " + list.length, "ChevronRight", "link") : ""}</div>${list.slice(0,3).map(row).join("")}</div>` : "";
  return `<h2>Избранное и шаблоны</h2>` +
    (section("Избранные услуги", known, payProviderRow, "payFavorites") +
      section("Шаблоны", templates, payTemplateRow, "payTemplates") ||
     `<p>Нажмите звезду рядом с поставщиком или сохраните заполненный перевод.</p>`);
}

function paymentsPage() {
  return `<div class="pay-layout">
    ${payRail()}
    <div class="pay-column">
    <section class="panel pay-catalog">
      <h2>Оплата услуг</h2>
      <label class="pay-find">${icon("Search")}<input type="search" id="pay-search" aria-label="Найти поставщика или услугу" placeholder="Найти поставщика или услугу" autocomplete="off" maxlength="70"></label>
      <div id="pay-results"></div>
    </section>
    <section class="panel pay-terms"><h2>Условия</h2><div>${btn("payTariffs", "Тарифы", "ReceiptText", "secondary")}${btn("payLimits", "Лимиты", "ShieldCheck", "secondary")}</div></section>
    </div>
    <div class="pay-column">
      ${payUpcoming()}
      <section class="panel" id="pay-saved">${paySaved()}</section>
    </div>
  </div>`;
}

function payResults(category = null) {
  const normalize = text => text.toLowerCase().replaceAll("ё", "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
  const q = normalize($("#pay-search").value);
  const box = $("#pay-results");
  if (!q && category === null) {
    box.innerHTML = `<div class="pay-cats">${payCategories.map(([name,symbol],i) =>
      `<button type="button" data-act="payCategory" data-id="${i}" class="pay-item">${paySymbol(symbol,i)}<span>${name}</span>${icon("ChevronRight",16)}</button>`).join("")}</div>`;
    return;
  }
  const matches = [...payProviders.values()].filter(p => {
    if (category !== null) return category === p.index;
    const s = normalize([p.name, p.id, p.category, p.tags].join(" "));
    return q.split(" ").every(part => s.includes(part));
  });
  box.innerHTML = `<div class="line">${btn("payClear", "Все услуги", "LayoutDashboard", "link")}
      <small role="status">${category === null ? "Найдено · " + matches.length : payCategories[category][0]}</small></div>` +
    (matches.map(payProviderRow).join("") || empty("Совпадений нет. Проверьте название или откройте все услуги."));
}

function setupPayments() {
  $("#pay-search").addEventListener("input", () => payResults());
  payResults();
  const rail = $(".pay-rail");
  function updateArrows() {
    if (!rail.isConnected) return;
    const end = rail.scrollWidth - rail.clientWidth;
    $(".pay-arrows").hidden = end < 2;
    $('[data-act="payPrev"]').disabled = rail.scrollLeft < 2;
    $('[data-act="payNext"]').disabled = rail.scrollLeft >= end - 2;
  }
  rail.addEventListener("scroll", updateArrows);
  const observer = new ResizeObserver(() => {
    if (rail.isConnected) updateArrows();
    else observer.disconnect();
  });
  observer.observe(rail);
  updateArrows();
}

function payRefresh(prefs) {
  data.payPrefs = prefs;
  if (!$("#pay-saved")) return;
  $("#pay-saved").innerHTML = paySaved();
  document.querySelectorAll('[data-act="payFavorite"]').forEach(button => {
    const p = payProviders.get(button.dataset.id);
    const saved = prefs.favorites.includes(p.id);
    const text = (saved ? "Убрать из избранного" : "В избранное") + " · " + p.name;
    button.title = text;
    button.setAttribute("aria-label", text);
    button.setAttribute("aria-pressed", saved);
  });
}

function paySavedList(templates) {
  const prefs = data.payPrefs;
  const rows = templates ? prefs.templates.map(payTemplateRow) :
    prefs.favorites.map(id => payProviders.get(id)).filter(Boolean).map(payProviderRow);
  dialog(templates ? "Шаблоны" : "Избранные услуги",
    `<div class="pay-list" data-list="${templates ? "templates" : "favorites"}">` +
    (rows.join("") || (templates ?
      "<p>У заполненного перевода или услуги нажмите «Сохранить шаблон».</p>" +
      btn("send", "Новый перевод", "Send", "secondary") :
      "<p>Нажмите звезду рядом с поставщиком услуги.</p>")) + "</div>");
}

function paySaveTemplate(form, serviceId) {
  if (!form.reportValidity()) return;
  const d = Object.fromEntries(new FormData(form));
  const draft = {
    kind: serviceId ? "service" : "transfer",
    target: serviceId || d.recipient,
    amount: money(d.amount),
    note: d.note.trim(),
  };
  const name = serviceId ? payProviders.get(serviceId).name : "@" + d.recipient;
  dialog("Сохранить шаблон",
    `<p>${esc(name)} · ${rub(draft.amount, true)}</p>` +
      field("Название шаблона", "label", 'maxlength="48" required', name) +
      "<small>Шаблон заполняет форму. Автосписаний нет.</small>",
    "Сохранить", async ({ label }) => {
      const prefs = await api("payment-prefs/templates", { ...draft, label: label.trim() });
      payRefresh(prefs);
      close();
      message("Шаблон сохранён в разделе «Платежи»");
    });
}

// Never submit on behalf of the user. The existing preview/hold/approval flow
// stays the only way to complete a transfer.
function payDraft({ to, amount = "", note = "" }) {
  if (to === data.user.name) return fail(Error("Выберите другого получателя"));
  close();
  view = "send";
  render(to);
  $("#transfer [name=amount]").value = amount.replace(".", ",");
  $("#transfer [name=note]").value = note;
  window.scrollTo(0, 0);
  $("#transfer [name=recipient]").focus({preventScroll: true});
}

function payServiceForm(id, draft = {}) {
  const p = payProviders.get(id);
  if (!p) throw Error("Поставщик больше недоступен");
  dialog(p.name,
    `<div class="line"><span class="pill demo">Учебная услуга</span>${payFavorite(p)}</div>` +
    "<p>Для личного учёта. Поставщик вымышленный, деньги никуда не отправляются.</p>" +
    field("Сумма, ₽", "amount", 'required inputmode="decimal" maxlength="14" placeholder="0,00"', draft.amount ? paySum(draft.amount) : "") +
    field("Заметка", "note", 'maxlength="45" placeholder="Без номеров и реквизитов"', draft.note) +
    btn("paySave", "Сохранить шаблон", "Copy", "secondary", id),
    "Проверить", d => {
      const cents = money(d.amount);
      const note = d.note.trim();
      const bill = { amount: cents, note };
      dialog("Проверка платежа",
        `<h1>${rub(cents, true)}</h1><b>${esc(p.name)}</b><p>${esc(note)}</p>` +
        item("Комиссия", "0 ₽") + item("Итого", rub(cents, true)) +
        "<p>В личном журнале появится расход за сегодня. Баланс демо-счёта не изменится.</p>" +
        btn("payEdit", "Изменить", "Pencil", "secondary"),
        "Записать расход", async () => {
          await api("entries", { day: data.today, title: p.name + (note ? " · " + note : ""), category: p.category, amount: -cents });
          month = data.today.slice(0, 7);
          dialog("Расход записан", `<b>${esc(p.name)} · ${rub(cents, true)}</b><p>${date(data.today)} · Личный журнал</p>` +
            btn("budget", "Открыть финансы", "ChartPie", "primary"));
        });
      $("dialog [data-act=payEdit]").addEventListener("click", e => {
        e.stopPropagation();
        payServiceForm(id, bill);
      });
    });
}

function payRequest() {
  const to = data.user.name;
  dialog("Запросить деньги",
    `<p>Покажите QR-код другому пользователю Mango Bank. Он увидит ваш логин @${esc(to)} и сам подтвердит перевод.</p>` +
    field("Сумма по желанию, ₽", "amount", 'inputmode="decimal" maxlength="14" placeholder="Укажет отправитель"'),
    "Создать QR-код", async d => {
      const amount = d.amount.trim() ? (money(d.amount) / 100).toFixed(2) : "";
      const form = $("#action");
      const canvas = document.createElement("canvas");
      try {
        await renderPaymentQr(canvas, {to, amount});
      } catch {
        if (!form.isConnected || !modal.open) return;
        throw Error("Не удалось создать код. Проверьте подключение к Mango Bank.");
      }
      if (!modal.open || !form.isConnected || data?.user.name !== to) return;
      dialog("Мой QR-код",
        `<div class="pay-code"></div><b>@${esc(to)} · ${amount ? rub(money(amount), true) : "Сумму выберет отправитель"}</b>` +
        "<p>Только для учебных переводов Mango Bank.</p>" +
        btn("payRequest", "Изменить сумму", "Pencil", "secondary"));
      $(".pay-code").append(canvas);
    });
}

async function paymentAction(action, id, button) {
  const prefs = data.payPrefs;
  switch (action) {
    case "payPrev":
    case "payNext": {
      const rail = $(".pay-rail");
      rail.scrollBy({left: (action === "payNext" ? 1 : -1) * (rail.clientWidth - 7),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
      return;
    }
    case "payContacts":
      return dialog("Кому перевести", contacts());
    case "payRequest":
      return payRequest();
    case "payScan":
      return openPaymentQr(payDraft);
    case "payRepeat": {
      const rows = data.history.filter(e => e.category === "Переводы" && e.amount < 0 && e.counterparty);
      return dialog("Повторить перевод",
        `<p>Исходящие за ${date(data.month + "-01", {month:"long", year:"numeric"})}. Откроется черновик.</p>` +
        group(rows, e => item("@" + e.counterparty, date(e.day) + " · " + rub(-e.amount),
          choose("payRepeatDraft", "Выбрать", e.id)), "В выбранном месяце ещё нет исходящих переводов."));
    }
    case "payRepeatDraft": {
      const e = data.history.find(r => r.id === Number(id));
      return payDraft({ to: e.counterparty, amount: paySum(-e.amount) });
    }
    case "payCalendar":
      return planList();
    case "payCategory":
      payResults(Number(id));
      $("#pay-results button").focus();
      return;
    case "payFind":
      $("#pay-search").focus({preventScroll: true});
      $(".pay-catalog").scrollIntoView({block: "start"});
      return;
    case "payClear":
      $("#pay-search").value = "";
      payResults();
      $("#pay-search").focus();
      return;
    case "payFavorites":
    case "payTemplates":
      return paySavedList(action === "payTemplates");
    case "payFavorite": {
      const saved = !prefs.favorites.includes(id);
      const latest = await api("payment-prefs/favorite", { target: id, saved });
      payRefresh(latest);
      if ($('dialog[open] [data-list="favorites"]')) paySavedList(false);
      if (!modal.open) message(saved ? "Добавлено в избранное" : "Удалено из избранного");
      return;
    }
    case "payService":
      return payServiceForm(id);
    case "paySave":
      return paySaveTemplate(button.form, id);
    case "payTemplate": {
      const t = prefs.templates.find(row => row.id === Number(id));
      if (t.kind === "service") return payServiceForm(t.target, t);
      return payDraft({ to: t.target, amount: paySum(t.amount), note: t.note });
    }
    case "payDelete": {
      const t = prefs.templates.find(row => row.id === Number(id));
      return dialog("Удалить шаблон?", `<b>${esc(t.label)}</b><p>История операций сохранится.</p>`,
        "Удалить", async () => {
          payRefresh(await api("payment-prefs/templates/" + t.id + "/delete", {}));
          close();
          message("Шаблон удалён");
        });
    }
    case "payTariffs":
      return dialog("Тарифы",
        item("Переводы по логину и QR", "0 ₽ комиссии") +
        item("Перенос между своими кошельками", "0 ₽ комиссии") +
        item("Услуги", "Запись в личный журнал без списания") +
        "<p>Условия учебного раздела. Приём оплат продавцом настраивается отдельно.</p>");
    case "payLimits":
      return dialog("Лимиты",
        item("Доступно для демо-перевода", data.user.frozen ? "Карта заморожена" : rub(Math.min(100000000, data.balance))) +
        item("Один перевод", "От 0,01 до 1 000 000 ₽ в пределах баланса") +
        item("Первый перевод от 80 000 ₽ этому получателю", "Подтвердите ещё раз через минуту. Через 15 минут заявка закроется.") +
        item("Запись услуги", "От 0,01 до 1 000 000 ₽") +
        item("Сохранённое", "До 100 шаблонов и 100 избранных поставщиков") +
        btn("v4holds", "Переводы на паузе", "CalendarDays", "secondary"));
  }
}
