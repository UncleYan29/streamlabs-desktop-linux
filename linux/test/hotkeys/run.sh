#!/usr/bin/env bash
# Runs the hotkey check on a private Xvfb display, so nothing reaches the desktop.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(cd "$HERE/../.." && pwd)/.work"
XVFB="$(command -v Xvfb || echo "$WORK/tools/xvfb/usr/bin/Xvfb")"
exec 3< <(exec "$XVFB" -displayfd 1 -screen 0 640x480x24 -nolisten tcp 2>/dev/null)
XVFB_PID=$!
trap 'kill $XVFB_PID' EXIT
read -r number <&3
export DISPLAY=":$number" HOOK_DIR="${HOOK_DIR:-$WORK/native/node-libuiohook}" ELECTRON_RUN_AS_NODE=1
timeout 60 "${ELECTRON:-$WORK/tools/electron/app/electron}" "$HERE/test.js"
