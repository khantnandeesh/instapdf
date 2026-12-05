# InstaPDF worker: FastAPI + LibreOffice Writer (headless build, no GUI, no Java) + headless Chromium.
# Build context: this directory.   docker build -t instapdf-worker services/worker
# The base is pinned by digest, so a rebuild changes it only when this line is changed on purpose.
# Security updates still arrive: every build upgrades the Debian packages, LibreOffice among them,
# and the deploy workflow rebuilds the image at least once a week (deploy-staging.yml).
FROM mirror.gcr.io/library/python:3.12-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

# LibreOffice Writer only, and the fonts the spec names: metric-compatible faces
# for Calibri (Carlito), Cambria (Caladea), Arial / Times New Roman / Courier New
# (Liberation), Noto for other scripts, DejaVu as the last fallback.
# Font licences: OFL-1.1 (Carlito, Caladea, Liberation 2, Noto), Bitstream Vera
# (DejaVu). /usr/share/doc/*/copyright stays in the image.
#
# Chromium's headless shell (BSD-3-Clause, with permissive and LGPL parts) prints HTML to PDF:
# the print-only build, with no browser window code. It draws with the same fonts.
#
# Then out go the GPL parts Debian's LibreOffice pulls in and a conversion never
# uses (charter rule 3): Poppler with the PDF import that links it, and GnuPG
# (document signing). The toolbar icon sets go too: nothing is ever drawn.
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui \
      chromium-headless-shell \
      fonts-crosextra-carlito \
      fonts-crosextra-caladea \
      fonts-liberation2 \
      fonts-noto-core \
      fonts-dejavu-core \
      tini \
 && dpkg --purge --force-depends \
      $(dpkg-query -W -f='${Package}\n' 'libpoppler*' 'gnupg*' gpg gpg-agent gpgsm gpgconf dirmngr 'pinentry*') \
 && rm -rf /usr/lib/libreoffice/program/xpdfimport /usr/lib/libreoffice/program/libpdfimportlo.so \
      /usr/share/libreoffice/share/config/images_*.zip \
      /var/lib/apt/lists/* /var/cache/apt/archives/* /var/log/apt /var/log/dpkg.log \
 && fc-cache -f \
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
