#!/usr/bin/env python3
"""
Splits Fredoka (SIL OFL 1.1, @fontsource-variable/fredoka, latin, weights 300-700) into two files
for apps/web/src/fonts/ (docs/perf/loading.md):

- fredoka-core.woff2: printable ASCII and the punctuation our copy uses. Preloaded by the layout,
  so it is the only font on the first-load path (about 19 kB instead of 30 kB).
- fredoka-rest.woff2: the rest of the latin set (accented letters, currency, quotes). Declared with
  a unicode-range, so the browser fetches it only when a page shows one of those characters (a file
  name with an accent, say).

The names table (copyright, licence) is kept. Re-run after a Fredoka upgrade, then check that
src/lib/perf/fonts.test.ts still passes:

    pip install fonttools brotli   # MIT / MIT; dev-time only, not shipped
    python3 apps/web/scripts/fonts/subset-fredoka.py
"""
import os
from fontTools import subset
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.normpath(os.path.join(HERE, "..", ".."))
SRC = os.path.join(WEB, "node_modules", "@fontsource-variable", "fredoka", "files", "fredoka-latin-wght-normal.woff2")
OUT = os.path.join(WEB, "src", "fonts")

# Keep in step with CORE_RANGE in src/lib/perf/fonts.ts.
CORE = [*range(0x20, 0x7F), 0xA0, 0xA9, 0xB0, 0xB7, 0xD7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x203A, 0x2212]


def write(unicodes, name):
    font = TTFont(SRC)
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.name_languages = ["*"]
    opts.name_legacy = True
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=unicodes)
    sub.subset(font)
    path = os.path.join(OUT, name)
    font.flavor = "woff2"
    font.save(path)
    print(f"{name}: {os.path.getsize(path)} bytes, {len(unicodes)} code points")


cmap = sorted(TTFont(SRC).getBestCmap())
core = [c for c in CORE if c in cmap]
rest = [c for c in cmap if c not in set(core) and c > 0x7E]
write(core, "fredoka-core.woff2")
write(rest, "fredoka-rest.woff2")
print("rest unicode-range:", ",".join(f"U+{c:04X}" for c in rest))
