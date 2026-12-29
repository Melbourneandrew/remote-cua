FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3-tk tini procps && npm install -g screen-relay@0.2.0 && HOME=/home/node screen-relay install --yes && chown -R node:node /home/node && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix
USER node
WORKDIR /home/node
ENTRYPOINT ["tini","--","screen-relay","up","--bind","0.0.0.0"]
