#!/usr/bin/env bash
# Runs the engine check against linux/.work/osn. Output goes to linux/.work/engine-test.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(cd "$HERE/../.." && pwd)/.work"
export OSN_DIR="${OSN_DIR:-$WORK/osn}" OUT_DIR="$WORK/engine-test" KEEP_OPEN="${1:-4}"
rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR/slobs-client"
unset ELECTRON_RUN_AS_NODE
# Libraries the .deb declares as dependencies and this machine may not have yet
export LD_LIBRARY_PATH="$WORK/runtime-libs"
exec "${ELECTRON:-$WORK/tools/electron/app/electron}" "$HERE" --no-sandbox
