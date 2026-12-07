#!/bin/sh
# What both images of services/worker install and take out again, in one layer: run by the Dockerfile's
# `render` stage and by the worker's, so the fonts a page is drawn with and the GPL parts that must go
# are written once.   Usage: packages.sh [package...]   (what this image needs besides)
#
# In: Chromium's headless shell (BSD-3-Clause, with permissive and LGPL parts), the print-only build
# with no browser window code; tini (MIT); and the fonts the spec names: metric-compatible faces for
# Calibri (Carlito), Cambria (Caladea), Arial / Times New Roman / Courier New (Liberation), Noto for
# other scripts (Noto CJK for Chinese, Japanese and Korean), DejaVu as the last fallback. Font
# licences: OFL-1.1 (Carlito, Caladea, Liberation 2, Noto), Bitstream Vera (DejaVu).
# /usr/share/doc/*/copyright stays in the image.
#
# Out (charter rule 3): the GPL parts Debian's LibreOffice pulls in and a conversion never uses,
# Poppler with the PDF import that links it, and GnuPG (document signing); JBIG-KIT (libtiff links
# it: the worker copies our stand-in in afterwards, and Chromium alone never brings it); GNU readline
# and gdbm with the two Python modules that load them (the interactive prompt's line editing and
# `dbm.gnu`), which the base image carries; and Python's `dbm.ndbm`, so that no code of ours can load
# Berkeley DB (see the README). LibreOffice's toolbar icon sets go too: nothing is ever drawn. Where
# there is no LibreOffice (the renderer) those lines find nothing to remove.
# What stays under the GPL is Debian's own base system (the shell, coreutils, dpkg and the like) and,
# in the worker, three small helper programs LibreOffice's packages bring (ucf, sensible-utils,
# procps): separate programs that nothing of ours links to.
set -eu

apt-get update
apt-get upgrade -y
apt-get install -y --no-install-recommends "$@" \
  chromium-headless-shell \
  fontconfig \
  fonts-crosextra-carlito \
  fonts-crosextra-caladea \
  fonts-liberation2 \
  fonts-noto-core \
  fonts-noto-cjk \
  fonts-dejavu-core \
  tini

# shellcheck disable=SC2046 # one package name per word is what is wanted
dpkg --purge --force-depends \
  $(dpkg-query -W -f='${Package}\n' 'libpoppler*' 'gnupg*' gpg gpg-agent gpgsm gpgconf dirmngr 'pinentry*' \
      'libjbig0*' 'libreadline8*' readline-common 'libgdbm6*')
rm -f /usr/local/lib/python3.12/lib-dynload/readline.*.so /usr/local/lib/python3.12/lib-dynload/_gdbm.*.so \
  /usr/local/lib/python3.12/lib-dynload/_dbm.*.so
rm -rf /usr/lib/libreoffice/program/xpdfimport /usr/lib/libreoffice/program/libpdfimportlo.so \
  /usr/share/libreoffice/share/config/images_*.zip \
  /var/lib/apt/lists/* /var/cache/apt/archives/* /var/log/apt /var/log/dpkg.log
fc-cache -f

# No file is set-user-ID or set-group-ID (Debian's base brings eleven: su, mount, passwd and the like): nothing
# of ours uses one, and the user a stranger's document or page is opened as can then never become another.
# Each stage of the Dockerfile checks that none is left.
find / -xdev -type f -perm /6000 -exec chmod a-s {} +
