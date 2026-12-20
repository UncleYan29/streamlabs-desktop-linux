#!/usr/bin/env bash
# Packs the compiled app into dist/streamlabs-desktop_<version>_amd64.deb.
# Needs the production bundles and node_modules, see linux/build.sh. Needs no root.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
source "$ROOT/linux/env.sh"
unset LD_LIBRARY_PATH # the sysroot's libraries are for compiling only
cd "$ROOT"
REVISION="${REVISION:-1}"
VERSION="$(node -p 'require("./package.json").version')+linux$REVISION"
NAME=streamlabs-desktop
STAGE="$WORK/deb"
APP="$STAGE/opt/$NAME"

grep -q '"checksums"' bundles/manifest.json || {
  echo "bundles/ has no production build, run: yarn compile:production" >&2
  exit 1
}

echo "== App"
rm -rf dist/linux-unpacked
node .yarn/releases/yarn-3.1.1.cjs run -T electron-builder build --linux dir --x64 \
  --config linux/package/electron-builder.config.js

rm -f dist/linux-unpacked/resources/default_app.asar # Electron's welcome page

echo "== Files"
rm -rf "$STAGE"
mkdir -p "$STAGE/DEBIAN" "$STAGE/opt" "$STAGE/usr/bin" "$STAGE/usr/share/applications" "$STAGE/usr/share/doc/$NAME"
cp -a --reflink=auto dist/linux-unpacked "$APP"
ln -s "/opt/$NAME/$NAME" "$STAGE/usr/bin/$NAME"
cp "$HERE/$NAME.desktop" "$STAGE/usr/share/applications/"
for icon in "$HERE"/icons/*.png; do
  size="$(basename "$icon" .png)"
  install -Dm644 "$icon" "$STAGE/usr/share/icons/hicolor/$size/apps/$NAME.png"
done
cat > "$STAGE/usr/share/doc/$NAME/copyright" <<EOF
Streamlabs Desktop, https://github.com/streamlabs/desktop
Unofficial Linux port, built from source with the changes described in docs/linux.
License: GPL-3.0, see /usr/share/common-licenses/GPL-3 and /opt/$NAME/LICENSE.
The licenses of the bundled packages are in /opt/$NAME/LICENSES.
Streamlabs is a trademark of its owner, who does not provide or support this package.
EOF

chmod -R u+w,go-w,a+rX "$STAGE"
# Chromium's sandbox helper, for systems that forbid unprivileged user namespaces
chmod 4755 "$APP/chrome-sandbox"

echo "== Dependencies"
mapfile -t depends < <(grep -v '^#' "$HERE/depends.txt")
python3 -I "$HERE/check-depends.py" "$APP" "$HERE/depends.txt"

size="$(du -sk --exclude=DEBIAN "$STAGE" | cut -f1)"
cat > "$STAGE/DEBIAN/control" <<EOF
Package: $NAME
Version: $VERSION
Architecture: amd64
Maintainer: Unofficial Linux port <streamlabs-desktop-linux@localhost>
Installed-Size: $size
Section: video
Priority: optional
Homepage: https://github.com/streamlabs/desktop
Depends: $(printf '%s, ' "${depends[@]}" | sed 's/, $//')
Recommends: ffmpeg, libvlc5, vlc-plugin-base
Suggests: v4l2loopback-dkms
Description: Streaming and recording software (unofficial Linux port)
 Streamlabs Desktop with its OBS engine, built natively for Linux Mint 22 and
 Ubuntu 24.04 on X11. Scenes, screen, window, camera and audio capture,
 recording and streaming with software or NVIDIA encoding.
 .
 This package is not provided or supported by Streamlabs.
EOF
(cd "$STAGE" && find opt usr -type f -print0 | sort -z | xargs -0 -P "$(nproc)" -n 200 md5sum | sort -k 2 > DEBIAN/md5sums)

echo "== Package"
# The same source gives the same timestamps
SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct)}"
export SOURCE_DATE_EPOCH
deb="dist/${NAME}_${VERSION}_amd64.deb"
dpkg-deb --root-owner-group -Zxz --threads-max="$(nproc)" --build "$STAGE" "$deb"
ls -lh "$deb"
