"""Run alongside browser.py. Optional Guidepup bundle is injected only in disposable test pages."""

import os
from pathlib import Path


def read_page(page, labels):
    bundle = os.getenv("BANK_TEST_READER")
    ax = page.context.new_cdp_session(page)
    try:
        tree = ax.send("Accessibility.getFullAXTree")["nodes"]
        text = " ".join(
            node.get("name", {}).get("value", "")
            for node in tree
            if not node["ignored"]
        )
        for label in labels:
            assert label in text, (label, text[:600])
    finally:
        ax.detach()
    if not bundle:
        return
    if not page.evaluate("!!window.reader"):
        page.evaluate(Path(bundle).read_text())
    spoken = page.evaluate("""async () => {
        const v=window.reader;
        const container=document.querySelector('dialog[open]')||document.body;
        await v.start({container});
        try{
          for(let i=0;i<120&&await v.lastSpokenPhrase()!=='end of document';i++)await v.next();
          return (await v.spokenPhraseLog()).join(' ')
        }finally{await v.stop()}
    }""")
    for label in labels:
        assert label in spoken, (label, spoken[:450])


def exercise(page, act, fill, submit, done, fit, resize, shot):
    def dialog(text):
        page.wait_for_selector("dialog:has-text('" + text + "')")
        assert page.evaluate(
            "document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"
        ), text

    def tool(name):
        act("allTools")
        page.click("dialog [data-act=tool][data-id=" + name + "]")

    resize(360)
    tool("goals")
    act("newGoal")
    fill("title", "Велосипед")
    fill("amount", "32000")
    submit()
    dialog("Велосипед")
    act("move")
    fill("amount", "1800")
    submit()
    dialog("Цели")
    page.wait_for_selector('progress[value="180000"]')
    shot("goals")
    act("close")
    tool("calendar")
    act("plan")
    fill("title", "Кино")
    fill("amount", "259")
    submit()
    dialog("Кино")
    act("stop")
    page.wait_for_selector("[data-act=stop]", state="detached")
    act("close")
    tool("approvals")
    fill("helper", "anna")
    submit()
    done()
    tool("approvals")
    act("revokeHelper")
    done()
    tool("files")
    dialog("История импортов")
    act("close")
    act("allTools")
    act("pins")
    page.select_option("select[name=pin1]", "files")
    submit()
    done()
    page.wait_for_selector(".quick [data-id=files]")
    page.click('nav [data-act="bills"]')
    act("wizard")
    submit()
    dialog("Подключение оплаты")
    act("close")
    act("business")
    act("expense")
    fill("title", "Связь")
    fill("amount", "200")
    submit()
    dialog("Расходы за равное")
    act("refund")
    fill("title", "Перерасчёт")
    fill("amount", "35")
    submit()
    dialog("165")
    act("rate")
    fill("rate", "6")
    submit()
    dialog("6%")
    shot("business")
    act("close")
    act("reviews")
    act("review")
    fill("party", "Партнёр")
    page.fill("textarea", "Нет источника")
    submit()
    dialog("Нет данных")
    act("unmark")
    page.fill("textarea", "Решено")
    submit()
    dialog("Снята")
    act("close")
    act("payroll")
    page.fill("textarea", "code;kopecks\nTEST-001;10000")
    fill("expected", "100")
    submit()
    dialog("Итог совпадает")
    act("close")
    resize(1280)
    page.evaluate("document.documentElement.style.zoom='200%'")
    fit()
    page.focus("[data-act=issue]")
    page.keyboard.press("Enter")
    dialog("Новый счёт")
    read_page(page, ["Назначение", "Сумма", "Способ оплаты", "Продолжить"])
    page.focus("input[name=title]")
    page.keyboard.type("Key order")
    page.keyboard.press("Tab")
    page.keyboard.type("0")
    page.keyboard.press("Enter")
    dialog("Допустимая сумма")
    assert page.locator("dialog [role=alert]").evaluate(
        "(e)=>document.activeElement===e"
    )
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Shift+Tab")
    assert page.evaluate("document.activeElement.name==='amount'")
    page.keyboard.press("Control+a")
    page.keyboard.type("135.22")
    page.keyboard.press("Enter")
    dialog("Проверьте счёт")
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    dialog("Номер заказа")
    read_page(page, ["Номер заказа", "Вопрос по счёту"])
    page.focus("dialog [data-act=ticket]")
    page.keyboard.press("Enter")
    dialog("Новое обращение")
    read_page(page, ["Вопрос без реквизитов", "Отправить"])
    page.focus("textarea")
    page.keyboard.type("Check my order")
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    dialog("Check my order")
    page.evaluate("document.documentElement.style.zoom='100%'")
    act("close")
    act("find")
    fill("q", "KEY ORDER")
    submit()
    page.wait_for_selector("dialog #matches .deskitem", state="visible")
    read_page(page, ["Где искать", "Найти", "Скачать выборку CSV"])
    assert "?" not in page.url
    with page.expect_download() as d:
        page.click("dialog #matches [data-act=v4csv]")
    assert "Key order" in d.value.path().read_text()
    assert page.locator("dialog #matches .deskitem").count() == 1
    act("inspect")
    dialog("Открыть обращение")
    act("clone")
    dialog("Новый счёт")
    assert page.input_value("input[name=amount]") == "135.22"
    submit()
    dialog("Получатель")
    submit()
    dialog("Номер заказа")
    assert not page.locator("dialog [data-act=thread]").count()
    act("close")
    assert page.locator(".bill").count() == 2
    page.click("nav [data-act=home]")
    page.wait_for_selector(".hero")
    print(
        "PASS pilot browser scenarios, keyboard, zoom 200%, accessibility tree, virtual reader",
        bool(os.getenv("BANK_TEST_READER")),
    )


