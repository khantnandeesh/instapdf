"""The failures a job can end with, and their words."""

# Shown to the visitor as they are. The words are the spec's (docs/specs/f14-word-to-pdf.md §1).
MESSAGES = {
    "unreadable": "This file couldn't be read as a document. Check that it opens in Word, then try again.",
    "password": "This document is password-protected. Remove the password in Word, then try again.",
    "timeout": "This document took too long to convert. Try a smaller file.",
    "internal": "The conversion failed on our side and your file was deleted. Please try again.",
}


class ConversionError(Exception):
    """The job ends as `failed` with MESSAGES[code]; it is never retried."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code
