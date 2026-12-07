#!/bin/sh
# AC-1816, AC-1845 and AC-1847: build the worker image, then convert the fixture, an HTML page and one long
# page inside it with no network, a read-only file system and only /tmp writable. Needs docker only.
# Usage: services/worker/smoke.sh [image-tag]     (extra build flags: DOCKER_BUILD_ARGS)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
image=${1:-instapdf-worker:smoke}
out=$(mktemp)
trap 'rm -f "$out"' EXIT

# shellcheck disable=SC2086
docker build ${DOCKER_BUILD_ARGS:-} -f "${DOCKERFILE:-$here/Dockerfile}" -t "$image" "${BUILD_CONTEXT:-$here}"

uid=$(docker run --rm --network none "$image" id -u)
[ "$uid" != 0 ] || { echo "smoke: the container runs as root" >&2; exit 1; }
# As root, so that no folder is closed to the search: a plain user gets "Permission denied" and a non-zero exit.
left=$(docker run --rm --network none --user 0 "$image" find / -xdev -type f -perm /6000)
[ -z "$left" ] || { echo "smoke: a set-user-ID or set-group-ID file is in the image: $left" >&2; exit 1; }

docker run --rm --network none --read-only --tmpfs /tmp \
  -v "$here/tests/fixtures/sample.docx:/fixtures/sample.docx:ro" \
  "$image" python -c '
import shutil, sys, tempfile
from pathlib import Path
from app.converters import CONVERTERS

with tempfile.TemporaryDirectory() as tmp:
    src = Path(tmp) / "input"
    shutil.copyfile("/fixtures/sample.docx", src)
    pdf = CONVERTERS["word-to-pdf"].convert(src, Path(tmp), lambda: None)
    sys.stdout.buffer.write(pdf.read_bytes())
' > "$out"

[ "$(head -c 5 "$out")" = "%PDF-" ] || { echo "smoke: no PDF came out" >&2; exit 1; }
[ "$(wc -c < "$out")" -gt 1000 ] || { echo "smoke: the PDF is too small" >&2; exit 1; }
# HTML to PDF (AC-1845): the same conditions. Loopback is all Chromium needs.
html=$(mktemp)
trap 'rm -f "$out" "$html"' EXIT
docker run --rm --network none --read-only --tmpfs /tmp "$image" python -c '
import sys, tempfile
from pathlib import Path
from app.converters import CONVERTERS

with tempfile.TemporaryDirectory() as tmp:
    src = Path(tmp) / "input"
    src.write_text("<!doctype html><title>smoke</title><h1>Smoke page</h1><p>" + "words " * 400 + "</p>")
    pdf = CONVERTERS["html-to-pdf"].convert(src, Path(tmp), lambda: None, {})
    sys.stdout.buffer.write(pdf.read_bytes())
' > "$html"
[ "$(head -c 5 "$html")" = "%PDF-" ] || { echo "smoke: HTML to PDF made no PDF" >&2; exit 1; }
[ "$(wc -c < "$html")" -gt 1000 ] || { echo "smoke: the PDF from HTML is too small" >&2; exit 1; }
# The default page is A4 (595 x 842 pt): the image's own Chromium took our page rule.
grep -aqE '/MediaBox \[0 0 59[45](\.[0-9]+)? 84[12](\.[0-9]+)?\]' "$html" || { echo "smoke: the PDF from HTML is not A4" >&2; exit 1; }

# One long page (AC-1847), with the image's own headless shell driven over the DevTools pipe: three
# sheets of content and a page break come out as one page, A4 wide and taller than A4.
long=$(mktemp)
trap 'rm -f "$out" "$html" "$long"' EXIT
docker run --rm --network none --read-only --tmpfs /tmp "$image" python -c '
import sys, tempfile
from pathlib import Path
from app.converters import CONVERTERS

with tempfile.TemporaryDirectory() as tmp:
    src = Path(tmp) / "input"
    src.write_text("<!doctype html><title>smoke</title>" + "<p style=\"height:250mm;break-before:page\">Part</p>" * 3)
    pdf = CONVERTERS["html-to-pdf"].convert(src, Path(tmp), lambda: None, {"pages": "long"})
    sys.stdout.buffer.write(pdf.read_bytes())
' > "$long"
[ "$(head -c 5 "$long")" = "%PDF-" ] || { echo "smoke: one long page made no PDF" >&2; exit 1; }
[ "$(grep -aoE '/MediaBox ?\[' "$long" | wc -l)" -eq 1 ] || { echo "smoke: one long page came out as several" >&2; exit 1; }
grep -aqE '/MediaBox ?\[0 0 59[4-6](\.[0-9]+)? 2[0-9]{3}(\.[0-9]+)?\]' "$long" || { echo "smoke: the long page is not A4 wide and three sheets tall" >&2; exit 1; }

# Chinese, Japanese and Korean are drawn with the image's Noto CJK fonts by both converters (a PDF
# names the fonts it embeds; without them LibreOffice drops the text and Chromium draws empty boxes).
cjk=$(mktemp)
trap 'rm -f "$out" "$html" "$long" "$cjk"' EXIT
for tool in word-to-pdf html-to-pdf; do
  docker run --rm --network none --read-only --tmpfs /tmp \
    -v "$here/tests/fixtures/cjk.docx:/fixtures/cjk.docx:ro" \
    "$image" python -c '
import shutil, sys, tempfile
from pathlib import Path
from app.converters import CONVERTERS

tool = sys.argv[1]
with tempfile.TemporaryDirectory() as tmp:
    src = Path(tmp) / "input"
    if tool == "word-to-pdf":
        shutil.copyfile("/fixtures/cjk.docx", src)
    else:
        src.write_text("<!doctype html><meta charset=utf-8><p>中文测试文档</p><p>東京で日本語のテスト</p><p>한국어 시험 문서</p>", encoding="utf-8")
    pdf = CONVERTERS[tool].convert(src, Path(tmp), lambda: None, {})
    sys.stdout.buffer.write(pdf.read_bytes())
' "$tool" > "$cjk"
  grep -aqE '/FontName ?/[A-Z]{6}\+Noto(Sans|Serif)CJK' "$cjk" || { echo "smoke: $tool drew Chinese, Japanese and Korean without the CJK fonts" >&2; exit 1; }
done

echo "smoke: ok ($(wc -c < "$out") bytes of PDF, uid $uid, image $(docker image inspect -f '{{.Size}}' "$image") bytes)"