def preview04(page, base, act, fill, submit, resize, shot):
    def visible(text):
        page.wait_for_selector("dialog:has-text('" + text + "')")
        assert page.evaluate(
            "document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"
        ), text

    resize(390)
    act("allTools")
    act("v4wallets")
    for title, opening in [("Карта", "10000"), ("Наличные", "0")]:
        act("v4wallet")
        fill("title", title)
        fill("opening", opening)
        submit()
        visible(title)
    fill("amount", "5000")
    submit()
    visible("5 000".replace(" ", "\xa0"))
    resize(390)
    page.set_viewport_size({"width": 390, "height": 1020})
    shot("wallets")
    resize(390)
    act("v4daily")
    page.fill(
        "input[name=payday]",
        page.evaluate("()=>new Date(Date.now()+7*86400000).toISOString().slice(0,10)"),
    )
    fill("reserve", "1000")
    submit()
    visible("Дней до дохода")
    shot("daily")
    act("close")
    page.click("nav [data-act=bills]")
    act("issue")
    fill("title", "Монтаж освещения")
    act("v4add")
    fill("product", "Светильник")
    fill("quantity", "2")
    fill("price", "500.05")
    fill("discount", "0.11")
    fill("delivery", "0.01")
    submit()
    visible("Проверьте счёт")
    shot("items")
    submit()
    visible("Номер заказа")
    act("paid")
    visible("Отметить выдачу")
    act("v4issue")
    submit()
    visible("Выдача №")
    act("v4payout")
    fill("fee", "25")
    fill("amount", "975")
    submit()
    visible("расхождение 0")
    shot("payout")
    act("close")
    act("v4attention")
    visible("Что требует внимания")
    shot("attention")
    act("close")
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    manifest = page.evaluate(
        "async()=>await(await fetch(document.querySelector('link[rel=manifest]').href)).json()"
    )
    assert manifest["display"] == "standalone" and manifest["start_url"] == "/"
    assert page.evaluate("""async () => {
        for(const n of [192,512]){
            const image=new Image(); image.src='/static/bank-'+n+'.png';await image.decode();
            if(image.width!==n||image.height!==n)return false;
        }
        return true;
    }""")
    cached = page.evaluate("""async()=>{const result=[];
    for(const key of await caches.keys())for(const r of await(await caches.open(key)).keys())result.push(new URL(r.url).pathname);
    return result}""")
    assert set(cached) == {
        "/static/" + f
        for f in (
            "offline.html",
            "app.css",
            "mango.svg",
            "cyrillic.woff2",
            "latin.woff2",
            "bank-192.png",
            "bank-512.png",
        )
    }, cached
    page.context.set_offline(True)
    try:
        page.goto(base)
        page.wait_for_selector("h1:has-text('Нет связи')")
        assert not page.locator(".bill,.hero,#signin").count()
        assert not page.evaluate(
            "async()=>fetch('/api/state').then(()=>true).catch(()=>false)"
        )
        shot("offline")
    finally:
        page.context.set_offline(False)
    page.goto(base)
    page.wait_for_selector(".hero")
    print(
        "PASS 0.4 browser · wallets, daily, cart, fulfill, payout, dashboard, offline, private cache isolation"
    )


