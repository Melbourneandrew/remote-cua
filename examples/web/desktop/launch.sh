#!/bin/sh
set -eu
python3 -m http.server 8081 --directory /opt/web --bind 127.0.0.1 &
exec chromium --no-first-run --no-default-browser-check --start-maximized \
  --force-dark-mode \
  http://127.0.0.1:8081/report.html http://127.0.0.1:8081/notes.html
