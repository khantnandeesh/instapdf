"""One converter per tool. A new server tool is one more entry here."""

from .base import Converter
from .word import WordToPdf

CONVERTERS: dict[str, Converter] = {
    "word-to-pdf": WordToPdf(),
}

__all__ = ["CONVERTERS", "Converter"]
