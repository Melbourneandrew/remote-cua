#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
docker build -t remote-cua-eval experiments/desktop
docker run -d --rm --name rcua-live -p 127.0.0.1:8743:8080 remote-cua-eval
trap 'docker stop rcua-live >/dev/null' EXIT
app=examples/live/desktop.py
if [ "${LIVE_FIXTURE:-0}" = 1 ]; then app=experiments/desktop/input-fixture.py; fi
docker cp "$app" rcua-live:/tmp/desktop.py
for i in $(seq 1 40); do
  if docker exec rcua-live screen-relay status 2>/dev/null | grep -q ready; then break; fi
  sleep 1
done
docker exec -d -e DISPLAY=:0 -e XAUTHORITY=/home/node/.local/state/screen-relay/default/Xauthority rcua-live python3 /tmp/desktop.py
pnpm live
