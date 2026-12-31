ARG BASE=remote-cua-relay
FROM ${BASE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends chromium chromium-sandbox fonts-liberation ca-certificates && rm -rf /var/lib/apt/lists/*
COPY launch.sh report.html notes.html inbox.html /opt/web/
ENV SCREEN_RELAY_RESOLUTION=1280x960 GTK_THEME=Adwaita:dark
COPY panel.xml /etc/xdg/xfce4/panel/default.xml
USER node
