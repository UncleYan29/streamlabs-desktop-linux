#!/usr/bin/env bash
# Builds everything from source and makes the .deb. Needs no root.
set -euo pipefail
LINUX_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$LINUX_DIR/.."

"$LINUX_DIR/build-engine.sh"

source "$LINUX_DIR/env.sh"
unset LD_LIBRARY_PATH # the sysroot's libraries are for compiling only
yarn=(node .yarn/releases/yarn-3.1.1.cjs)

echo "== Packages"
# Install scripts are skipped, because most are for tests and one reports usage.
# These are the ones the app needs.
"${yarn[@]}" install --immutable --mode=skip-build
node node_modules/electron/install.js
(cd node_modules/realm && node ../prebuild-install/bin.js --runtime napi)
node scripts/postinstall.js

echo "== App"
"${yarn[@]}" compile:production
"${yarn[@]}" generate-agreement
"$LINUX_DIR/package/build-deb.sh"
