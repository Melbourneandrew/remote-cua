FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 tini procps chromium chromium-sandbox fonts-liberation ca-certificates && npm install -g screen-relay@0.2.0 && HOME=/home/node screen-relay install --yes && chown -R node:node /home/node && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix
COPY panel.xml /etc/xdg/xfce4/panel/default.xml
COPY *.html launch.sh /opt/web/
ENV SCREEN_RELAY_RESOLUTION=1280x960 GTK_THEME=Adwaita:dark
USER node
WORKDIR /home/node
ENTRYPOINT ["tini","--","sh","-ec","screen-relay up -d --bind 0.0.0.0 --public \"$DESKTOP_ORIGIN\" >/dev/null; export DISPLAY=:0 XAUTHORITY=$HOME/.local/state/screen-relay/default/Xauthority; exec sh /opt/web/launch.sh"]
