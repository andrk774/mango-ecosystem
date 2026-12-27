"use strict";
async function familyList() {
  const { journals, invites } = await api("families");
  const own = journals.some((j) => j.owner === data.user.name);
  dialog(
    "Семейные журналы",
    '<p class="hint">Здесь видны только записи, добавленные в общий журнал. Личные операции, счета и баланс закрыты для других участников.</p>' +
      (invites.length
        ? "<h3>Вас пригласили</h3>" +
          group(invites, (x) =>
            item(
              x.title,
              "@" + x.owner + " · до " + stamp(x.expires),
              choose("familyAccept", "Принять", x.id) +
                choose("familyDecline", "Отклонить", x.id),
            ),
          )
        : "") +
      "<h3>Доступные журналы</h3>" +
      group(
        journals,
        (j) =>
          item(
            j.title,
            "Владелец @" + j.owner,
            choose("familyOpen", "Открыть", j.id),
          ),
        "Создайте свой общий журнал или примите приглашение.",
      ) +
      (!own ? choose("familyNew", "Создать журнал") : ""),
  );
}
async function openFamily(fid, page = 0) {
  const x = await api("families/" + fid + "?page=" + page);
  const owner = x.owner === data.user.name;
  dialog(
    x.title,
    '<div class="family-total"><small>Общий остаток за всё время</small><h2>' +
      rub(x.balance) +
      "</h2><span>Владелец @" +
      esc(x.owner) +
      "</span></div>" +
      btn("familyEntry", "Общая операция", "Plus", "primary", fid) +
      (owner
        ? choose("familyInvite", "Пригласить по логину", fid) +
          (x.members.length
            ? "<h3>Доступ</h3>" +
              group(x.members, (m) =>
                item(
                  "@" + m.member,
                  m.accepted
                    ? "Участник"
                    : "Приглашение до " + stamp(m.expires),
                  choose(
                    "familyRevoke",
                    m.accepted ? "Отозвать доступ" : "Отменить приглашение",
                    fid + "/" + m.id,
                  ),
                ),
              )
            : "")
        : choose("familyLeave", "Выйти из журнала", fid)) +
      "<h3>Общие операции</h3>" +
      group(
        x.entries,
        (e) =>
          item(
            e.title + " · " + rub(e.amount),
            e.day + " · " + e.category + " · @" + e.author,
            e.author === data.user.name
              ? choose("familyDelete", "Удалить", fid + "/" + e.id)
              : "",
          ),
        "Пока никто не добавил общих операций",
      ) +
      (page ? choose("familyPage", "Назад", fid + "/" + (page - 1)) : "") +
      (x.more ? choose("familyPage", "Далее", fid + "/" + (page + 1)) : "") +
      choose("family", "К списку журналов"),
  );
}
async function familyAction(a, id) {
  const [fid, ref] = id.split("/");
  switch (a) {
    case "family":
      return familyList();
    case "familyNew":
      return dialog(
        "Новый семейный журнал",
        field(
          "Название",
          "title",
          'required maxlength="48" placeholder="Например, Наш дом"',
        ),
        "Создать",
        async (d) => openFamily((await api("families", d)).id),
      );
    case "familyOpen":
      return openFamily(fid);
    case "familyPage":
      return openFamily(fid, Number(ref));
    case "familyInvite":
      return dialog(
        "Приглашение в журнал",
        field(
          "Логин участника",
          "login",
          'required maxlength="40" autocapitalize="none" autocomplete="off"',
        ) +
          "<p>Проверьте логин. После принятия участник увидит всю историю этого журнала и сможет добавлять записи. Срок приглашения — 7 дней.</p>",
        "Пригласить",
        async (d) => {
          await api("families/" + fid + "/invite", d);
          return openFamily(fid);
        },
      );
    case "familyAccept":
    case "familyDecline": {
      const accepted = a === "familyAccept";
      const x = await api("families/invitations/" + id, {
        action: accepted ? "accept" : "decline",
      });
      await load();
      return accepted ? openFamily(x.id) : familyList();
    }
    case "familyLeave":
    case "familyRevoke": {
      const leave = a === "familyLeave";
      return dialog(
        leave ? "Выйти из журнала?" : "Закрыть доступ?",
        "<p>Доступ прекратится сразу. Уже добавленные записи сохранятся в журнале.</p>",
        leave ? "Выйти" : "Закрыть доступ",
        async () => {
          await api(
            "families/" + fid + (leave ? "/leave" : "/remove/" + ref),
            {},
          );
          return leave ? familyList() : openFamily(fid);
        },
      );
    }
    case "familyEntry": {
      const request = key();
      return dialog(
        "Общая операция",
        '<p class="hint">Запись увидят все участники этого журнала.</p>' +
          selectBox(
            "Вид операции",
            "sign",
            { "-1": "Расход", 1: "Доход" },
            "-1",
          ) +
          field("Описание", "title", 'required maxlength="80"') +
          amount() +
          category() +
          field("Дата", "day", 'type="date" required', data.today),
        "Добавить в общий журнал",
        async (d) => {
          const { sign, ...row } = d;
          await api("families/" + fid + "/entries", {
            ...row,
            key: request,
            amount: money(row.amount, 1000000000) * Number(sign),
          });
          return openFamily(fid);
        },
      );
    }
    case "familyDelete":
      return dialog(
        "Удалить общую операцию?",
        "<p>Запись исчезнет у всех участников журнала.</p>",
        "Удалить",
        async () => {
          await api("families/" + fid + "/entries/" + ref + "/delete", {});
          return openFamily(fid);
        },
      );
  }
}
function suggestionCard(x) {
  return (
    '<section class="recurring">' +
    item(
      x.title + " · " + rub(x.amount),
      "Возможная подписка · " + x.category,
    ) +
    "<p>Три ежемесячных расхода</p><ul>" +
    x.evidence
      .map((e) => "<li>" + esc(e.day) + " · " + rub(e.amount) + "</li>")
      .join("") +
    "</ul><p>Следующая дата — " +
    esc(x.day) +
    '. Только напоминание, без списания.</p><div class="actions">' +
    btn(
      "subscribeYes",
      "Добавить в календарь",
      "CalendarDays",
      "primary",
      x.id,
    ) +
    choose("subscribeNo", "Пропустить", x.id) +
    "</div></section>"
  );
}
function metricDefinition(label, formula, period, exclude) {
  return (
    '<details class="metric-note"><summary>Как считается' +
    (label ? " · " + esc(label) : "") +
    "</summary><dl>" +
    [
      ["Формула", formula],
      ["Период", period],
      ["Исключения", exclude],
      ["Единица", "Рубли и копейки (₽)"],
    ]
      .map(([key, val]) => "<dt>" + key + "</dt><dd>" + esc(val) + "</dd>")
      .join("") +
    "</dl></details>"
  );
}
const excluded =
  "Демо-счёт, общие журналы, переводы между кошельками и счета магазина не входят.";
