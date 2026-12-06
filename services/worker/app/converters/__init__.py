"""One converter per tool. A new server tool is one more entry here."""

from .base import Converter, is_pdf
from .html import HtmlToPdf
from .word import WordToPdf

CONVERTERS: dict[str, Converter] = {
    "word-to-pdf": WordToPdf(),
    "html-to-pdf": HtmlToPdf(),
}

__all__ = ["CONVERTERS", "Converter", "is_pdf"]
