ARG BASE=remote-cua-eval
FROM ${BASE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends firefox-esr wmctrl fonts-liberation ca-certificates && rm -rf /var/lib/apt/lists/*
COPY policies.json /usr/lib/firefox-esr/distribution/policies.json
COPY launch.sh report.html notes.html /opt/web/
USER node
