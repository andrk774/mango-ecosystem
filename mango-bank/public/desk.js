"use strict";
let deskData,
  deskDay = "",
  deskTab = "help",
  jobFilter = {};
function clearDesk() {
  deskData = null;
  deskDay = "";
  deskTab = "help";
  jobFilter = {};
}
const stamp = (t) =>
  t
    ? new Date(t * 1000).toLocaleString("ru-RU", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
const selectBox = (label, name, choices, initial = "") =>
  `<label>${label}<select name="${name}">${Object.entries(choices)
    .map(
      ([v, s]) =>
        `<option value="${esc(v)}" ${v === initial ? "selected" : ""}>${esc(s)}</option>`,
    )
    .join("")}</select></label>`;
const listBox = (label, name, values) =>
  selectBox(label, name, Object.fromEntries(values.map((x) => [x, x])));
const textarea = (name, label, max = 1200) =>
  `<label>${label}<textarea name="${name}" rows="4" required maxlength="${max}"></textarea></label>`;
const choose = (a, t, id = "") => btn(a, t, null, "secondary", id);
const section = (t, body, action = "") =>
  `<section class="panel service">${title(t, action)}${body}</section>`;
const item = (t, info = "", actions = "") =>
  `<div class="deskitem"><div><b>${esc(t)}</b><small>${esc(info)}</small></div><div class="actions">${actions}</div></div>`;
const group = (arr, fn, msg = "Пока нет записей") =>
  arr.length ? arr.map(fn).join("") : empty(msg);
const topics = {
  general: "Общий вопрос",
  payment: "Оплата",
  identity: "Mango ID",
  import: "Выписка",
};
const verdicts = {
  review: "На проверке",
  dismiss: "Ложный сигнал",
  escalate: "Передать на разбор",
  resolved: "Проверено",
};
const contactModes = { chat: "Чат", phone: "Телефон", email: "Почта" };
const leadStages = {
  new: "Заявка получена",
  contact: "Контакт",
  test: "Тестирование",
  done: "Завершено",
  withdraw: "Согласие отозвано",
};
const jobStatuses = {
  sent: "Отклик отправлен",
  invite: "Приглашение",
  reject: "Отказ",
  withdrawn: "Отклик отозван",
};
const docNames = { request: "Заявление", receipt: "Сведения об оплате" };
function overlapPrompt(a) {
  if (!a.length) return "";
  return (
    `<details><summary>Совпадает с журналом · ${a.length}</summary>${a.map((x) => item("Строка " + x.line + " · " + x.title, x.day + " · " + rub(x.amount))).join("")}</details>` +
    selectBox("Что делать с совпадениями", "overlap", {
      skip: "Пропустить совпадения",
      keep: "Оставить как отдельные покупки",
    })
  );
}
function notices() {
  return data.notices
    .map((x) =>
      item(
        x.kind === "bill"
          ? "Проверьте счёт · " + x.ref
          : x.kind === "plan"
            ? "Скоро платёж · проверьте календарь"
            : "Консультация · " + stamp(+x.ref),
        "Напоминание в кабинете",
        x.kind === "plan" ? choose("calendar", "Открыть календарь") : "",
      ),
    )
    .join("");
}
function statusHelp(b) {
  const alternate = data.preferences.variant === "B";
  const text = {
    paid: "Оплата подтверждена. Перед выдачей проверьте актуальный статус.",
    cancelled: "Этот счёт отменён. Оплата не требуется.",
    refunded: "Провайдер подтвердил возврат.",
    partial_refund:
      "Подтверждён частичный возврат. Сверьте сумму у провайдера.",
    pending:
      "Продавец ожидает подтверждение. Если вы уже оплатили, не платите повторно.",
    unknown: alternate
      ? "Не платите повторно. Продавцу нужно сверить заказ у провайдера."
      : "Нет подтверждения провайдера. Запросите сверку у продавца и не повторяйте оплату.",
  };
  return (
    "<p>" +
    (b.mode === "demo"
      ? "Учебный сценарий. "
      : b.mode === "test"
        ? "Тестовый режим. "
        : "") +
    text[b.status] +
    "</p>" +
    (b.status === "unknown" && data.preferences.optin
      ? "<small>Понятен следующий шаг?</small>" +
        choose("experiment", "Да, нужна сверка", "understood") +
        choose("experiment", "Нужно пояснение", "clarify")
      : "")
  );
}
function helpTab(x) {
  const help = section(
    "Мои обращения",
    group(x.mine, (t) =>
      item(
        "№ " + t.id + " · " + topics[t.topic],
        t.closed
          ? "Закрыто"
          : "До " + stamp(t.due) + " · " + (t.assignee || "Ищем специалиста"),
        choose("thread", "Открыть", t.id),
      ),
    ),
    btn("ticket", "Написать", "Plus", "primary"),
  );
  const work =
    x.teams.length || data.roles.includes("lead")
      ? section(
          "Очередь команды",
          `<p>Без исполнителя — ${x.queue.filter((t) => !t.assignee).length} · просрочено — ${x.queue.filter((t) => t.due * 1000 < Date.now()).length}</p>` +
            group(x.queue, (t) =>
              item(
                "№ " + t.id + " · " + topics[t.topic],
                (t.assignee || "Свободно") +
                  (t.standby ? " · резерв @" + t.standby : "") +
                  " · до " +
                  stamp(t.due),
                (t.assignee === data.user.name
                  ? choose("thread", "Ответить", t.id)
                  : "") +
                  (!t.assignee && x.teams.includes(t.topic)
                    ? choose("claim", "Взять", t.id)
                    : "") +
                  (t.assignee === data.user.name || data.roles.includes("lead")
                    ? choose("route", "Назначить", t.id)
                    : ""),
              ),
            ),
        )
      : "";
  return (
    help +
    work +
    section(
      "Как получить помощь",
      "<p>Для вопроса по оплате откройте нужный счёт и нажмите «Вопрос по счёту». Повторное сообщение попадёт в тот же открытый диалог.</p><p>Не отправляйте пароли, коды, номера карт и выписки. Вложения доступны только вам и назначенному оператору.</p>",
    )
  );
}
function shopTab(x) {
  const v = x.shop;
  const rights = data.rights;
  return (
    section(
      "Подключение магазина",
      item(
        "@" + v.owner,
        rights
          .map(
            (k) =>
              ({
                issue: "Выставление",
                check: "Сверка",
                export: "Экспорт",
                read: "Чтение",
              })[k],
          )
          .join(" · "),
      ) +
        ["yookassa", "tbank"]
          .map((k) =>
            item(
              names[k],
              (data.gateways[k]
                ? modes[data.gateways[k]]
                : "Ключи не подключены или нет допуска") +
                " · " +
                (v.tested.includes(k)
                  ? "Тест пройден"
                  : "Нужна тестовая оплата") +
                " · " +
                (v.approval.some((a) => a.gateway === k)
                  ? "Есть допуск"
                  : "Нет допуска"),
            ),
          )
          .join("") +
        "<p>Подтвердите договор и условия выдачи чека. Администратор выдаёт доступ к рабочему магазину после тестовой сверки.</p>" +
        btn("bills", "К счетам", "ReceiptText", "link"),
    ) +
    section(
      "Итоги дня",
      `<p>${x.day} · UTC. Оплаты за вычетом возвратов. Неизвестные суммы показаны отдельно.</p>` +
        group(v.summary, (r) =>
          item(
            names[r.gateway] +
              " · " +
              modes[r.mode] +
              (r.store ? " · " + r.store : ""),
            r.count +
              " шт. · " +
              (r.total === null ? "Итог неизвестен" : rub(r.total)) +
              v4bracket(r),
          ),
        ) +
        (rights.includes("export")
          ? `<a class="btn secondary" href="/api/shop.csv?day=${x.day}&amp;shop=${esc(data.owner)}">Выгрузить CSV</a>`
          : "") +
        (rights.includes("check") && v.gateways.length > 1
          ? choose("registry", "Сверить реестр")
          : ""),
      choose("day", "Дата"),
    ) +
    section(
      "Контроль оплат",
      group(
        v.alerts,
        (r) =>
          item(
            names[r.gateway] +
              " · " +
              modes[r.mode] +
              " · " +
              (r.kind === "api" ? "Ошибка API" : "Ожидание более 15 минут"),
            stamp(r.opened) +
              (r.closed ? " · восстановлено " + stamp(r.closed) : " · активно"),
          ),
        "Нет предупреждений",
      ) +
        group(v.queue, (r) =>
          item(
            r.id,
            "Попыток — " +
              r.tries +
              " · возраст " +
              Math.floor(r.age / 60) +
              " мин · " +
              (r.due ? "проверка " + stamp(r.due) : "нужна ручная проверка"),
            choose("inspect", "Счёт", r.id),
          ),
        ),
      choose("desk", "Обновить", "store"),
    ) +
    section(
      "Сигналы риска",
      group(v.signals, (f) =>
        item(
          f.evidence + " · v" + f.version,
          f.bill + " · " + (verdicts[f.decision] || "Новый"),
          rights.includes("check") ? choose("verdict", "Разобрать", f.id) : "",
        ),
      ),
    ) +
    section(
      "Путь оплаты",
      group(
        v.funnel,
        (f) =>
          item(
            names[f.gateway] + " · " + modes[f.mode] + " · " + f.store,
            {
              created: "Создано",
              opened: "Открыто из кабинета",
              paid: "Подтверждено",
            }[f.event] +
              " · " +
              f.count,
          ),
        "Учебные счета исключены",
      ),
    ) +
    section(
      "История событий",
      group(v.traces, (t) =>
        item(t.event + " · " + stamp(t.at), t.ref + " · " + t.environment),
      ),
    )
  );
}
function scheduleTab(x) {
  const m = x.meetings[0];
  return (
    section(
      "Консультации",
      `<p>Местное время. Слот 30 минут. Напоминание в кабинете за час до встречи.</p>` +
        (m
          ? item(
              stamp(m.slot),
              channels[m.channel || ""],
              choose("channel", "Способ ответа", m.channel || "") +
                choose("cancelSlot", "Отменить"),
            )
          : "") +
        choose("meet", m ? "Перенести" : "Выбрать время"),
    ) +
    (x.consultation.length
      ? section(
          "Предпочтения по встречам",
          group(x.consultation, (m) =>
            item("@" + m.owner + " · " + stamp(m.slot), channels[m.channel]),
          ),
        )
      : "") +
    section(
      "Напоминания",
      notices() +
        group(
          x.reminders,
          (r) =>
            item(
              r.bill,
              stamp(r.at),
              choose("cancelReminder", "Отключить", r.bill),
            ),
          "Добавьте напоминание в карточке ожидающего счёта.",
        ),
    ) +
    section(
      "Стать партнёром",
      group(x.leads, (r) =>
        item(
          r.source,
          leadStages[r.stage] + " · " + stamp(r.contact_at),
          r.consent ? choose("withdrawLead", "Отозвать согласие", r.id) : "",
        ),
      ),
      choose("lead", "Новая заявка"),
    ) +
    (data.roles.includes("manager")
      ? section(
          "Контакты по согласию",
          group(x.prospects, (r) =>
            item(
              "@" + r.owner + " · " + r.source,
              contactModes[r.channel] +
                " · " +
                stamp(r.contact_at) +
                " · " +
                leadStages[r.stage],
              choose("advance", "Следующий этап", r.id),
            ),
          ),
        )
      : "")
  );
}
function jobTab(x) {
  const matches = x.jobs.filter((j) =>
    Object.entries(jobFilter).every(([k, v]) => !v || String(j[k]) === v),
  );
  const by = new Map();
  for (const j of matches) {
    const key = JSON.stringify([j.role, j.team]);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(j);
  }
  return (
    section(
      "Вакансии Mango",
      '<div class="actions">' +
        choose("filterJobs", "Фильтры") +
        choose("allJobs", "Сбросить") +
        "</div>" +
        group(
          [...by.values()],
          (jobs) =>
            `<h3>${esc(jobs[0].role)} · ${esc(jobs[0].team)}</h3>` +
            jobs
              .map((j) =>
                item(
                  j.city + " · " + j.format + (j.intern ? " · стажировка" : ""),
                  j.experience +
                    " · " +
                    (jobStatuses[j.status] ||
                      (j.active ? "Приём открыт" : "Архив")),
                  (j.status
                    ? j.status === "withdrawn"
                      ? ""
                      : choose("withdraw", "Отозвать", j.id)
                    : j.active
                      ? choose("apply", "Откликнуться", j.id)
                      : "") +
                    (data.roles.includes("hr") &&
                    j.hr === data.user.name &&
                    j.active
                      ? choose("archive", "В архив", j.id)
                      : ""),
                ),
              )
              .join(""),
          "Подходящих вакансий нет",
        ),
      data.roles.includes("hr") ? choose("postJob", "Создать") : "",
    ) +
    (data.roles.includes("hr")
      ? section(
          "Назначенные отклики",
          group(x.applications, (r) =>
            item(
              "@" + r.applicant + " · " + r.role,
              r.city + " · " + jobStatuses[r.status],
              r.status === "sent"
                ? choose("invite", "Пригласить", r.job + "/" + r.applicant) +
                    choose("reject", "Отказать", r.job + "/" + r.applicant)
                : "",
            ),
          ),
        )
      : "")
  );
}
function adminTab(a) {
  return (
    section(
      "Операционные риски",
      group(a.incidents, (i) =>
        item(
          "#" + i.id + " · " + i.area + " · " + i.scenario,
          i.owner +
            " / " +
            i.backup +
            " · " +
            (i.closed ? "Проверено " + stamp(i.closed) : "до " + stamp(i.due)),
          !i.closed && i.owner === data.user.name
            ? choose("handover", "Заместителю", i.id) +
                choose("retested", "Проверка пройдена", i.id)
            : "",
        ),
      ),
      choose("incident", "Назначить"),
    ) +
    section(
      "Провайдеры",
      ["tbank", "yookassa"]
        .map((g) => {
          const v = a.vendors.find((x) => x.gateway === g);
          return item(
            names[g],
            (v?.owner || "Назначьте ответственного") +
              " · тест " +
              stamp(v?.review),
          );
        })
        .join("") +
        "<p>Для остановки новых оплат отключите профиль адаптера и перезапустите сервис. Сверьте незакрытые счета в кабинете партнёра.</p>",
    ) +
    section(
      "Проверки платежей · 24 часа",
      group(a.metrics, (m) =>
        item(
          names[m.gateway] + " · " + m.mode,
          "Проверок " +
            m.calls +
            " · ошибок " +
            m.errors +
            " · в среднем " +
            m.average_ms +
            " мс · максимум " +
            m.peak_ms +
            " мс",
        ),
      ),
    ) +
    section(
      "Аналитика по согласию",
      group(a.stats, (v) => item(v.variant + " · " + v.event, String(v.count))),
    ) +
    section(
      "Журнал действий",
      group(a.logs, (r) =>
        item(
          stamp(r.at) + " · " + r.actor + " · " + r.event,
          r.ref + " · " + r.environment,
        ),
      ),
      choose("trace", "По коду"),
    )
  );
}
function deskView() {
  const x = deskData;
  if (!x) return "";
  const tabs = {
    help: ["Поддержка", helpTab],
    agenda: ["Встречи и заявки", scheduleTab],
    career: ["Mango Career", jobTab],
    school: [
      "Обучение",
      (x) =>
        section(
          "Практика без списаний",
          "<p>Задания используют вымышленные данные. В журнал записывается только прохождение урока.</p>" +
            x.lessons
              .map((l) =>
                item(
                  l.title,
                  x.done.includes(l.id) ? "Пройдено" : "Учебный пример",
                  choose("lesson", "Начать", l.id),
                ),
              )
              .join(""),
        ),
    ],
    security: [
      "Безопасность",
      (x) =>
        section(
          "Активные сеансы",
          group(x.sessions, (r) =>
            item(
              r.current ? "Это устройство" : "Другой сеанс",
              "До " + stamp(r.expires),
              !r.current ? choose("revoke", "Завершить", r.id) : "",
            ),
          ),
          choose("approvals", "Второе подтверждение") +
            choose("panic", "Срочная помощь") +
            choose("revoke", "Выйти везде в Mango Bank", "all") +
            (x.identity_sessions
              ? `<a class="btn secondary" href="${esc(x.identity_sessions)}" target="_blank" rel="noopener noreferrer">Управлять устройствами Mango ID</a>`
              : ""),
        ) +
        section(
          "Приватность",
          "<p>По желанию сохраняем факт открытия обучения, подсказок и первого импорта. Логин используется для удаления отметок. Суммы, описания и реквизиты в статистику не попадают.</p>" +
            choose(
              "consent",
              data.preferences.optin
                ? "Отключить и удалить отметки"
                : "Разрешить статистику",
            ),
        ),
    ],
  };
  if (x.shop) tabs.store = ["Магазин", shopTab];
  if (x.admin) tabs.ops = ["Контроль", (x) => adminTab(x.admin)];
  if (!Object.hasOwn(tabs, deskTab)) deskTab = "help";
  return (
    '<div class="actions subtabs">' +
    Object.entries(tabs)
      .map(([k, [label]]) =>
        btn("desk", label, null, k === deskTab ? "primary" : "secondary", k),
      )
      .join("") +
    '</div><div class="services">' +
    tabs[deskTab][1](x) +
    "</div>"
  );
}
async function showThread(id) {
  const t = await api("support/" + id),
    mine = t.client === data.user.name;
  const timeline = t.messages
    .map((m) =>
      item(
        "№ " +
          m.ticket +
          " · " +
          m.actor +
          " · " +
          stamp(m.at) +
          " · " +
          m.channel,
        m.body,
      ),
    )
    .join("");
  const docs =
    t.required
      .map((k) =>
        item(
          docNames[k],
          t.docs.some((d) => d.kind === k) ? "Есть" : "Нет документа",
          !t.closed && mine ? choose("document", "Добавить", id + "/" + k) : "",
        ),
      )
      .join("") +
    t.docs
      .map(
        (d) =>
          `<a class="btn secondary" href="/api/support/${id}/documents/${d.kind}/${d.revision}">${docNames[d.kind]} · v${d.revision}</a>`,
      )
      .join("");
  dialog(
    "Обращение № " + id,
    t.linked
      .map((x) => {
        const other = x.source == id ? x.target : x.source;
        return mine
          ? choose("thread", "Связанное обращение № " + other, other)
          : item("Связано с № " + other);
      })
      .join("") +
      t.candidates
        .map((x) =>
          choose("v4merge", "Присоединить № " + x.id, id + "/" + x.id),
        )
        .join("") +
      `<p>${topics[t.topic]} · ${t.closed ? "Закрыто" : "Ответ до " + stamp(t.due)}</p>` +
      (t.payment
        ? item(
            names[t.payment.gateway] + " · " + rub(t.payment.amount),
            states[t.payment.status] + " · " + modes[t.payment.mode],
          )
        : "") +
      dispute(t) +
      timeline +
      "<details><summary>Документы</summary>" +
      docs +
      "</details>" +
      (t.closed
        ? ""
        : (t.draft
            ? "<p>Локальная подсказка — " +
              esc(t.draft) +
              "</p>" +
              choose("draft", "Вставить черновик", id)
            : "") +
          textarea("body", "Сообщение без секретов") +
          selectBox(
            "Канал",
            "channel",
            mine
              ? { chat: "Чат", web: "Форма" }
              : { chat: "Чат", phone: "Итог звонка" },
          ) +
          choose("end", "Закрыть вопрос", id)),
    t.closed ? "" : "Отправить",
    async (d) => {
      await api("support/" + id + "/reply", d);
      await showThread(id);
    },
  );
}
function confirmTime(titleText, path, body) {
  dialog(
    titleText,
    field("Местное время", "time", 'type="datetime-local" required step="60"') +
      "<small>Напоминание появится в кабинете.</small>",
    "Сохранить",
    async (d) => {
      await api(path, { ...body, at: Date.parse(d.time) / 1000 });
      await changed("Сохранено");
    },
  );
}
async function monthly(category = "", page = 0) {
  const query = "month=" + month + "&category=" + encodeURIComponent(category);
  const r = await api("report?" + query + "&page=" + page);
  const sum = r.groups
    .filter((g) => !category || g.category === category)
    .reduce((n, e) => n + e.count, 0);
  dialog(
    "Отчёт за " + month,
    "<p>Прогноз расходов на конец текущего месяца рассчитан по среднему расходу за день.</p>" +
      r.groups
        .map((g) =>
          item(
            g.category,
            "Доход " +
              rub(g.income) +
              " · расход " +
              rub(g.spent) +
              (g.budget ? " · план " + rub(g.budget) : "") +
              (g.estimate !== null ? " · прогноз " + rub(g.estimate) : ""),
            choose("category", "Строки", g.category),
          ),
        )
        .join("") +
      (category ? choose("report", "Все категории") : "") +
      `<a class="btn secondary" href="/api/export?${esc(query)}">CSV · ${esc(category || "весь месяц")}</a>` +
      transactions(r.items) +
      (page
        ? choose("pg", "Назад", JSON.stringify([category, page - 1]))
        : "") +
      ((page + 1) * 50 < sum
        ? choose("pg", "Далее", JSON.stringify([category, page + 1]))
        : ""),
  );
}
async function deskAction(a, id) {
  const x = deskData,
    post = async (path, d, msg = "Сохранено") => {
      await api(path, d);
      await changed(msg);
    };
  if (a === "desk") {
    close();
    view = "desk";
    deskTab = id || "help";
    await load();
    window.scrollTo(0, 0);
    if (deskTab === "school" && data.preferences.optin)
      await api("experiment/guide", {});
    return;
  }
  if (a === "suggest") {
    const f = modal.querySelector("form");
    if (!f.elements.title.value.trim()) throw Error("Введите описание");
    const r = await api("hint", { title: f.elements.title.value });
    if (r.category) f.elements.category.value = r.category;
    $("#suggestion").textContent =
      r.basis + " · проверьте категорию перед сохранением";
    return;
  }
  if (a === "checkout") {
    const r = await api("bills/" + id + "/open", {});
    sessionStorage.setItem("mango.return", id);
    location.assign(r.url);
    return;
  }
  if (a === "report" || a === "category") return monthly(id);
  if (a === "pg") return monthly(...JSON.parse(id));
  if (a === "day")
    return dialog(
      "День сверки",
      field("Дата UTC", "day", 'required type="date"', x.day),
      "Показать",
      async (d) => {
        deskDay = d.day;
        await changed("День выбран");
      },
    );
  if (a === "inspect") return detail(await api("bills/" + id));
  if (a === "experiment") {
    await api("experiment/" + id, {});
    modal.querySelector("[role=alert]").textContent =
      "Не оплачивайте повторно. Дождитесь сверки у продавца.";
    return;
  }
  if (a === "registry")
    return dialog(
      "Сверка с реестром",
      '<p>JSON до 500 строк. Сумма в копейках. Сверка не меняет статус платежа.</p><pre>{"provider":"tbank","mode":"test","lines":[{"order":"…","shop":"…","remote":"…","amount":100,"currency":"RUB","status":"paid"}]}</pre>' +
        textarea("payload", "Содержимое реестра", 210000),
      "Сверить",
      async (d) => {
        let body;
        try {
          body = JSON.parse(d.payload);
        } catch {
          throw Error("Проверьте JSON");
        }
        const result = await api("registry", body);
        await load();
        dialog(
          "Итог сверки",
          result
            .map((r) =>
              item(
                r.order,
                r.issues.length
                  ? "Расхождение · " + r.issues.join(", ")
                  : "Совпадает",
              ),
            )
            .join(""),
        );
      },
    );
  if (a === "verdict") {
    const replay = await api("risk/" + id + "/replay");
    return dialog(
      "Решение по сигналу",
      "<p>Повтор проверки по сохранённым признакам · v" +
        replay.version +
        " · " +
        (replay.match ? "совпадение" : "не подтверждено") +
        "</p>" +
        selectBox("Основание", "reason", verdicts),
      "Записать",
      (d) => post("risk/" + id, d),
    );
  }
  if (a === "ticket")
    return dialog(
      "Новое обращение",
      (id
        ? item(
            "Заказ " + id,
            "Сотрудник увидит сумму, способ оплаты, режим и статус счёта. Ссылка на оплату не передаётся.",
          )
        : selectBox("Тема", "topic", topics)) +
        textarea("body", "Вопрос без реквизитов и кодов"),
      "Отправить",
      async (d) => {
        const t = await api("support", {
          ...d,
          ...(id ? { topic: "payment", bill: id } : {}),
        });
        await load();
        await showThread(t.id);
      },
    );
  if (a === "thread") return showThread(id);
  if (a === "draft") {
    const t = await api("support/" + id);
    modal.querySelector("textarea").value = t.draft || "";
    return;
  }
  if (a === "document") {
    const [tid, kind] = id.split("/");
    const path = "support/" + tid + "/documents";
    return dialog(
      docNames[kind],
      textarea("text", "Текст без платёжных реквизитов", 12000),
      "Предпросмотр",
      async (d) => {
        const r = await api(path, { ...d, kind, preview: true });
        dialog(
          "Проверьте документ",
          "<pre>" + esc(r.text) + "</pre>",
          "Сохранить",
          async () => {
            await api(path, { ...d, kind, preview: false });
            await showThread(tid);
          },
        );
      },
    );
  }
  if (a === "end") return post("support/" + id + "/close", {});
  if (a === "claim" || a === "route") {
    const t = x.queue.find((r) => r.id === Number(id));
    const path = "support/" + id + "/route";
    if (a === "claim")
      return post(path, {
        agent: data.user.name,
        topic: t.topic,
        revision: t.revision,
      });
    const options = Object.fromEntries([
      ...Object.entries(topics).map(([k, v]) => [
        k + "/",
        v + " · без исполнителя",
      ]),
      ...x.agents.map((g) => [
        g.scope + "/" + g.name,
        topics[g.scope] + " · @" + g.name,
      ]),
    ]);
    return dialog(
      "Назначение",
      selectBox(
        "Очередь и сотрудник",
        "dest",
        options,
        t.topic + "/" + (t.assignee || ""),
      ) +
        selectBox(
          "Резервный исполнитель той же очереди",
          "standby",
          {
            "": "Без резерва",
            ...Object.fromEntries(x.agents.map((g) => [g.name, "@" + g.name])),
          },
          t.standby || "",
        ),
      "Передать",
      (d) => {
        const [topic, agent] = d.dest.split("/");
        return post(path, {
          agent,
          topic,
          standby: d.standby,
          revision: t.revision,
        });
      },
    );
  }
  if (a === "revoke")
    return dialog(
      "Завершить сеанс?",
      id === "all"
        ? "Будут закрыты все сеансы Mango Bank. Выход из Mango ID подтверждается отдельно."
        : "",
      "Завершить",
      async () => {
        await api("security/revoke", { id });
        if (id === "all") {
          login();
          return;
        }
        await changed("Сеанс завершён");
      },
    );
  if (a === "consent")
    return post("privacy", { allow: !data.preferences.optin });
  if (a === "meet") {
    const start = Math.floor(Date.now() / 1800000) + 1;
    const slots = Array.from(
      { length: 336 },
      (_, i) => (start + i) * 1800,
    ).filter(
      (v) =>
        !x.reserved.includes(v) &&
        new Date(v * 1000).getHours() >= 9 &&
        new Date(v * 1000).getHours() < 18,
    );
    if (!slots.length) throw Error("На неделю нет свободных слотов");
    return dialog(
      "Запись на неделю",
      selectBox(
        "Свободное время",
        "time",
        Object.fromEntries(slots.map((v) => [v, stamp(v)])),
      ) +
        selectBox(
          "Способ ответа для менеджера",
          "channel",
          channels,
          x.meetings[0]?.channel,
        ),
      "Забронировать",
      (d) => post("schedule", { at: Number(d.time), channel: d.channel }),
    );
  }
  if (a === "remind")
    return confirmTime("Срок оплаты", "schedule", { bill: id });
  if (a === "cancelReminder" || a === "cancelSlot")
    return post("schedule", { at: 0, bill: id });
  if (a === "lead")
    return dialog(
      "Подключить магазин",
      field(
        "Источник заявки или код партнёра",
        "source",
        'required minlength="2" maxlength="40"',
      ) +
        selectBox("Удобный канал", "channel", contactModes) +
        field("Время связи", "time", 'type="datetime-local" required') +
        '<label><input type="checkbox" required name="allow"> Разрешаю связаться со мной по этой заявке</label><p>Сотрудник увидит логин и пожелания. Контактные данные согласуйте с ним отдельно.</p>',
      "Отправить",
      (d) =>
        post(
          "leads",
          {
            source: d.source,
            channel: d.channel,
            consent: !!d.allow,
            at: Date.parse(d.time) / 1000,
          },
          "Заявки обновлены",
        ),
    );
  if (a === "withdrawLead") return post("leads/" + id, { stage: "withdraw" });
  if (a === "advance")
    return post("leads/" + id, {
      stage: { new: "contact", contact: "test", test: "done" }[
        x.prospects.find((r) => r.id === +id).stage
      ],
    });
  if (a === "lesson") {
    const l = x.lessons.find((l) => l.id === id);
    return dialog(
      l.title,
      "<p>" +
        esc(l.question) +
        "</p>" +
        selectBox("Ваш ответ", "answer", l.answers),
      "Проверить",
      async (d) => {
        const r = await api("lesson", { id, answer: +d.answer });
        if (!r.ok) throw Error("Попробуйте ещё раз");
        await changed("Верно! Урок пройден");
      },
    );
  }
  if (a === "filterJobs")
    return dialog(
      "Отбор вакансий",
      Object.entries({
        role: "Должность",
        team: "Команда",
        city: "Город",
        experience: "Опыт",
        format: "Формат",
        intern: "Стажировка",
      })
        .map(([k, v]) =>
          selectBox(
            v,
            k,
            {
              "": "Все",
              ...Object.fromEntries(
                x.jobs.map((j) => [
                  j[k],
                  k === "intern" ? (j[k] ? "Да" : "Нет") : j[k],
                ]),
              ),
            },
            jobFilter[k],
          ),
        )
        .join(""),
      "Показать",
      async (d) => {
        jobFilter = d;
        await changed("Фильтр применён");
      },
    );
  if (a === "allJobs") {
    jobFilter = {};
    render();
    return;
  }
  if (a === "postJob")
    return dialog(
      "Вакансия",
      field("Должность", "role", "required") +
        field("Команда", "team", "required") +
        field("Город", "city", "required") +
        listBox("Опыт", "experience", [
          "Без опыта",
          "1–3 года",
          "3–6 лет",
          "Более 6 лет",
        ]) +
        listBox("Формат", "format", ["Офис", "Гибрид", "Удалённо"]) +
        '<label><input type="checkbox" name="intern"> Стажировка</label>',
      "Опубликовать в кабинете",
      (d) => post("jobs", { ...d, intern: !!d.intern }),
    );
  if (["archive", "invite", "reject", "withdraw", "apply"].includes(a)) {
    const [jid, applicant] = id.split("/");
    return dialog(
      "Подтвердите действие",
      a === "apply"
        ? "Назначенный рекрутер увидит ваш логин и вакансию."
        : "Статус будет обновлён в Mango Career.",
      "Подтвердить",
      () => post("jobs/" + jid, { action: a, applicant }),
    );
  }
  if (a === "trace")
    return dialog(
      "История операции",
      field("Номер заказа", "code", "required"),
      "Найти",
      async (d) =>
        dialog(
          "События",
          group(await api("trace/" + encodeURIComponent(d.code)), (r) =>
            item(r.event, stamp(r.at) + " · " + r.actor),
          ),
        ),
    );
  if (a === "incident") {
    const ops = x.admin.ops.map((v) => v.name);
    return dialog(
      "Контроль риска",
      selectBox("Область", "area", {
        payment: "Оплата",
        access: "Доступ",
        import: "Импорт",
        restore: "Восстановление",
      }) +
        selectBox("Проверка", "scenario", {
          timeout: "Таймаут",
          duplicate: "Дубль",
          delay: "Задержка",
          denied: "Чужой доступ",
          restore: "Восстановление",
        }) +
        listBox("Ответственный", "owner", ops) +
        listBox("Заместитель", "backup", ops) +
        field("Срок", "due", 'type="datetime-local" required'),
      "Создать",
      (d) => post("incident", { ...d, due: Date.parse(d.due) / 1000 }),
    );
  }
  if (a === "handover" || a === "retested")
    return post("incident/" + id, { action: a });
}
