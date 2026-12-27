"use strict";
// Keep the current query attached only to the active dialog. Closing it invalidates pending responses.
function openAssistant() {
  dialog(
    "Mango AI",
    `<div class="ai-shell"><div class="ai-banner">
  <div class="ai-eyebrow">${icon("LockKeyhole", 15)} Локальный помощник</div>
  <h3>Что хотите узнать?</h3>
  <p>Считаю по личному журналу, ищу по справке. Вопросы остаются на вашем сервере.</p></div>
  <div class="ai-ask"><label for="ai-q">Вопрос</label><div>
  <input id="ai-q" name="question" required maxlength="240" autocomplete="off" spellcheck="false" placeholder="Расходы за неделю">
  <button type="submit" class="primary" aria-label="Спросить">${icon("Send")}</button></div></div>
  <div class="ai-options">${btn("aiForecast", "Прогноз", "TrendingUp")}${btn("aiChanges", "Сравнить", "ChartPie")}
  ${btn("aiReview", "Проверить расходы", "ShieldCheck")}${data.owner && data.rights.includes("check") ? btn("aiShop", "Сигналы магазина", "ReceiptText") : ""}</div>
  <div id="ai-out" aria-live="polite" tabindex="-1"></div>
  </div>`,
    "",
    (d) => askAssistant({ q: d.question }),
  );
  const area = $("#ai-out");
  area.innerHTML =
    "<h3>Попробуйте спросить</h3>" +
    [
      "Сколько я потратил на кафе?",
      "Мои доходы и расходы",
      "Как пригласить в семейный журнал?",
      "Как считается сумма после частичного возврата?",
    ]
      .map((q) => btn("aiExample", q, "ArrowUpRight", "ai-example", q))
      .join("") +
    "<small>По умолчанию беру текущий месяц до сегодняшнего дня по UTC. Не отправляйте пароли и реквизиты.</small>";
}
async function askAssistant(args) {
  const area = $("#ai-out");
  if (!area) return;
  const request = { ...args };
  area.request = request;
  $("#ai-q").value = request.q || "";
  $("#action [role=alert]").textContent = "";
  area.innerHTML = "<small>Проверяю данные…</small>";
  try {
    const answer = await api("assistant", request);
    if (!area.isConnected || !modal.open || area.request !== request) return;
    area.innerHTML =
      '<section data-kind="' +
      esc(answer.kind) +
      '">' +
      aiRender(answer) +
      "</section>" +
      '<div class="ai-pages">' +
      (request.page
        ? choose("aiPage", "Назад", String(request.page - 1))
        : "") +
      (answer.more
        ? choose("aiPage", "Далее", String((request.page || 0) + 1))
        : "") +
      "</div>" +
      choose("assistant", "Новый вопрос");
    area.focus({ preventScroll: true });
    modal.scrollTop = 0;
    if (
      area.getBoundingClientRect().top >
      modal.getBoundingClientRect().bottom - 120
    )
      area.scrollIntoView({ block: "start" });
  } catch (err) {
    if (!area.isConnected || area.request !== request) return;
    area.replaceChildren();
    throw err;
  }
}
function aiAction(a, id) {
  if (a === "assistant") return openAssistant();
  const args = $("#ai-out")?.request;
  switch (a) {
    case "aiPage":
      return askAssistant({ ...args, page: Number(id) });
    case "aiExample":
    case "aiEvidence":
      return askAssistant({ q: id });
    case "aiGroup":
      return askAssistant({ mode: "changes", category: id });
    case "aiAllGroups":
    case "aiChanges":
      return askAssistant({ mode: "changes" });
    case "aiForecast":
      return askAssistant({ mode: "forecast" });
    case "aiReview":
      return askAssistant({ mode: "review" });
    case "aiShop":
      return askAssistant({ mode: "shop" });
  }
}
function aiMoney(title, value, description) {
  return `<div class="ai-figure"><small>${esc(title)}</small><strong>${rub(value)}</strong><small>${esc(description)}</small></div>`;
}
const aiRange = (a, b) => a + " — " + b + " · UTC";
function aiEntries(list) {
  return list
    .map((x) =>
      item(
        x.title + " · " + rub(x.amount),
        x.day + " · " + x.category + " · № " + x.id,
      ),
    )
    .join("");
}
function aiForecast(x) {
  if (x.estimate === null)
    return empty(
      "Пока нет расходов за текущий месяц. Добавьте записи в личный журнал.",
    );
  const label = {
    history: "По истории расходов",
    pace: "По текущему темпу",
    closed: "Итог месяца",
  }[x.method];
  const previous = x.validation;
  const days = Number(x.end.slice(-2));
  return (
    aiMoney(
      "Ожидаемые расходы за месяц",
      x.estimate,
      label + " · " + x.start.slice(0, 7),
    ) +
    "<p>Уже учтено <b>" +
    rub(x.spent) +
    "</b> за " +
    days +
    " дн. До конца месяца ожидается ещё " +
    rub(x.estimate - x.spent) +
    ".</p>" +
    '<progress aria-label="Учтено от прогноза" max="' +
    (hidden ? 1 : x.estimate) +
    '" value="' +
    (hidden ? 0 : x.spent) +
    '"></progress>' +
    "<details><summary>Как рассчитан прогноз</summary>" +
    "<p>Темп за месяц · " +
    rub(x.spent) +
    " ÷ " +
    days +
    " × " +
    x.days +
    " = " +
    rub(x.pace) +
    ". Будущие записи и доходы исключены.</p>" +
    (x.samples.length
      ? "<p>Для второго способа прибавляем к расходам медиану трат после этого дня за три предыдущих месяца.</p>" +
        x.samples
          .map((t) =>
            item(
              t.month + " · остаток месяца",
              rub(t.remaining),
              choose("aiEvidence", "Расходы", "Расходы за " + t.month),
            ),
          )
          .join("")
      : "<p>Для сравнения нужны три предыдущих месяца с расходами.</p>") +
    (previous
      ? "<p>На прошлых месяцах с доступной историей сравнили суммы абсолютных ошибок. Темп · " +
        rub(previous.pace_error) +
        ", история · " +
        rub(previous.history_error) +
        ". При равенстве выбираем темп.</p>" +
        previous.checks
          .map((t) =>
            item(
              t.month + " · факт " + rub(t.actual),
              "Темп " + rub(t.pace) + " · история " + rub(t.history),
            ),
          )
          .join("")
      : "<p>Недостаточно прошлых данных для проверки двух способов.</p>") +
    "</details><small>Оценка зависит от полноты журнала. Она не гарантирует будущий результат.</small>" +
    choose(
      "aiEvidence",
      "Операции за месяц",
      "Расходы за " + x.start.slice(0, 7),
    )
  );
}
function aiChanges(x) {
  const period =
    "<small>Сравнение по одинаковому числу дней<br>" +
    aiRange(x.start, x.end) +
    "<br>" +
    aiRange(x.previous_start, x.previous_end) +
    "</small>";
  if (x.category)
    return (
      "<h3>" +
      esc(x.category) +
      "</h3>" +
      period +
      aiEntries(x.items) +
      choose("aiAllGroups", "Все категории")
    );
  if (x.delta === null)
    return (
      period +
      empty(
        "Не хватает расходов за один из периодов. Проверьте полноту журнала.",
      )
    );
  return (
    aiMoney(
      x.delta > 0
        ? "Рост расходов"
        : x.delta < 0
          ? "Снижение расходов"
          : "Без изменений",
      Math.abs(x.delta),
      rub(x.previous) + " → " + rub(x.current),
    ) +
    period +
    "<p>Категории по величине изменения. Отсутствующие записи в категории считаются нулём.</p>" +
    x.groups
      .map((g) =>
        item(
          g.category + " · " + (g.delta > 0 ? "+" : "") + rub(g.delta),
          rub(g.previous) + " → " + rub(g.current),
          choose("aiGroup", "Операции", g.category),
        ),
      )
      .join("")
  );
}
function aiRender(x) {
  switch (x.kind) {
    case "summary": {
      const label = {
        income: "Доходы",
        spent: "Расходы",
        net: "Доходы минус расходы",
      }[x.direction];
      const header = label + (x.term ? " · " + x.term : "");
      if (!x.count)
        return (
          "<h3>" +
          esc(header) +
          "</h3><small>" +
          aiRange(x.start, x.end) +
          "</small>" +
          empty(
            "Нет подходящих записей в личном журнале. Проверьте период и название.",
          )
        );
      return (
        aiMoney(header, x[x.direction], aiRange(x.start, x.end)) +
        (x.direction === "net"
          ? "<p>Доходы " + rub(x.income) + " · расходы " + rub(x.spent) + "</p>"
          : "") +
        "<small>Личный журнал · записей " +
        x.count +
        (x.term ? (x.category ? " · категория" : " · по названию") : "") +
        "</small>" +
        aiEntries(x.items)
      );
    }
    case "forecast":
      return aiForecast(x);
    case "changes":
      return aiChanges(x);
    case "review":
      return (
        "<h3>Проверить расходы · " +
        x.count +
        "</h3><small>" +
        aiRange(x.start, x.end) +
        "</small>" +
        "<p>Подсказки для ручной проверки. Записи и платежи не меняются.</p>" +
        group(
          x.items,
          (r) =>
            '<article class="ai-flag"><b>' +
            esc(r.title) +
            " · " +
            rub(-r.amount) +
            "</b><small>" +
            r.day +
            " · " +
            esc(r.category) +
            "</small>" +
            (r.duplicate_count > 1
              ? "<p>Возможный повтор · " +
                r.duplicate_count +
                " одинаковых расходов за день.</p>"
              : "") +
            (r.baseline !== null
              ? "<p>Необычная сумма. Медиана предыдущих расходов категории · " +
                rub(r.baseline) +
                " по " +
                r.history_count +
                " записям.</p>"
              : "") +
            "<details><summary>Основание</summary>" +
            r.examples
              .map(
                (v) => "<small>№ " + v.id + " · " + esc(v.title) + "</small>",
              )
              .join("") +
            (r.duplicate_count > 5
              ? "<small>Показаны первые пять записей.</small>"
              : "") +
            "</details></article>",
          "За последние 30 дней совпадений с правилами нет.",
        ) +
        "<details><summary>Какие правила действуют</summary><p>Ищем повторы названия, категории и суммы в один день. Для скачка нужны от пяти прошлых трат категории за 90 дней. Сумма должна быть минимум втрое выше медианы и превышать её хотя бы на 100 ₽ и шесть медианных абсолютных отклонений. Берём до 50 прошлых расходов.</p></details>"
      );
    case "shop":
      return (
        "<h3>Сигналы · @" +
        esc(x.owner) +
        "</h3><p>Открытых сигналов · " +
        x.count +
        ". Сверьте данные до решения.</p>" +
        group(
          x.items,
          (z) =>
            item(
              z.title + " · " + rub(z.amount),
              modes[z.mode] + " · " + z.evidence + " · " + stamp(z.opened),
              choose("inspect", "Счёт", z.bill),
            ),
          "Нет открытых сигналов.",
        )
      );
    case "help":
      return (
        "<h3>Из справки Mango Bank</h3>" +
        x.items
          .map(
            (hit, i) =>
              (i ? "<details><summary>Ещё по теме</summary>" : "") +
              '<article class="ai-source"><b>' +
              esc(hit.section) +
              "</b><p>" +
              esc(hit.text) +
              "</p><small>" +
              esc(hit.source) +
              " · строка " +
              hit.line +
              " · " +
              esc(hit.version) +
              "</small></article>" +
              (i ? "</details>" : ""),
          )
          .join("")
      );
    default:
      return empty(
        "Не нашёл надёжного ответа. Уточните тему или период, например «Расходы за прошлую неделю». Помощник не выполняет платежи.",
      );
  }
}
