#!/usr/bin/env bash
# Regenerates the demo video end to end: build, capture on a nested X server, compose and encode.
# Outputs: site/assets/video/demo.{mp4,webm}, demo-poster.webp, docs/release/demo.gif
# Usage: bash site/tools/make-demo-video.sh [--with-shots]
#   --with-shots   also re-captures the hand-off screenshots (site/assets/shots/handoff-*)
#   SF_SKIP_BUILD=1 skips `npm run electron:build && npm run rebuild:native`
#   SF_CAPTURE_DISPLAY=:N uses an X server you already run instead of starting Xephyr :99
# Needs Linux with Xephyr and xdpyinfo (the session menu shot also needs python3, libXtst and xwd).
set -euo pipefail
cd "$(dirname "$0")/../.."

TOOLS="${SF_SITE_TOOLS:-/tmp/sessionforge-site-tools}"
if [ ! -d "$TOOLS/node_modules/sharp" ]; then
  npm install --prefix "$TOOLS" sharp@0.35 ffmpeg-static@5 axe-core@4
fi

if [ "${SF_SKIP_BUILD:-}" != "1" ]; then
  npm run electron:build
  npm run rebuild:native
fi

XEPHYR_PID=""
cleanup() { if [ -n "$XEPHYR_PID" ]; then kill "$XEPHYR_PID" 2>/dev/null || true; fi; }
trap cleanup EXIT
if [ -z "${SF_CAPTURE_DISPLAY:-}" ]; then
  export SF_CAPTURE_DISPLAY=:99
  if ! xdpyinfo -display :99 >/dev/null 2>&1; then
    Xephyr :99 -screen 3200x2000 -ac -br -noreset >/dev/null 2>&1 &
    XEPHYR_PID=$!
    for _ in $(seq 1 50); do xdpyinfo -display :99 >/dev/null 2>&1 && break; sleep 0.2; done
  fi
fi

npx playwright test -c site/tools/capture/playwright.config.ts -g video
node site/tools/encode-video.mjs

if [ "${1:-}" = "--with-shots" ]; then
  npx playwright test -c site/tools/capture/playwright.config.ts -g handoff
  node site/tools/optimize.mjs --handoff
fi
