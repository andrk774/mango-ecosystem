"""Generate a synthetic 35-document format corpus. Never replace existing files."""
from datetime import date
from io import BytesIO
from pathlib import Path
import sys

from docx import Document
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches
from reportlab.pdfgen import canvas

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'tests/corpus'


def save(ext, n, data):
    folder = root / ext
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / f'mango-{n:02d}.{ext}').open('xb') as stream:
        stream.write(data.getvalue())


for i in range(1, 11):
    doc = Document()
    doc.add_heading(f'Модель {i} · Mango', level=1)
    doc.add_paragraph('Текст с числом ').add_run(str(i)).bold = True
    if i % 2:
        table = doc.add_table(rows=2, cols=2)
        table.cell(1, 1).text = 'Смета'
    if i % 3 == 0:
        doc.add_page_break()
        doc.add_paragraph('Second page')
    if i > 5:
        doc.sections[0].footer.paragraphs[0].text = 'Mango Docs'
    buf = BytesIO()
    doc.save(buf)
    save('docx', i, buf)
    book = Workbook()
    sheet = book.active
    sheet.title = 'Лист'
    sheet.append(['Позиция', 'Сумма', 'Дата'])
    for row in range(i):
        sheet.append([f'Item {row}', row * 0.2, date(2026, i, row + 1)])
    if i % 2:
        sheet['D2'] = f'=SUM(B2:B{i+1})'
    if i % 3 == 0:
        book.create_sheet('Итоги')['A1'] = 'Проверено'
    if i > 5:
        sheet.freeze_panes = 'B2'
    buf = BytesIO()
    book.save(buf)
    save('xlsx', i, buf)
    slides = Presentation()
    for page in range(1 + i % 4):
        slide = slides.slides.add_slide(slides.slide_layouts[5])
        slide.shapes.title.text = f'Проект {i} · {page+1}'
        if i % 2:
            slide.shapes.add_table(2, 3, Inches(1), Inches(2), Inches(5), Inches(1))
        else:
            slide.shapes.add_textbox(Inches(1), Inches(2), Inches(5), Inches(1)).text = 'Page content'
    buf = BytesIO()
    slides.save(buf)
    save('pptx', i, buf)
    if i <= 5:
        buf = BytesIO()
        pdf = canvas.Canvas(buf, invariant=1, pageCompression=i%2)
        for page in range(i):
            pdf.drawString(40, 750, f'Mango Docs {i} / {page+1}')
            pdf.rect(40, 700, 200, 25)
            pdf.showPage()
        pdf.save()
        save('pdf', i, buf)
