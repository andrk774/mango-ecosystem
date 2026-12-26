"use strict";
(async () => {
  const token = location.hash.slice(1);
  history.replaceState(null, "", "/return");
  const id = sessionStorage.getItem("mango.return");
  sessionStorage.removeItem("mango.return");
  let r;
  if (/^[a-zA-Z0-9_-]{43}$/.test(token)) {
    r = await fetch("/api/receipt", {
      method: "POST",
      headers: { "X-Mango": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
  } else if (id && /^[0-9a-f]{32}$/.test(id)) {
    r = await fetch("/api/bills/" + id, { cache: "no-store" });
  }
  if (!r?.ok) return;
  const bill = await r.json();
  const title =
    {
      paid: "Оплата подтверждена",
      cancelled: "Платёж отменён",
      refunded: "Платёж возвращён",
      partial_refund: "Частичный возврат",
    }[bill.status] ||
    "Уточняем результат у продавца. Не платите повторно. Дождитесь сверки.";
  document.querySelector("main p").textContent =
    ({ test: "Тестовый магазин. ", demo: "Учебный заказ. " }[bill.mode] || "") +
    title +
    " · " +
    (bill.amount / 100).toLocaleString("ru-RU") +
    " ₽ · " +
    { demo: "Демо", tbank: "Т-Банк", yookassa: "ЮKassa" }[bill.gateway] +
    (bill.checked
      ? " · Последняя сверка " +
        new Date(bill.checked * 1000).toLocaleString("ru-RU")
      : " · Сверка ещё не завершена");
})().catch(() => {});
