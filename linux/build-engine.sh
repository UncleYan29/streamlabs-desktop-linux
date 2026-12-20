#!/usr/bin/env bash
# Builds the native parts of Streamlabs Desktop for Linux from pinned sources:
# the OBS fork, obs-studio-node, and the hotkey, font and crash modules.
# The result is linux/.work/native/<module>, which `yarn install` copies into node_modules.
# Needs no root. Safe to run again: finished downloads and compiled files are reused.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
source "$LINUX_DIR/sources.sh"
NATIVE="$WORK/native"
JOBS="${JOBS:-$(nproc)}"
mkdir -p "$WORK/dl" "$WORK/tools" "$SRC" "$NATIVE"

step() { printf '\n== %s\n' "$*"; }

# Runs a command with its output in a log file, and shows the log's end on failure
logged() {
  local log="$WORK/dl/$1.log"
  shift
  "$@" > "$log" 2>&1 || { tail -n 40 "$log"; echo "Failed, see $log"; exit 1; }
}

download() { # url sha256 file
  if ! { [ -f "$3" ] && echo "$2  $3" | sha256sum --check --status; }; then
    curl --fail --silent --show-error --location "$1" --output "$3"
    echo "$2  $3" | sha256sum --check --quiet
  fi
}

fetch_source() { # name repository commit [submodule...]
  local name="$1" url="$2" commit="$3" dir="$SRC/$1"
  shift 3
  [ -d "$dir/.git" ] && return
  echo "$name"
  rm -rf "$dir.part"
  git init --quiet "$dir.part"
  git -C "$dir.part" remote add origin "$url"
  git -C "$dir.part" fetch --quiet --depth 1 origin "$commit"
  git -C "$dir.part" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
  for submodule in "$@"; do
    git -C "$dir.part" submodule --quiet update --init --depth 1 -- "$submodule"
  done
  git -C "$dir.part" apply --allow-empty "$LINUX_DIR/patches/$name.patch"
  if [ "$name" = obs-studio-node ]; then
    git -C "$dir.part/lib-streamlabs-ipc" apply "$LINUX_DIR/patches/lib-streamlabs-ipc.patch"
  fi
  mv "$dir.part" "$dir"
}

build() { # name install-dir cmake-args...
  local name="$1" prefix="$2" dir="$SRC/$1"
  shift 2
  step "$name"
  logged "$name-configure" cmake -S "$dir" -B "$dir/build_linux" -G Ninja \
    -DCMAKE_BUILD_TYPE=RelWithDebInfo -DCMAKE_INSTALL_PREFIX="$prefix" "$@"
  logged "$name-build" ninja -C "$dir/build_linux" -j "$JOBS"
  rm -rf "$prefix"
  logged "$name-install" cmake --install "$dir/build_linux"
}

if [ ! -f "$SYSROOT/.complete" ]; then
  step "Build packages (unpacked into $SYSROOT, not installed)"
  logged sysroot "$LINUX_DIR/fetch-sysroot.sh"
  touch "$SYSROOT/.complete"
fi

step "Tools"
if [ ! -x "$WORK/tools/node/bin/node" ]; then
  download "$NODE_URL" "$NODE_SHA256" "$WORK/dl/node.tar.xz"
  mkdir -p "$WORK/tools/node"
  tar -xf "$WORK/dl/node.tar.xz" -C "$WORK/tools/node" --strip-components=1
fi
ADDON_API="$WORK/tools/node-addon-api"
if [ ! -d "$ADDON_API" ]; then
  download "$ADDON_API_URL" "$ADDON_API_SHA256" "$WORK/dl/node-addon-api.tgz"
  mkdir -p "$ADDON_API"
  tar -xf "$WORK/dl/node-addon-api.tgz" -C "$ADDON_API" --strip-components=1
fi

step "Sources"
for source in "${SOURCES[@]}"; do
  read -ra fields <<< "$source"
  fetch_source "${fields[@]}"
done
CEF="$SRC/obs-studio/.deps/cef_binary_6533_linux_x86_64"
if [ ! -d "$CEF" ]; then
  download "$CEF_URL" "$CEF_SHA256" "$WORK/dl/cef.tar.xz"
  mkdir -p "$(dirname "$CEF")"
  tar -xf "$WORK/dl/cef.tar.xz" -C "$(dirname "$CEF")"
fi

build obs-studio "$PREFIX" \
  -DCMAKE_INSTALL_LIBDIR=lib -DOBS_VERSION_OVERRIDE=32.1.1 -DOBS_EXTERNAL_MODULE_PATHS=ON \
  -DENABLE_UI=OFF -DENABLE_FRONTEND=OFF -DENABLE_SCRIPTING=OFF \
  -DENABLE_BROWSER=ON -DCEF_ROOT_DIR="$CEF" \
  -DENABLE_WEBRTC=OFF -DENABLE_LIBFDK=OFF -DENABLE_AJA=OFF -DENABLE_WAYLAND=ON -DENABLE_VLC=ON

for name in obs-studio-node node-libuiohook font-manager node-fontinfo; do
  mkdir -p "$SRC/$name/node_modules"
  ln -sfn "$ADDON_API" "$SRC/$name/node_modules/node-addon-api"
done
build obs-studio-node "$NATIVE/obs-studio-node" -DNODEJS_VERSION="v$ELECTRON_VERSION" \
  -DBUILD_TESTING=OFF -DOSN_LIBOBS_PREFIX="$PREFIX" -DSIMDe_INCLUDE_DIR="$PREFIX/deps/SIMDe/include"
for name in node-libuiohook font-manager node-fontinfo; do
  build "$name" "$NATIVE/$name" -DNODEJS_VERSION="v$ELECTRON_VERSION"
done
rm -rf "$NATIVE/crash-handler"
cp -r "$LINUX_DIR/crash-handler" "$NATIVE/crash-handler"

step "Strip debug symbols (libcef.so alone has 1.7 GB of them)"
find "$NATIVE" -type f \( -name '*.so' -o -name '*.so.*' -o -name '*.node' -o -path '*/bin/*' \) -print0 |
  while IFS= read -r -d '' file; do
    if [ "$(head -c 4 "$file" | tail -c 3)" = ELF ]; then strip --strip-unneeded "$file"; fi
  done

step "Built into $NATIVE"
