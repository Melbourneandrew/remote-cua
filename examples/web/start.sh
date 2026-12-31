#!/bin/sh
set -eu
cd "$(dirname "$0")"
docker build -f desktop/Dockerfile.relay -t remote-cua-relay desktop
docker build -t remote-cua-web desktop
exec node --env-file-if-exists=../../.env.cerebras.local --import tsx host.ts
