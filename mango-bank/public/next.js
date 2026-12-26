"use strict";
if ("serviceWorker" in navigator && window.isSecureContext)
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => message("Не удалось установить автономную страницу"));
const v4cash = (v, max = 100000000) =>
  /^0([,.]0{1,2})?$/.test(v.trim()) ? 0 : money(v, max);
const v4input = (label, name, val = "0") =>
  field(label, name, 'required inputmode="decimal" maxlength="14"', val);
function v4bracket(rows) {
  return rows.unknown ? " · требуют сверки " + rows.unknown : "";
}
function v4cart(cart) {
  if (!cart) return "";
  return (
    '<div class="cart">' +
    cart.lines
      .map((x) =>
        item(
          x.title,
          x.quantity + " × " + rub(x.price) + " = " + rub(x.quantity * x.price),
        ),
      )
      .join("") +
    item(
      "Скидка и доставка",
      "−" + rub(cart.discount) + " · +" + rub(cart.delivery),
    ) +
    "</div>"
  );
}
function v4bill(b) {
  return (
    v4cart(b.cart) +
    (b.refund === null
      ? "<p>Сумма возврата неизвестна. Нужна сверка.</p>"
      : b.refund
        ? item("Возврат " + rub(b.refund), "Осталось " + rub(b.net))
        : "") +
    (b.number
      ? item("Выдача № " + b.number, "Заказ уже отмечен выданным")
      : b.status === "paid" && data.rights.includes("check")
        ? choose("v4issue", "Отметить выдачу", b.id)
        : "") +
    (b.payout
      ? item(
          "Выплата " + rub(b.payout.amount),
          "Комиссия " +
            rub(b.payout.fee) +
            (b.difference === null
              ? " · нужна сверка"
              : " · расхождение " + rub(b.difference)),
        )
      : "") +
    (b.net !== null && data.rights.includes("finance")
      ? choose("v4payout", "Сверить выплату", b.id)
      : "")
  );
}
function v4line(row = {}) {
  return (
    '<fieldset class="cartline"><legend>Товар</legend>' +
    field("Название", "product", 'required maxlength="80"', row.title) +
    field(
      "Количество",
      "quantity",
      'type="number" required min="1" max="10000"',
      row.quantity || 1,
    ) +
    v4input("Цена за единицу, ₽", "price", row.price ? row.price / 100 : "") +
    choose("v4remove", "Убрать товар") +
    "</fieldset>"
  );
}
function v4editor(cart) {
  return (
    '<div id="products">' +
    (cart ? cart.lines.map(v4line).join("") : "") +
    "</div>" +
    choose("v4add", "Добавить товар") +
    '<div id="extras" ' +
    (cart ? "" : "hidden") +
    ">" +
    v4input("Скидка на заказ, ₽", "discount", (cart?.discount || 0) / 100) +
    v4input("Доставка, ₽", "delivery", (cart?.delivery || 0) / 100) +
    "</div>"
  );
}
function v4read(d) {
  const lines = [...modal.querySelectorAll(".cartline")].map((row) => ({
    title: row.querySelector("[name=product]").value,
    quantity: Number(row.querySelector("[name=quantity]").value),
    price: money(row.querySelector("[name=price]").value),
  }));
  if (lines.length) {
    const discount = v4cash(d.discount),
      delivery = v4cash(d.delivery),
      subtotal = lines.reduce((sum, row) => sum + row.price * row.quantity, 0);
    if (discount > subtotal) throw Error("Скидка больше суммы товаров");
    d.amount = String((subtotal - discount + delivery) / 100);
    d.cart = { lines, discount, delivery };
  }
  for (const k of ["discount", "delivery", "product", "quantity", "price"])
    delete d[k];
}
function v4sync() {
  const has = !!modal.querySelector(".cartline");
  $("#extras").hidden = !has;
  for (const input of modal.querySelectorAll("#extras input"))
    input.disabled = !has;
  const field = modal.querySelector("[name=amount]");
  field.disabled = has;
  field.closest("label").hidden = has;
}
async function v4wallets() {
  const items = await api("wallets");
  const choices = Object.fromEntries(
    items.map((x) => [x.id, x.title + " · " + rub(x.balance)]),
  );
  const request = key();
  dialog(
    "Свои кошельки",
    "<p>Личный учёт. Перенос денег между кошельками не меняет доходы и расходы журнала.</p>" +
      group(items, (x) => item(x.title, rub(x.balance))) +
      choose("v4wallet", "Добавить кошелёк") +
      (items.length ? choose("v4daily", "Бюджет на день") : "") +
      (items.length > 1
        ? "<h3>Перенести между кошельками</h3>" +
          selectBox("Откуда", "src", choices) +
          selectBox("Куда", "dst", choices, String(items[1].id)) +
          amount()
        : ""),
    items.length > 1 ? "Перенести" : "",
    async (d) => {
      await api("wallets/move", {
        src: Number(d.src),
        dst: Number(d.dst),
        amount: money(d.amount, 1000000000),
        key: request,
      });
      return v4wallets();
    },
  );
}
async function v4holds() {
  const x = await api("holds");
  return dialog(
    "Переводы на паузе",
    "<p>Деньги не списаны. Подтверждение станет доступно через минуту. Через 15 минут заявка закроется.</p>" +
      group(x.items, (h) =>
        item(
          "@" + h.recipient + " · " + rub(h.amount, true),
          h.note +
            " · подтвердить с " +
            new Date(h.ready * 1000).toLocaleTimeString("ru-RU") +
            " до " +
            new Date(h.expires * 1000).toLocaleTimeString("ru-RU"),
          choose("v4stop", "Отменить перевод", h.id) +
            (h.ready <= x.now
              ? choose("v4send", "Подтвердить перевод", h.id)
              : ""),
        ),
      ) +
      choose("v4holds", "Обновить"),
  );
}
async function v4action(a, id, button) {
  switch (a) {
    case "v4add":
      if (modal.querySelectorAll(".cartline").length >= 50)
        throw Error("До 50 товаров");
      $("#products").insertAdjacentHTML("beforeend", v4line());
      v4sync();
      $("#products").lastElementChild.querySelector("input").focus();
      return;
    case "v4remove":
      button.closest(".cartline").remove();
      return v4sync();
    case "v4issue":
      return dialog(
        "Подтвердите выдачу",
        item("Счёт", id) +
          "<p>Сохранится внутренняя отметка. Это действие не отправляет товар покупателю.</p>",
        "Заказ выдан",
        async () => {
          await api("bills/" + id + "/fulfill", {});
          return act("detail", id);
        },
      );
    case "v4payout": {
      const b = await api("bills/" + id);
      return dialog(
        "Сверка с выпиской",
        item(b.title, "После возвратов " + rub(b.net)) +
          v4input("Комиссия, ₽", "fee", (b.payout?.fee || 0) / 100) +
          v4input(
            "Выплачено по заказу, ₽",
            "amount",
            b.payout ? b.payout.amount / 100 : "",
          ),
        "Сохранить и сверить",
        async (d) => {
          await api("bills/" + id + "/payout", {
            amount: v4cash(d.amount),
            fee: v4cash(d.fee),
          });
          return act("detail", id);
        },
      );
    }
    case "v4attention": {
      const x = await api("attention");
      return dialog(
        "Что требует внимания",
        "<h3>Сверки и доставка</h3>" +
          group(x.issues, (t) =>
            item(
              t.reason,
              "@" +
                t.responsible +
                " · " +
                t.id +
                " · с " +
                stamp(t.created) +
                (t.due
                  ? " · следующая попытка " + stamp(t.due)
                  : " · проверить вручную сейчас"),
              choose("detail", "К счёту", t.id),
            ),
          ) +
          "<h3>Вопросы об оплате</h3>" +
          group(x.tickets, (t) =>
            item(
              "№ " + t.id,
              "@" + t.responsible + " · ответ до " + stamp(t.due),
              choose("thread", "Открыть", t.id),
            ),
          ),
      );
    }
    case "v4access":
      return dialog(
        "Права магазина",
        "<p>Сначала предоставьте просмотр. Его отзыв снимает все права в этом магазине. Сотруднику потребуется заново войти.</p>" +
          field("Логин сотрудника", "name", "required") +
          selectBox(
            "Право",
            "role",
            Object.fromEntries(data.rights.map((k) => [k, rights[k]])),
          ) +
          selectBox("Действие", "mode", {
            grant: "Предоставить",
            revoke: "Отозвать",
          }),
        "Продолжить",
        (d) =>
          dialog(
            "Проверьте изменение прав",
            item(
              "@" + d.name,
              (d.mode === "grant" ? "Предоставить" : "Отозвать") +
                " · " +
                rights[d.role],
            ),
            "Подтвердить",
            async () => {
              await api("shop/grants", {
                name: d.name,
                role: d.role,
                grant: d.mode === "grant",
              });
              await changed("Права обновлены");
            },
          ),
      );
    case "v4wallets":
      return v4wallets();
    case "v4wallet":
      return dialog(
        "Новый кошелёк",
        field("Название", "title", 'required maxlength="40"') +
          v4input("Остаток, ₽", "opening"),
        "Создать",
        async (d) => {
          await api("wallets", {
            title: d.title,
            opening: v4cash(d.opening, 1000000000),
          });
          return v4wallets();
        },
      );
    case "v4daily":
      return dialog(
        "Бюджет на день",
        field("Дата следующего дохода", "payday", 'required type="date"') +
          v4input("Неприкосновенный запас, ₽", "reserve") +
          "<small>До дня дохода включаем платежи календаря и просроченные обязательства. Удалите уже оплаченные обязательства из календаря.</small>",
        "Рассчитать",
        async (d) => {
          const x = await api("daily", {
            payday: d.payday,
            reserve: v4cash(d.reserve, 1000000000),
          });
          dialog(
            "Бюджет на день",
            "<h2>" +
              rub(x.daily) +
              " в день</h2>" +
              item("В кошельках " + rub(x.balance), "Запас " + rub(x.reserve)) +
              group(
                x.items,
                (r) => item(r.title, r.day + " · −" + rub(r.amount)),
                "Нет обязательных платежей",
              ) +
              item(
                x.free < 0
                  ? "Дефицит " + rub(-x.free)
                  : "Остаётся " + rub(x.free),
                "Дней до дохода " + x.days + " · округлено вниз до копейки",
              ) +
              choose("v4daily", "Пересчитать"),
          );
        },
      );
    case "v4holds":
      return v4holds();
    case "v4stop":
    case "v4send": {
      const result = await api("holds/" + id, {
        action: a === "v4stop" ? "cancel" : "confirm",
      });
      return changed(
        result.cancelled
          ? "Перевод отменён"
          : result.pending
            ? "Ждём помощника"
            : "Демо-перевод выполнен",
      );
    }
    case "v4undo": {
      const path = "imports/" + id + "/undo",
        x = await api(path, {});
      return dialog(
        "Отмена импорта",
        item(
          "Записей в загрузке " + x.count,
          "Обычные строки будут удалены. Другие загрузки останутся.",
        ) +
          (x.edited.length
            ? "<h3>Изменённые или архивные записи</h3>" +
              group(x.edited, (e) =>
                item(e.title, e.day + " · " + rub(e.amount)),
              ) +
              selectBox("Что с ними сделать", "edits", {
                keep: "Сохранить в журнале",
                delete: "Удалить вместе с загрузкой",
              })
            : ""),
        "Подтвердить отмену",
        async (d) => {
          const r = await api(path, { confirm: x.confirm, ...d });
          await changed("Удалено записей " + r.deleted);
        },
      );
    }
    case "v4edit": {
      const e = data.entries.find((i) => String(i.id) === id);
      return dialog(
        "Изменить запись",
        field("Дата", "day", 'required type="date"', e.day) +
          field("Название", "title", 'required maxlength="80"', e.title) +
          field(
            "Категория",
            "category",
            'required maxlength="32"',
            e.category,
          ) +
          selectBox(
            "Тип",
            "type",
            { out: "Расход", in: "Доход" },
            e.amount > 0 ? "in" : "out",
          ) +
          v4input("Сумма, ₽", "amount", Math.abs(e.amount) / 100),
        "Сохранить",
        async (d) => {
          const { type, ...row } = d;
          await api("entries/" + id + "/edit", {
            ...row,
            amount: money(d.amount, 1000000000) * (type === "in" ? 1 : -1),
          });
          return changed("Запись обновлена");
        },
      );
    }
    case "v4merge": {
      const [target, source] = id.split("/");
      return dialog(
        "Объединить обращения",
        item(
          "№ " + source + " → № " + target,
          "История останется доступна. Ответы продолжатся в № " + target,
        ),
        "Объединить",
        async () => {
          await api("support/" + target + "/merge", { source: Number(source) });
          await load();
          return showThread(target);
        },
      );
    }
    case "v4csv": {
      const r = await fetch("/api/find", {
        method: "POST",
        headers: {
          "X-Mango": "1",
          "Content-Type": "application/json",
          ...(data.owner ? { "X-Mango-Shop": data.owner } : {}),
        },
        body: JSON.stringify({ ...JSON.parse(id), download: true }),
        cache: "no-store",
      });
      if (!r.ok) throw Error("Не удалось выгрузить выборку. Проверьте доступ.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = "selection.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return;
    }
  }
}
