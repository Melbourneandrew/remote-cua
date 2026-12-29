# Voice to desktop

Run from the repository root on macOS with Docker, Node 24+, pnpm, FFmpeg and the system say command. Install workspace dependencies first. This fixture opens a real Tk application in an isolated Linux container. It sends synthetic speech to Grok STT through Vercel AI Gateway and synthetic screenshots directly to Cerebras Inkling 2 Small. Both may cost money. Set REMOTE_CUA_FREE_GATEWAY_KEY and CEREBRAS_API_KEY on the host. Never reuse this harness with personal data.

```sh
docker build -t remote-cua-eval experiments/desktop
docker run -d --name rcua-experiment -p 127.0.0.1:8743:8080 remote-cua-eval
docker cp experiments/desktop/report.py rcua-experiment:/tmp/report.py
# Wait for the relay to be ready on the fresh display.
until docker exec rcua-experiment screen-relay status 2>/dev/null | grep -q ready; do sleep 1; done
docker exec -d -e DISPLAY=:0 -e XAUTHORITY=/home/node/.local/state/screen-relay/default/Xauthority rcua-experiment python3 /tmp/report.py
sleep 1
node --import tsx experiments/desktop/run.ts
docker rm -f rcua-experiment
```

Use --replay on a fresh fixture to repeat the four recorded clicks offline with no model calls, keys or macOS dependency. Use --text to skip STT. Use --record on a fresh fixture to replace the public replay. The test rejects changed pixels before dispatch, checks application state after every click and pauses between commands to respect rate limits. It has no production consent or authorization layer. Restart the fixture for a fresh run.

| Spoken command | Vision ms, run 1 | Vision ms, recorded run |
| --- | ---: | ---: |
| Click the date filter | 599 | 484 |
| Click last month | 557 | 477 |
| Click Europe | 594 | 626 |
| Click by revenue | 613 | 523 |

Eight verified state transitions. Timings cover the predictor call including network only. This tests four separate commands, large buttons and a stationary screen. It does not establish single-command planning, speech latency or live interruption.

## Optional WebRTC diagnostic

The default image lacks RTC. To isolate signaling from browser and Docker port routing, run an H.264 receiver inside the guest network namespace. From the repository root run

```sh
docker build -t remote-cua-eval:reviewed experiments/desktop
docker build -f experiments/desktop/Dockerfile.rtc -t remote-cua-rtc:local experiments/desktop
docker run -d --rm --name rcua-rtc remote-cua-rtc:local
docker exec -u root rcua-rtc sh -c 'apt-get update && apt-get install -y python3-aiortc'
docker cp experiments/desktop/rtc-check.py rcua-rtc:/tmp/rtc-check.py
docker exec rcua-rtc python3 /tmp/rtc-check.py
docker stop rcua-rtc
```

Success requires a decoded frame. In the initial test the custom engine reported RTC support but closed the HTTP connection before returning an SDP answer. The live viewer continued on JPEG. This is a diagnostic, not a passing WebRTC test.
