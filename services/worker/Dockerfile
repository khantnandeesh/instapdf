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
# What is installed and which GPL libraries go is image/packages.sh, the same script the worker runs.
# Chromium alone brings no Poppler, no GnuPG and no JBIG-KIT, so no stand-in is needed here;
# the build fails if one of them, LibreOffice or a Python package gets in.
FROM base AS render
COPY image/packages.sh /tmp/packages.sh
RUN sh /tmp/packages.sh && rm /tmp/packages.sh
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
 && groupadd --system --gid 10001 render \
 && useradd --system --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin render \
 && [ -z "$(find / -xdev -type f -perm /6000)" ]

# No file in this image is set-user-ID or set-group-ID (Debian's base brings eleven: su, mount, passwd and the
# like): the bits are taken off by image/packages.sh, in the worker's image too, and the build fails if one is left, so nothing here turns Chromium's
# user into another. Chromium is also started with no_new_privs (app/proc.py), which says the same to the kernel.
# No `USER` line: the server and the door run as root, so that they can start Chromium as the user made
# above (app/proc.py, `job_user`). A page that takes Chromium over is then a different user from the
# server: it cannot stop it (a stopped server would never end after its one job), trace it or read its
# memory. Root here opens nothing: the service account has no role, the file system is the image's own,
# and the container ends after one job. The worker below keeps running as 10001.
# RENDER_CONTAINER says "this is the render image" to the one thing that must never run anywhere else: the
# kill of everything in the container just before the server's process ends (app/render.py, `end_everything`).
ENV PORT=8080 PYTHONUNBUFFERED=1 RENDER_CONTAINER=1
EXPOSE 8080
# tini collects what a killed Chromium leaves behind, for the seconds this container lives.
ENTRYPOINT ["/usr/bin/tini", "--"]
# One process, one job, and then it ends (Cloud Run starts a fresh container for the next).
CMD ["python", "-m", "app.render"]

# The worker: the default target (the last stage), so `docker build services/worker` builds it as before.
FROM base

# LibreOffice Writer only, beside what both images hold (image/packages.sh: Chromium's headless shell,
# which prints HTML to PDF and draws with the same fonts; the fonts; and the GPL parts taken out again).
COPY image/packages.sh /tmp/packages.sh
RUN sh /tmp/packages.sh libreoffice-writer-nogui && rm /tmp/packages.sh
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
 && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin worker \
 && [ -z "$(find / -xdev -type f -perm /6000)" ]

USER 10001
ENV PORT=8080 PYTHONUNBUFFERED=1
EXPOSE 8080
# tini (MIT) is the first process: it collects what a killed LibreOffice or Chromium leaves
# behind (`soffice.bin` and Chromium's helper processes outlive their launcher for a moment),
# which Python as the first process would never do.
ENTRYPOINT ["/usr/bin/tini", "--"]
# One process, one job at a time (Cloud Run concurrency is 1). Jobs work under /tmp only.
CMD ["python", "-m", "app"]