def preview041(page, base, users, act, fill, submit, resize, shot):
    """Two real browser sessions, isolated demo accounts, no external bank."""
    import datetime as dt

    def check_layout():
        assert page.evaluate("""() => {
          const box=document.querySelector('dialog[open]') || document.documentElement;
          return box.scrollWidth<=box.clientWidth+1;
        }""")

    def tool(name):
        act("allTools")
        page.click("dialog [data-act=tool][data-id=" + name + "]")

    resize(390)
    tool("family")
    act("familyNew")
    fill("title", "Наш дом")
    submit()
    act("familyEntry")
    fill("title", "Продукты к ужину")
    fill("amount", "825.50")
    fill("category", "Продукты")
    submit()
    page.wait_for_selector("dialog:has-text('Продукты к ужину')")
    act("familyInvite")
    fill("login", "anna")
    submit()
    page.wait_for_selector("[data-act=familyRevoke]")
    member = page.context.browser.new_page(
        viewport={"width": 360, "height": 800}, locale="ru-RU"
    )
    member.set_default_timeout(5000)
    try:
        member.goto(base)
        member.fill("#signin [name=name]", "anna")
        member.fill("#signin [name=password]", users["anna"])
        member.click("#signin button")
        member.click(".quick [data-act=family]")
        assert "Продукты к ужину" not in member.locator("dialog").inner_text()
        member.click("[data-act=familyAccept]")
        member.wait_for_selector("dialog:has-text('Продукты к ужину')")
        assert not member.locator("dialog [data-act=familyDelete]").count()
        member.click("[data-act=familyEntry]")
        for name, value in {
            "title": "Пополнение из бюджета",
            "amount": "3500",
            "category": "Дом",
        }.items():
            member.fill(f"dialog input[name={name}]", value)
        member.select_option("dialog select[name=sign]", "1")
        member.click("dialog button[type=submit]")
        member.wait_for_selector("dialog:has-text('Пополнение из бюджета')")
        act("family")
        act("familyOpen")
        page.wait_for_selector("dialog:has-text('Пополнение из бюджета')")
        read_page(page, ["Общий остаток", "Отозвать доступ", "Общие операции"])
        check_layout()
        shot("family")
        act("familyRevoke")
        submit()
        page.wait_for_selector("[data-act=familyRevoke]", state="detached")
        member.reload()
        member.wait_for_selector(".hero")
        member.click("[data-act=allTools]")
        member.click("dialog [data-act=tool][data-id=family]")
        member.wait_for_selector("[data-act=familyNew]")
        assert "Наш дом" not in member.locator("dialog").inner_text()
    finally:
        member.close()
    act("close")
    today = dt.date.fromisoformat(page.evaluate("data.today"))
    monday = today - dt.timedelta(days=today.weekday() + 7)

    def entry(day, category, title, amount):
        page.evaluate(
            "async d=>api('entries',d)",
            dict(day=day.isoformat(), category=category, title=title, amount=amount),
        )

    entry(monday, "Кафе", "Кофе с собой", -26500)
    entry(monday + dt.timedelta(days=1), "Кафе", "Обед в бистро", -62500)
    first = today.replace(day=1)
    for i in range(3):
        entry(first, "Подписки", "Онлайн-кинотеатр", -39900)
        first = (first - dt.timedelta(days=1)).replace(day=1)
    tool("find")
    fill("q", "кафе за прошлую неделю")
    submit()
    page.wait_for_selector("dialog:has-text('Фильтры можно изменить')")
    assert page.input_value("dialog input[name=start]") == monday.isoformat()
    assert page.input_value("dialog input[name=category]").casefold() == "кафе"
    check_layout()
    page.set_viewport_size({"width": 430, "height": 1140})
    shot("phrase")
    fill("start", (monday + dt.timedelta(days=1)).isoformat())
    submit()
    page.wait_for_selector("#matches:visible:has-text('Обед в бистро')")
    assert "Кофе с собой" not in page.inner_text("#matches")
    with page.expect_download() as output:
        page.click("dialog [data-act=v4csv]")
    csv = output.value.path().read_text()
    assert "Обед в бистро" in csv and "Кофе с собой" not in csv
    page.click("dialog [data-act=find]")
    page.wait_for_selector('dialog input[name=start][value=""]')
    assert not page.input_value("dialog input[name=start]")
    act("close")
    resize(390)
    page.click("nav [data-act=budget]")
    page.wait_for_selector(".metrics .metric-note")
    assert page.locator(".metrics .metric-note").count() == 3
    for metric in page.locator(".metrics .metric-note").all():
        metric.locator("summary").focus()
        page.keyboard.press("Enter")
        assert metric.locator("dd").count() == 4
        check_layout()
        page.keyboard.press("Enter")
    act("calendar")
    page.wait_for_selector(".recurring:has-text('Онлайн-кинотеатр')")
    read_page(page, ["Возможная подписка", "Добавить в календарь", "Пропустить"])
    check_layout()
    shot("recurring")
    page.click(".recurring:has-text('Онлайн-кинотеатр') [data-act=subscribeYes]")
    page.wait_for_selector(".deskitem:has-text('Онлайн-кинотеатр') [data-act=stop]")
    act("close")
    act("report")
    page.wait_for_selector("dialog .report-card")
    for card in page.locator("dialog .report-card").all():
        assert card.locator("details").count() == 2
        assert card.locator("dd").count() == 8
    page.locator("dialog .report-card").first.locator("summary").first.click()
    check_layout()
    shot("metrics")
    act("close")
    print(
        "PASS 0.4.1 · household invitation, sharing, revocation, recurring expenses, glossary, search and filtered CSV"
    )


