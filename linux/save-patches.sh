#!/usr/bin/env bash
# Writes the local changes in linux/.work/src back to linux/patches.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
source "$LINUX_DIR/sources.sh"
save() {
  local name="$1" dir="$SRC/$2"
  git -C "$dir" ls-files -z --others --exclude-standard -x build_linux -x node_modules -x .deps |
    xargs -0 -r git -C "$dir" add -N --
  git -C "$dir" diff --binary --ignore-submodules HEAD > "$LINUX_DIR/patches/$name.patch"
  git -C "$dir" reset -q
  echo "$name: $(grep -c '^diff --git' "$LINUX_DIR/patches/$name.patch") files"
}
mkdir -p "$LINUX_DIR/patches"
for source in "${SOURCES[@]}"; do
  read -r name _ <<< "$source"
  save "$name" "$name"
done
save lib-streamlabs-ipc obs-studio-node/lib-streamlabs-ipc
