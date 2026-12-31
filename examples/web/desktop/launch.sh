#!/bin/sh
set -eu
python3 -m http.server 8081 --directory "$(dirname "$0")" --bind 127.0.0.1 &
exec "${BROWSER_BIN:-chromium}" --disable-dev-shm-usage --no-first-run --no-default-browser-check --start-maximized \
  --force-dark-mode --force-device-scale-factor="${BROWSER_SCALE:-1}" \
  http://127.0.0.1:8081/report.html http://127.0.0.1:8081/notes.html http://127.0.0.1:8081/inbox.html
