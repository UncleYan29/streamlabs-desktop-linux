# Source this file: puts the private toolchain and headers on the search paths.
LINUX_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export LINUX_DIR WORK="${SLOBS_LINUX_WORK:-$LINUX_DIR/.work}"
export SYSROOT="$WORK/sysroot" SRC="$WORK/src" PREFIX="$WORK/prefix"
_a=x86_64-linux-gnu
export PATH="$WORK/tools/node/bin:$SYSROOT/usr/bin:$PATH"
export LD_LIBRARY_PATH="$SYSROOT/usr/lib/$_a${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export C_INCLUDE_PATH="$SYSROOT/usr/include:$SYSROOT/usr/include/$_a"
export CPLUS_INCLUDE_PATH="$C_INCLUDE_PATH"
export LIBRARY_PATH="$SYSROOT/usr/lib/$_a"
export LDFLAGS="-Wl,-rpath-link,$SYSROOT/usr/lib/$_a"
export PKG_CONFIG_SYSROOT_DIR="$SYSROOT"
export PKG_CONFIG_PATH="$SYSROOT/usr/lib/$_a/pkgconfig:$SYSROOT/usr/share/pkgconfig"
export CMAKE_PREFIX_PATH="$SYSROOT/usr"
