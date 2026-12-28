#!/usr/bin/env bash
# Puts ffmpeg on a GitHub runner without the long wait. The mirror next to the runners can crawl for 20 minutes and never
# give an error (github.com/actions/runner-images/issues/14823; it took 13 minutes on 28 Dec 2026). So every try is cut off,
# and from the second one on the packages come from Ubuntu's own archive. What already arrived is kept for the next try.
# The man-db file: Ubuntu 24.04 runners can stall for many minutes on it (github.com/actions/runner/issues/4030).
set -euo pipefail
command -v ffmpeg >/dev/null && exit 0
sudo rm -f /var/lib/man-db/auto-update
list=60 packages=120 # seconds; both together take about 20 on a normal day
for try in 1 2 3; do
  if sudo timeout -k 5 "$list" apt-get update -qq && sudo timeout -k 5 "$packages" apt-get install -y -qq --no-install-recommends ffmpeg >/dev/null; then
    exit 0
  fi
  echo "ffmpeg: try $try did not finish"
  sudo sed -i '/azure/d' /etc/apt/apt-mirrors.txt || true
  sudo dpkg --configure -a || true
  list=120 packages=240
done
exit 1
