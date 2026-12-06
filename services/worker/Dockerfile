# InstaPDF worker: FastAPI + LibreOffice Writer (headless build, no GUI, no Java) + headless Chromium.
# Build context: this directory.   docker build -t instapdf-worker services/worker
# A second image comes from the same file: the renderer.   docker build --target render -t instapdf-render services/worker
# The base is pinned by digest, so a rebuild changes it only when this line is changed on purpose.
# Security updates still arrive: every build upgrades the Debian packages, LibreOffice among them,
# and the deploy workflow rebuilds the image at least once a week (deploy-staging.yml).
FROM mirror.gcr.io/library/python:3.12-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS base

# Our stand-in for JBIG-KIT (GPL), compiled and linked by clang and lld (Apache-2.0 with the
# LLVM exception) in a stage that is thrown away: see stubs/jbig.c. `-nostdlib` keeps everything
# but our ten functions out of the library. Debian's clang package brings GNU binutils along;
# none of it is run and none of it reaches the image.
FROM base AS stubs
RUN apt-get update && apt-get install -y --no-install-recommends clang lld
COPY stubs/jbig.c /src/jbig.c
RUN clang -O2 -Wall -Wextra -Werror -fPIC -shared -nostdlib -fuse-ld=lld -Wl,-soname,libjbig.so.0 -o /libjbig.so.0 /src/jbig.c

