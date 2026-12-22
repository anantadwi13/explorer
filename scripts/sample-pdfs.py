#!/usr/bin/env python3
"""Regenerate testdata/pdf/. All content is made here; nothing is third-party.

    uv run --with reportlab scripts/sample-pdfs.py
"""
import os
import zlib

from reportlab.lib.pagesizes import A4, A5, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen import canvas

OUT = os.path.join(os.path.dirname(__file__), "..", "testdata", "pdf")


def new(name, **kw):
    os.makedirs(OUT, exist_ok=True)
    # invariant: the same bytes on every run.
    return canvas.Canvas(os.path.join(OUT, name), invariant=1, **kw)


def gradient():
    from PIL import Image

    img = Image.new("RGB", (240, 120))
    img.putdata([(x, y * 2, 160) for y in range(120) for x in range(240)])
    return ImageReader(img)


def text_page(c, size, title, number):
    w, h = size
    c.setPageSize(size)
    c.setFont("Helvetica-Bold", 22)
    c.drawString(48, h - 72, f"{title}: page {number}")
    c.setFont("Times-Roman", 11)
    for i in range(int((h - 370) / 16)):
        c.drawString(48, h - 104 - i * 16, f"Line {i + 1}. The quick brown fox jumps over the lazy dog. 0123456789")


c = new("sample.pdf", pagesize=A4)
for n in range(1, 4):
    text_page(c, A4, "Sample document", n)
    c.drawImage(gradient(), 48, 64, width=360, height=180)
    c.showPage()
c.save()

c = new("mixed-pages.pdf")
for n, size in enumerate([A4, landscape(A4), A5, landscape(A5)], 1):
    text_page(c, size, "Mixed page sizes", n)
    c.showPage()
c.save()

# CID fonts are referenced, not embedded, so the viewer needs its character maps.
c = new("non-latin.pdf", pagesize=A4)
for font, text in [
    ("HeiseiMin-W3", "日本語のテキストです。"),
    ("STSong-Light", "这是一个中文示例。"),
    ("HYSMyeongJo-Medium", "한국어 예시 문장입니다."),
]:
    pdfmetrics.registerFont(UnicodeCIDFont(font))
    c.setFont("Helvetica", 14)
    c.drawString(48, 780, font)
    c.setFont(font, 24)
    c.drawString(48, 730, text)
    c.showPage()
c.save()

c = new("long.pdf", pagesize=A5)
for n in range(1, 201):
    text_page(c, A5, "Long document", n)
    c.showPage()
c.save()

c = new("password.pdf", pagesize=A4, encrypt="secret")
text_page(c, A4, "Protected (password: secret)", 1)
c.showPage()
c.save()

with open(os.path.join(OUT, "damaged.pdf"), "wb") as f:
    f.write(b"%PDF-1.7\n" + zlib.compress(b"not a pdf") + b"\n")
