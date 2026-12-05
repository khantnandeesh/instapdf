"""The interface every converter implements."""

from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Protocol


class Converter(Protocol):
    extensions: frozenset[str]  # accepted input extensions, lower case, no dot
    output_extension: str
    content_type: str
    # A converter may set `messages`: its own words for a failure code, in place of errors.MESSAGES.

    def convert(self, src: Path, workdir: Path, check: Callable[[], None], options: Mapping[str, object]) -> Path:
        """Turn `src` into the output file somewhere under `workdir` and return its path.

        `options` is the job's own, as the visitor sent them: a converter takes the
        values it knows and its default for anything else.

        `workdir` is empty apart from `src` and is removed by the caller. Call
        `check()` about every 2 s of work: it raises when the job must stop.
        Raise ConversionError for a file that cannot be converted.
        """
        ...