# The renderer (docs/specs/f14-html-to-pdf.md §3.2): the second image from this code base, for the
# one service that loads pages from the web and runs their scripts.   docker build --target render ...
# It holds Chromium's headless shell, the same fonts, and Python with no package installed: no
# LibreOffice, no Google library, no web framework (app/render.py is standard library only).
# The GPL libraries the base image carries go as below (GNU readline, gdbm and Python's modules for
# them). Chromium alone brings no Poppler, no GnuPG and no JBIG-KIT, so no stand-in is needed here;
# the build fails if one of them, LibreOffice or a Python package gets in.
FROM base AS render
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends \
      chromium-headless-shell \
      fontconfig \
      fonts-crosextra-carlito \
      fonts-crosextra-caladea \
      fonts-liberation2 \
      fonts-noto-core \
      fonts-noto-cjk \
      fonts-dejavu-core \
      tini \
 && dpkg --purge --force-depends \
      $(dpkg-query -W -f='${Package}\n' 'libpoppler*' 'gnupg*' gpg gpg-agent gpgsm gpgconf dirmngr 'pinentry*' \
          'libjbig0*' 'libreadline8*' readline-common 'libgdbm6*') \
 && rm -f /usr/local/lib/python3.12/lib-dynload/readline.*.so /usr/local/lib/python3.12/lib-dynload/_gdbm.*.so \
      /usr/local/lib/python3.12/lib-dynload/_dbm.*.so \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/* /var/log/apt /var/log/dpkg.log \
 && fc-cache -f
RUN [ -z "$(ls /usr/lib/x86_64-linux-gnu/libpoppler* /usr/lib/x86_64-linux-gnu/libreadline* /usr/lib/x86_64-linux-gnu/libgdbm* /usr/lib/x86_64-linux-gnu/libjbig* 2>/dev/null)" ] \
 && ! dpkg-query -W -f='${Package} ${Status}\n' 'libjbig*' 'libpoppler*' 'libreadline*' 'libgdbm*' 'gnupg*' gpg 'libreoffice*' 2>/dev/null | grep -q ' installed' \
 && ! command -v soffice \
 && ldconfig \
 && chromium-headless-shell --version

WORKDIR /srv
COPY app ./app
# No `pip install` in this stage, and the check that it stays so: neither the Google clients nor the
# worker's web framework can be imported here.
RUN python -m compileall -q app \
 && ! python -c "import google.auth" 2>/dev/null \
 && ! python -c "import google.cloud" 2>/dev/null \
 && ! python -c "import fastapi" 2>/dev/null \
 && python -c "import app.render" \
 && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin render

USER 10001
ENV PORT=8080 PYTHONUNBUFFERED=1
EXPOSE 8080
# tini collects what a killed Chromium leaves behind, for the seconds this container lives.
ENTRYPOINT ["/usr/bin/tini", "--"]
# One process, one job, and then it ends (Cloud Run starts a fresh container for the next).
CMD ["python", "-m", "app.render"]

# The worker: the default target (the last stage), so `docker build services/worker` builds it as before.
FROM base

# LibreOffice Writer only, and the fonts the spec names: metric-compatible faces
# for Calibri (Carlito), Cambria (Caladea), Arial / Times New Roman / Courier New
# (Liberation), Noto for other scripts (Noto CJK for Chinese, Japanese and Korean),
# DejaVu as the last fallback.
# Font licences: OFL-1.1 (Carlito, Caladea, Liberation 2, Noto), Bitstream Vera
# (DejaVu). /usr/share/doc/*/copyright stays in the image.
#
# Chromium's headless shell (BSD-3-Clause, with permissive and LGPL parts) prints HTML to PDF:
# the print-only build, with no browser window code. It draws with the same fonts.
#
# Then out go the GPL parts Debian's LibreOffice pulls in and a conversion never
# uses (charter rule 3): Poppler with the PDF import that links it, and GnuPG
# (document signing). The toolbar icon sets go too: nothing is ever drawn.
# Three GPL libraries go as well: JBIG-KIT (libtiff links it; our stand-in is copied in
# below), and GNU readline and gdbm with the two Python modules that load them (the
# interactive prompt's line editing and `dbm.gnu`), which the base image carries. Python's
# `dbm.ndbm` module goes too, so that no code of ours can load Berkeley DB (see the README).
# What stays under the GPL is Debian's own base system (the shell, coreutils, dpkg and the
# like) and three small helper programs LibreOffice's packages bring (ucf, sensible-utils,
# procps): separate programs that nothing of ours links to.
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui \
      chromium-headless-shell \
      fonts-crosextra-carlito \
      fonts-crosextra-caladea \
      fonts-liberation2 \
      fonts-noto-core \
      fonts-noto-cjk \
      fonts-dejavu-core \
      tini \
 && dpkg --purge --force-depends \
      $(dpkg-query -W -f='${Package}\n' 'libpoppler*' 'gnupg*' gpg gpg-agent gpgsm gpgconf dirmngr 'pinentry*' \
          'libjbig0*' 'libreadline8*' readline-common 'libgdbm6*') \
 && rm -f /usr/local/lib/python3.12/lib-dynload/readline.*.so /usr/local/lib/python3.12/lib-dynload/_gdbm.*.so \
      /usr/local/lib/python3.12/lib-dynload/_dbm.*.so \
 && rm -rf /usr/lib/libreoffice/program/xpdfimport /usr/lib/libreoffice/program/libpdfimportlo.so \
      /usr/share/libreoffice/share/config/images_*.zip \
      /var/lib/apt/lists/* /var/cache/apt/archives/* /var/log/apt /var/log/dpkg.log \
 && fc-cache -f
COPY --from=stubs /libjbig.so.0 /usr/lib/x86_64-linux-gnu/libjbig.so.0
# The GPL libraries are gone (a later package that brings one back fails the build here), and
# both programs still start.
RUN [ -z "$(ls /usr/lib/x86_64-linux-gnu/libpoppler* /usr/lib/x86_64-linux-gnu/libreadline* /usr/lib/x86_64-linux-gnu/libgdbm* 2>/dev/null)" ] \
 && ! dpkg-query -W -f='${Package} ${Status}\n' 'libjbig*' 'libpoppler*' 'libreadline*' 'libgdbm*' 'gnupg*' gpg 2>/dev/null | grep -q ' installed' \
 && ldconfig \
 && soffice --version \
 && chromium-headless-shell --version

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore -r requirements.txt
COPY app ./app
RUN python -m compileall -q app \
 && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin worker

USER 10001
ENV PORT=8080 PYTHONUNBUFFERED=1
EXPOSE 8080
# tini (MIT) is the first process: it collects what a killed LibreOffice or Chromium leaves
# behind (`soffice.bin` and Chromium's helper processes outlive their launcher for a moment),
# which Python as the first process would never do.
ENTRYPOINT ["/usr/bin/tini", "--"]
# One process, one job at a time (Cloud Run concurrency is 1). Jobs work under /tmp only.
CMD ["python", "-m", "app"]
