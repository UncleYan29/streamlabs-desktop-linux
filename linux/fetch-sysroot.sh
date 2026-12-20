#!/usr/bin/env bash
# Unpacks the build-time packages into linux/.work/sysroot without root and
# without touching the host system. apt verifies package hashes on download.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="${SLOBS_LINUX_WORK:-$here/.work}"; root="$work/sysroot"; debs="$work/debs"
mkdir -p "$root" "$debs"
mapfile -t pkgs < <(grep -vE '^\s*(#|$)' "$here/build-packages.txt")
# Everything apt would newly install (runtime closure included)...
mapfile -t closure < <(apt-get -s install --no-install-recommends "${pkgs[@]}" | awk '/^Inst /{print $2}' | sort -u)
echo "${#closure[@]} packages"
(cd "$debs" && apt-get download "${closure[@]}")
for d in "$debs"/*.deb; do dpkg-deb -x "$d" "$root"; done
# ...dev symlinks may point at runtime libraries the host already has.
find "$root" -xtype l | while read -r l; do
  t="$(readlink "$l")"; rel="${l#"$root"}"
  case "$t" in /*) c="$t" ;; *) c="$(dirname "$rel")/$t" ;; esac
  c="$(realpath -m "$c")"
  if [ -e "$root$c" ]; then ln -sfn "$root$c" "$l"; elif [ -e "$c" ]; then ln -sfn "$c" "$l"; fi
done
echo "dangling links left: $(find "$root" -xtype l | wc -l)"
