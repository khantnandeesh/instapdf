"""The interface every converter implements."""

from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Protocol


PDF_START = b"%PDF-"


def is_pdf(path: Path) -> bool:
    """Does the file at `path` exist and begin as a PDF does? The one check every converter and caller makes of a result."""
    try:
        with path.open("rb") as handle:
            return handle.read(len(PDF_START)) == PDF_START
    except OSError:
        return False


class Converter(Protocol):
    extensions: frozenset[str]  # accepted input extensions, lower case, no dot
    output_extension: str
    content_type: str
    # A converter may set `messages`: its own words for a failure code, in place of errors.MESSAGES.
    # The smallest input it takes, ours: converted once when the container starts (app/warmup.py), so the
    # first real job does not pay for the toolchain's first start. Never a visitor's bytes.
    sample: bytes

    def convert(self, src: Path, workdir: Path, check: Callable[[], None], options: Mapping[str, object]) -> Path:
        """Turn `src` into the output file somewhere under `workdir` and return its path.

        `options` is the job's own, as the visitor sent them: a converter takes the
        values it knows and its default for anything else.

        `workdir` is empty apart from `src` and is removed by the caller. Call
        `check()` about every 2 s of work: it raises when the job must stop.
        Raise ConversionError for a file that cannot be converted.
        """
        ...

    # A converter that also takes a web address has `convert_address(address, workdir, check, options, begun)`
    # and `address_messages`, its words for the codes such a job can fail with (see HtmlToPdf).
