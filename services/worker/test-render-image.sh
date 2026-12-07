#!/bin/sh
# The renderer's tests, run inside the render image: on the browser that will meet the web (Debian's
# Chromium headless shell), as the image's users (the server root, Chromium the unprivileged one), with
# a read-only file system and only /tmp writable. The same tests run on the developer's or the runner's
# own browser with plain pytest; a few things a full browser does differently, and what only root can
# show (that Chromium is another user than the server), are skipped there (tests/conftest.py,
# `needs_headless_shell` and `needs_root`) and run, never skipped, here.
#
# The image holds no Python package, so pytest and the two PDF readers the tests use come from outside:
# the site-packages of a Python 3.12 that has requirements-dev.txt installed is mounted read-only.
# Nothing is installed into the image and nothing in it is changed.
#
# The container keeps Docker's default network, because the WebRTC controls need an interface to
# gather from (without one they skip). The tests themselves reach nothing outside: every site is on a
# loopback address, names come from a table, and the door's rule is handed in.
#
# Usage: services/worker/test-render-image.sh [image-tag] [site-packages]     (build the image first: smoke-render.sh)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
image=${1:-instapdf-render:smoke}
packages=${2:-$(python3 -c 'import site; print(site.getsitepackages()[0])')}
[ -d "$packages/pytest" ] || { echo "test-render-image: no pytest in $packages (pip install -r requirements-dev.txt first)" >&2; exit 1; }

# No test may skip here: this run is the only one for the tests a full browser or a user without root
# cannot run, so a skip would be a check that nobody made. `-rs` names each one, and any is a failure.
said=$(mktemp)
trap 'rm -f "$said"' EXIT
# The renderer's three files, and every test file that marks a test as needing root or the headless shell
# (found by the mark, so a new one cannot be left out of the only run where it does not skip).
files=$(cd "$here" && { echo tests/test_door.py; echo tests/test_render.py; echo tests/test_render_service.py; grep -lE 'needs_(root|headless_shell)' tests/test_*.py; } | sort -u)
# RENDER_CONTAINER is emptied: the image's mark lets its server kill everything in the container as it ends
# (app/render.py, `end_everything`), and pytest is not that server. smoke-render.sh runs the real one.
status=0
# shellcheck disable=SC2086 # one file name per word is what is wanted
docker run --rm --read-only --tmpfs /tmp:exec \
  -v "$here":/w:ro -v "$packages":/sp:ro \
  -e PYTHONPATH=/sp -e PYTHONDONTWRITEBYTECODE=1 -e HOME=/tmp -e CHROMIUM_BIN=chromium-headless-shell -e RENDER_CONTAINER= \
  -w /w "$image" \
  python -m pytest -q -p no:cacheprovider --basetemp=/tmp/pytest -rs \
    $files > "$said" 2>&1 || status=$?
cat "$said"
[ "$status" = 0 ] || { echo "test-render-image: the tests failed" >&2; exit "$status"; }
# The last line is pytest's count: "N passed, M skipped in ..." when any test skipped.
if tail -n 1 "$said" | grep -Eq '(^|[ ,])[0-9]+ skipped'; then
  echo "test-render-image: a test was skipped in the image, where none may be (named above)" >&2
  exit 1
fi
tail -n 1 "$said" | grep -Eq '(^|[ ,])[0-9]+ passed' || { echo "test-render-image: no count of passed tests in the output" >&2; exit 1; }
