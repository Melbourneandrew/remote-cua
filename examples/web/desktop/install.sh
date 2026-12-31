#!/bin/sh
set -eu
curl -fsSL https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o /tmp/google.deb
sudo apt-get update -qq
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends /tmp/google.deb
sudo apt-get clean
unlink /tmp/google.deb
google-chrome --version
