"""Builds the reportlab fixtures for PDF to Word (spec F14; key-check defects D1 to D3). Made-up content only.

reportlab writes a PDF the way many generators do and LibreOffice (which printed the other
fixtures) does not: a list's marker as a piece of text of its own beside its item, a numbered
item's number in another font with no dot, a table as text set at tab places with no rules, and a
JPEG wrapped in a second filter ([/ASCII85Decode /DCTDecode]).

Needs reportlab (BSD) and Pillow (MIT-CMU), both permissive. The outputs are committed, so CI does
not run this.

    python3 apps/web/src/lib/office/fixtures/reportlab/generate.py
"""
import io
import os
import random

from PIL import Image
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Image as Picture
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = A4


def photo() -> bytes:
    """A small JPEG of our own: a colour ramp."""
    img = Image.new("RGB", (48, 32))
    img.putdata([(5 * x, 7 * y, 120 + x) for y in range(32) for x in range(48)])
    out = io.BytesIO()
    img.save(out, "JPEG", quality=70)
    return out.getvalue()


def marked_list() -> None:
    body = ParagraphStyle("body", fontName="Times-Roman", fontSize=11, leading=15, spaceAfter=6)
    head = ParagraphStyle("head", fontName="Helvetica-Bold", fontSize=14, leading=18, spaceBefore=10, spaceAfter=6)
    item = ParagraphStyle("item", parent=body, leftIndent=18, bulletIndent=0, bulletFontName="Helvetica", bulletFontSize=11)
    story = [
        Paragraph("Decisions asked of the board", head),
        Paragraph("Approve the capital plan for 2026.", item, bulletText="\u2022"),
        Paragraph("Agree the new tariff bands from 1 July.", item, bulletText="\u2022"),
        Paragraph("Note the audit report and its three recommendations, which the management accepts in full and will carry out before the end of the second quarter.", item, bulletText="\u2022"),
        Paragraph("Next steps", head),
        Paragraph("Publish the review.", item, bulletText="1"),
        Paragraph("Open the consultation on tariffs.", item, bulletText="2"),
        Paragraph("Report back in September.", item, bulletText="3"),
        Paragraph("Notes", head),
        Paragraph("3 people spoke against the plan at the hearing.", body),
        Paragraph("2024 was the driest year on record in the eastern districts.", body),
        Spacer(1, 6),
        Picture(io.BytesIO(photo()), width=96, height=64),
    ]
    SimpleDocTemplate(os.path.join(HERE, "marked-list.pdf"), pagesize=A4, leftMargin=72, rightMargin=72, topMargin=72, bottomMargin=72, invariant=1, title="Marked list").build(story)


def running_table() -> None:
    """A statement over three full pages: six columns set at tab places, no rules, the header row said again on each page."""
    rng = random.Random(14)
    c = canvas.Canvas(os.path.join(HERE, "running-table.pdf"), pagesize=A4, invariant=1)
    c.setTitle("Running table")
    kinds = ["Rent", "Card payment", "Salary", "Transfer in", "Standing order", "Utility bill", "Cash machine"]
    balance = 152340.75
    day = 0
    per_page = 38
    for page in range(3):
        c.setFont("Helvetica-Bold", 14)
        c.drawString(56.7, H - 56.7, "Account statement")
        c.setFont("Helvetica", 9)
        c.drawRightString(W - 56.7, H - 56.7, "Page %d of 3" % (page + 1))
        c.drawString(56.7, H - 73.7, "Account 004512889917   1 January to 31 March 2026")
        y = H - 107.7
        c.setFont("Helvetica-Bold", 9)
        c.drawString(56.7, y, "Date")
        c.drawString(127.6, y, "Reference")
        c.drawString(226.8, y, "Details")
        c.drawRightString(425.2, y, "Withdrawal")
        c.drawRightString(481.9, y, "Deposit")
        c.drawRightString(538.6, y, "Balance")
        c.setFont("Helvetica", 9)
        for _ in range(per_page):
            y -= 17
            day += rng.choice([0, 0, 1, 1])
            out = rng.random() < 0.6
            amount = round(rng.uniform(40, 4800 if out else 9600), 2)
            balance += -amount if out else amount
            c.drawString(56.7, y, "%02d/%02d/2026" % (1 + day % 28, 1 + day // 28))
            c.drawString(127.6, y, "%012d" % rng.randrange(10**11))
            c.drawString(226.8, y, rng.choice(kinds))
            c.drawRightString(425.2 if out else 481.9, y, "{:,.2f}".format(amount))
            c.drawRightString(538.6, y, "{:,.2f}".format(balance))
        c.showPage()
    c.save()


if __name__ == "__main__":
    marked_list()
    running_table()