function financeHint(index) {
  const formulas = [
    "Сумма положительных записей личного журнала.",
    "Сумма отрицательных записей личного журнала по модулю.",
    "Доходы минус расходы личного журнала.",
  ];
  return metricDefinition(
    "",
    formulas[index],
    "Весь выбранный месяц " + month + " по датам операций, включая будущие.",
    excluded,
  );
}
function reportCard(g, p) {
  const range = p.start + " — " + p.end;
  return (
    '<section class="report-card">' +
    item(
      g.category,
      "Доход " +
        rub(g.income) +
        " · расход " +
        rub(g.spent) +
        (g.budget ? " · план " + rub(g.budget) : "") +
        (g.estimate !== null ? " · прогноз " + rub(g.estimate) : ""),
      choose("category", "Строки", g.category),
    ) +
    metricDefinition(
      g.category,
      "Доход — сумма положительных записей категории. Расход — сумма отрицательных по модулю. План — заданный лимит, если указан.",
      range + " включительно по датам операций.",
      excluded,
    ) +
    (g.estimate === null
      ? ""
      : metricDefinition(
          "Прогноз",
          "Расход с начала месяца ÷ " +
            Number(p.through.slice(-2)) +
            " прошедших календарных дней × " +
            p.days +
            " дней месяца. Округление до копейки.",
          p.start + " — " + p.through + " включительно (UTC).",
          "Будущие операции, доходы и лимит не учитываются. " + excluded,
        )) +
    "</section>"
  );
}
