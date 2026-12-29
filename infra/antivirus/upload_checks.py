"""Read local regression results. Never contact a scanner or open a user file."""
import argparse
from datetime import date, datetime, timezone
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

SOCIAL = "socialnet/internal/httpapi"
CLOUD = "github.com/andrk774/cloudbox/internal/"
STORAGE = "com.mango.backend.storage.AttachmentIntegrityTest"
ROUTES = []


def add(service, name, scanner, package="", test="", level=""):
    ROUTES.append((service, name, scanner, package, test, level))


for entry in ("documents", "media", "videos", "stories/video", "video-messages",
              "voice", "tracks", "routes"):
    add("SocialNet", entry, "ClamAV", SOCIAL, "TestScanRoutesBeforePublishing",
        "HTTP · отказ и приём" if entry == "documents" else "HTTP · отказ")
for entry in ("tracks/{tid}/cover", "call-rooms/{rid}/recordings/{recording}",
              "resumable-videos/{upload}/complete", "ai/generate", "ai/extract",
              "forms/submissions", "admin/android-releases/{channel}/draft"):
    add("SocialNet", entry, "ClamAV")

add("Messenger", "attachments/{id}/content", "ClamAV", STORAGE,
    "harmlessControlMarkerNeverReplacesTheCleanObject", "Хранилище · приём и отказ")
for entry in ("users/me/avatar", "stickers", "stories", "gifts/generate"):
    add("Messenger", entry, "ClamAV")

add("CloudBox", "Запись файла", "ClamAV", CLOUD + "api",
    "TestPrivatePublicLinkPostgres", "Файловый сервис · отказ и проверка чтения")
for entry in ("Дозагрузка", "WebDAV", "Forms", "Документы", "Запись по ID",
              "Гостевая загрузка"):
    add("CloudBox", entry, "ClamAV")
for entry, test in (
    ("Письмо с вложением", "TestSendScansAllAttachmentsBeforeSMTP"),
    ("Получение вложения", "TestIncomingAttachmentScanBeforeRelease"),
    ("HTML и картинки в письмах", "TestMessageScansHTMLAndInlineImagesBeforeRelease"),
):
    add("CloudBox", entry, "ClamAV", CLOUD + "mail", test, "Почта · проверка до передачи")


def go_results(lines):
    """Read complete non-cached go test -count=1 -v output by package."""
    runs, passed, done = set(), set(), set()
    for line in lines:
        line = line.rstrip()
        if match := re.fullmatch(r"=== RUN\s+(Test\w+)", line):
            name = match[1]
            if name in runs:
                raise ValueError("Повтор теста в пакете")
            runs.add(name)
        elif match := re.fullmatch(r"--- PASS: (Test\w+) \([\d.]+s\)", line):
            passed.add(match[1])
        elif line.startswith(("FAIL", "--- FAIL:", "panic:")) or "(cached)" in line:
            raise ValueError("Ошибочный или кэшированный прогон")
        elif match := re.fullmatch(r"ok\s+(\S+)\s+[\d.]+s(?:\s+\[.*\])?", line):
            for test in passed & runs:
                done.add((match[1], test))
            runs.clear()
            passed.clear()
    if passed or runs:
        raise ValueError("Незавершённый прогон")
    return done


def junit_results(raw):
    """Only exact, successful methods from a local Gradle JUnit XML report."""
    if len(raw) > 8_000_000 or "<!" in raw.replace("<![CDATA[", ""):
        raise ValueError("Ожидался стандартный отчёт Gradle без DTD")
    root = ET.fromstring(raw)
    cases = root.findall("testcase")
    if (root.tag != "testsuite" or int(root.get("tests", -1)) != len(cases)
            or int(root.get("failures", -1)) or int(root.get("errors", -1))
            or root.find(".//failure") is not None or root.find(".//error") is not None):
        raise ValueError("Неуспешный или неполный отчёт")
    return {(c.get("classname"), c.get("name", "").removesuffix("()"))
            for c in cases if c.find("skipped") is None and
            c.get("status", "run") in ("run", "passed")}


def report(done, day):
    rows = []
    for app, route, engine, package, test, scope in ROUTES:
        matched = bool(test and (package, test) in done)
        rows.append({"app": app, "route": route, "engine": engine,
                     "tested": day.isoformat() if matched else None,
                     "scope": scope if matched else None, "test": test or None})
    return rows


def markdown(rows):
    lines = ["# Карта проверки загрузок",
             "", "Дата относится только к указанному тесту с имитацией ClamAV. "
             "Прочерк означает, что в переданных результатах нет подходящего теста. "
             "Работа сканера на сервере и полнота списка требуют отдельной проверки.",
             "", "| Продукт | Точка входа | Сканер | Дата UTC | Что проверено | Тест |",
             "|---|---|---|---|---|---|"]
    for row in rows:
        lines.append("| " + " | ".join(v or "—" for v in row.values()) + " |")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--day", required=True, type=date.fromisoformat, help="UTC YYYY-MM-DD")
    parser.add_argument("--go", type=Path, action="append", default=[])
    parser.add_argument("--junit", type=Path, action="append", default=[])
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--require-all", action="store_true", help="Exit 1 for any missing result")
    args = parser.parse_args()
    if not (args.go or args.junit) or args.day > datetime.now(timezone.utc).date():
        parser.error("Нужны отчёты за одну прошедшую или текущую дату UTC")
    done = set()
    try:
        for path in args.go:
            with path.open(encoding="utf-8") as source:
                done.update(go_results(source))
        for path in args.junit:
            done.update(junit_results(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, ET.ParseError):
        parser.error("Не удалось проверить результаты. Передайте полный успешный прогон.")
    rows = report(done, args.day)
    if not any(r["tested"] for r in rows):
        parser.error("Нет совпадений с картой проверок")
    print(json.dumps(rows, ensure_ascii=False, indent=2) if args.json else markdown(rows))
    if args.require_all and not all(r["tested"] for r in rows):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
