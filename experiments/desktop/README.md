# WebRTC diagnostic

The default image lacks RTC. To isolate signaling from browser and Docker port routing, run an H.264 receiver inside the guest network namespace. From the repository root run

```sh
docker build -f examples/web/desktop/Dockerfile.relay -t remote-cua-eval:reviewed examples/web/desktop
docker build -f experiments/desktop/Dockerfile.rtc -t remote-cua-rtc:local experiments/desktop
docker run -d --rm --name rcua-rtc remote-cua-rtc:local
docker exec -u root rcua-rtc sh -c 'apt-get update && apt-get install -y python3-aiortc'
docker cp experiments/desktop/rtc-check.py rcua-rtc:/tmp/rtc-check.py
docker exec rcua-rtc python3 /tmp/rtc-check.py
docker stop rcua-rtc
```

Success requires a decoded frame. In the initial test the custom engine reported RTC support but closed the HTTP connection before returning an SDP answer. The live viewer continued on JPEG. This is a diagnostic, not a passing WebRTC test.
