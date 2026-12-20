#!/usr/bin/env bash
# Checks that audio sources follow the default device and come back with their device.
# Uses a sound server of its own with virtual devices, the one of the desktop is not touched.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -z "${PRIVATE_BUS:-}" ]; then PRIVATE_BUS=1 exec dbus-run-session -- "$0" "$@"; fi

TEMP="$(mktemp -d)"
set -m # gives every server a process group, which the end stops as a whole
trap 'for job in $(jobs -p); do kill -- "-$job" 2>/dev/null || true; done; sleep 0.5; rm -rf "$TEMP"' EXIT
mkdir -p "$TEMP"/{run,state,config/wireplumber/main.lua.d,config/wireplumber/bluetooth.lua.d}
chmod 700 "$TEMP/run"
for monitor in alsa v4l2 libcamera; do echo "${monitor}_monitor.enabled = false"; done \
  > "$TEMP/config/wireplumber/main.lua.d/51-no-hardware.lua"
echo 'bluez_monitor.enabled = false' > "$TEMP/config/wireplumber/bluetooth.lua.d/51-no-hardware.lua"
server() { env XDG_RUNTIME_DIR="$TEMP/run" XDG_CONFIG_HOME="$TEMP/config" XDG_STATE_HOME="$TEMP/state" "$@" 2>> "$TEMP/server.log"; }

server pipewire &
for _ in $(seq 50); do [ -S "$TEMP/run/pipewire-0" ] && break; sleep 0.1; done
server wireplumber &
export PULSE_SERVER="unix:$TEMP/run/pulse/native"
# The test ends this one to see whether the sources connect again
while true; do server pipewire-pulse || true; sleep 1; done &
for _ in $(seq 50); do pactl info > /dev/null 2>&1 && break; sleep 0.1; done

pactl load-module module-null-sink sink_name=speakers > /dev/null
pactl load-module module-null-sink sink_name=headset > /dev/null
pactl load-module module-null-sink sink_name=mic media.class=Audio/Source/Virtual > /dev/null
pactl set-default-sink speakers
if pactl list short sinks | grep -v 'speakers\|headset'; then echo "This is not the private sound server" >&2; exit 1; fi

ONLY_AUDIO=1 PRIVATE_SERVER="$TEMP" "$HERE/run.sh" 1