def preview05(page, act, fill, submit, resize, shot):
    import datetime as dt

    today = dt.date.fromisoformat(page.evaluate("data.today"))

    def entry(day, price, title, category):
        page.evaluate(
            "async d=>api('entries',d)",
            dict(day=str(day), amount=price, title=title, category=category),
        )

    first = today.replace(day=1)
    for i in range(5):
        prior = first - dt.timedelta(days=1)
        first = prior.replace(day=1)
        entry(first, -123500, "Городской автобус", "Проезд")
        entry(prior, -55000, "Кино", "Досуг")
    for offset in range(1, 7):
        entry(today - dt.timedelta(days=offset), -11500, "Поездка", "Такси")
    entry(today, -73000, "Ночная поездка", "Такси")
    for _ in range(2):
        entry(today, -25900, "Кофе у дома", "Кафе")
    entry(today, -654321, "<img src=x>", "Обучение")
    resize(390)
    page.click("nav [data-act=home]")
    page.wait_for_selector(".quick [data-act=assistant]")
    act("assistant")
    page.wait_for_selector("dialog .ai-shell")
    shot("assistant")
    read_page(page, ["Вопрос", "Прогноз", "Проверить расходы"])

    def answer(kind):
        page.wait_for_selector(f'dialog [data-kind="{kind}"]')
        assert page.evaluate(
            "document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"
        )

    def question(text, kind):
        fill("question", text)
        submit()
        answer(kind)

    question("Сколько я потратил на обучение?", "summary")
    assert "6 543,21" in page.inner_text("dialog").replace("\xa0", " ")
    assert not page.locator("dialog img").count()
    assert "<img src=x>" in page.inner_text("dialog")
    assert "обучение" not in page.url
    act("aiForecast")
    answer("forecast")
    page.locator("dialog details summary").first.click()
    shot("forecast")
    act("aiEvidence")
    answer("summary")
    act("aiReview")
    answer("review")
    page.wait_for_selector("dialog:has-text('Кофе у дома')")
    assert "Ночная поездка" in page.inner_text("dialog")
    shot("review")
    act("aiChanges")
    answer("changes")
    act("aiGroup")
    page.wait_for_selector("dialog [data-act=aiAllGroups]")
    act("aiAllGroups")
    page.wait_for_selector("dialog [data-act=aiGroup]")
    act("aiShop")
    answer("shop")
    question("Частичный возврат", "help")
    page.wait_for_selector("dialog:has-text('750 ₽')")
    assert "PREVIEW-04.md" in page.inner_text("dialog")
    shot("knowledge")
    question("Дайте ипотеку на Марсе", "unknown")
    assert "750 ₽" not in page.inner_text("dialog")
    for width in (320, 390, 768, 1280):
        resize(width)
        act("aiReview")
        answer("review")
        act("aiForecast")
        answer("forecast")
    act("close")
    act("hide")
    act("assistant")
    question("Сколько я потратил на обучение?", "summary")
    assert "543,21" not in page.inner_text("dialog")
    act("close")
    act("hide")
    act("assistant")
    assert not page.input_value("dialog [name=question]")
    assert not page.locator("dialog [data-kind]").count()
    act("close")
    print(
        "PASS 0.5 · local assistant, evidence, forecast validation, anomaly review, private display, help and keyboard"
    )
