#!/bin/sh
set -eu
export GTK_THEME=Adwaita:dark
export MOZ_ENABLE_WAYLAND=0
python3 -m http.server 8081 --directory /opt/web --bind 127.0.0.1 &
firefox-esr --no-remote http://127.0.0.1:8081/report.html http://127.0.0.1:8081/notes.html &
pid=$!
for i in $(seq 1 100); do
  if wmctrl -l | grep -qi 'Firefox'; then
    wmctrl -r Firefox -b add,maximized_vert,maximized_horz
    break
  fi
  sleep .1
done
wait "$pid"
