"""Build a portable searchable manual with markdown-it-py 4.x."""

from pathlib import Path
import re
from markdown_it import MarkdownIt

root = Path(__file__).resolve().parents[1]
pages = [
    ("README.md", "Обзор"),
    ("docs/studio07.md", "Занятия, профили и обмен"),
    ("docs/STATUS-070.md", "Пункты 301–500"),
    ("docs/engineering07.md", "Электроника 0.7"),
    ("docs/flight07.md", "Полёты 0.7"),
    ("docs/practicum07.md", "Практикум 0.7"),
    ("docs/RELEASE-060.md", "Установка и откат"),
    ("docs/STATUS-060.md", "Статус 300 пунктов"),
    ("docs/acceptance06.md", "Программные испытания"),
    ("docs/engineering06.md", "Электроника 0.6"),
    ("docs/experiments06.md", "Практикум 0.6"),
    ("docs/flight06.md", "Полёты 0.6"),
    ("docs/FPV.md", "Mango FPV"),
    ("docs/FPV-STATUS.md", "Проверка FPV"),
    ("docs/GARAGE.md", "Ангар"),
    ("docs/CONTROLS.md", "Управление"),
    ("docs/ARENA.md", "Гонки"),
    ("docs/DEVICES.md", "Приложения и OLED"),
    ("docs/WORKSHOP.md", "Мастерская"),
    ("docs/STATUS.md", "Проверки"),
    ("docs/IDEAS-RU.md", "300 идей"),
    ("docs/HARDWARE.md", "Подключение"),
    ("mqtt/README.md", "MQTT"),
    ("docs/BUILD.md", "Сборка и тесты"),
    ("docs/NOTICES.md", "Компоненты"),
]
parser = MarkdownIt("commonmark", {"html": False}).enable("table")
nav = "".join(f'<a href="#p{i}">{title}</a>' for i, (_, title) in enumerate(pages))
parts = []
for i, (path, _) in enumerate(pages):
    part = parser.render((root / path).read_text())
    for k, (dest, _) in enumerate(pages):
        links = [dest] + ([Path(dest).name] if dest.startswith("docs/") else [])
        for link in links:
            part = re.sub(
                r'href="' + re.escape(link) + r'(?:#[^"]*)?"', f'href="#p{k}"', part
            )
    parts.append(f'<section id="p{i}">{part}</section>')
style = """
*{box-sizing:border-box}html{scroll-behavior:smooth}body{font:16px/1.6 system-ui,sans-serif;color:#172f3a;margin:0 auto;max-width:920px;padding:0 22px 32px}h1{font-size:2em;line-height:1.16;letter-spacing:-.03em}h2{font-size:1.35em;line-height:1.2;margin-top:2em}section{border-top:4px solid #e79830;margin-top:40px;scroll-margin:20px}a{color:#086356}nav{padding:16px;display:flex;flex-wrap:wrap;gap:14px;align-items:center;background:#142e3e;color:#ffbb53;border-radius:0 0 15px 15px}nav a{font-size:14px;text-decoration:none;color:#fff}img{max-width:100%;height:auto}table{border-collapse:collapse;font-size:14px;display:block;overflow:auto}th{background:#e7f4f0;text-align:left}th,td{border:1px solid #d0dfdf;padding:10px;vertical-align:top;min-width:116px}li{margin-bottom:8px}pre{background:#152d3d;color:#e0fbeb;white-space:pre-wrap;overflow-wrap:anywhere;padding:18px;border-radius:12px;font-size:14px}p,li,td{overflow-wrap:anywhere}p code,li code{font-size:.9em;background:#ecf4f0}body>a{display:block;text-align:right;margin:8px 0}@media print{section{break-before:page}section:first-of-type{break-before:auto}nav,body>a{display:none}pre,tr{break-inside:avoid}h1,h2,h3{break-after:avoid}body{font-size:12px}table,pre{font-size:11px}pre{background:white;color:#132d3d;border:1px solid #bbb}}
"""
html = (
    '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mango Studio · Инструкция</title><style>'
    + style
    + '</style><nav id="menu"><strong>Mango Studio</strong>'
    + nav
    + "</nav>"
    + "".join(x + '<a href="#menu">К содержанию ↑</a>' for x in parts)
    + "</html>"
)
(root / "Guide-RU.html").write_text(html)
