#!/usr/bin/env bash
# Starts the compiled app with an empty throwaway profile and reports what its windows show.
# Usage: run.sh [script.js]   The script gets the windows, see inspect.js.
# APP is the folder or packaged binary to start, PROFILE an existing profile to keep using.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LINUX_DIR="$(cd "$HERE/../.." && pwd)"
WORK="${SLOBS_LINUX_WORK:-$LINUX_DIR/.work}"
OUT="$WORK/app-test"
mkdir -p "$OUT"
PROFILE="${PROFILE:-$(mktemp -d "$OUT/profile.XXXXXX")}"
PORT="${PORT:-9333}"
export SLOBS_CACHE_DIR="$PROFILE"
unset ELECTRON_RUN_AS_NODE

# Libraries the .deb declares as dependencies and this machine may not have yet
if [ -d "$WORK/runtime-libs" ]; then export LD_LIBRARY_PATH="$WORK/runtime-libs"; fi
if [ -n "${APP:-}" ]; then
  # A packaged app reports usage to Streamlabs. Tests must not, so its windows get no internet.
  export SLOBS_PRODUCTION_DEBUG=1 # gives the checks access to the services, as in development
  command=("$APP" --host-resolver-rules='MAP * ~NOTFOUND, EXCLUDE 127.0.0.1')
else
  command=("$WORK/tools/electron/app/electron" "$(dirname "$LINUX_DIR")" --no-sandbox)
fi
if (exec 3<> "/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  echo "Port $PORT is in use, maybe by an earlier test. Set PORT to another one." >&2
  exit 1
fi
"${command[@]}" --remote-debugging-port="$PORT" > "$OUT/app.log" 2>&1 &
app=$!
stop_app() {
  kill "$app" 2>/dev/null || return 0
  # It waits for its worker window, which may be what failed
  for _ in $(seq 40); do
    kill -0 "$app" 2>/dev/null || return 0
    sleep 0.25
  done
  echo "The app did not exit within 10 s, killing it"
  kill -9 "$app" 2>/dev/null || true
}
# After an engine crash the app may have restarted itself, with the same arguments
stop_restarted() {
  local process
  for process in $(pgrep -f -- "--remote-debugging-port=$PORT( |\$)"); do
    case "$(readlink "/proc/$process/exe")" in
      */streamlabs-desktop* | */electron) kill "$process" 2>/dev/null || true ;;
    esac
  done
}
trap "stop_app; stop_restarted" EXIT

status=0
env -u LD_LIBRARY_PATH OUT="$OUT" PROFILE="$PROFILE" PORT="$PORT" APP_PID="$app" \
  "$WORK/tools/node/bin/node" "$HERE/inspect.js" "$@" || status=$?
echo "Profile: $PROFILE  Log: $OUT/app.log"
exit "$status"
