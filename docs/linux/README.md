# Streamlabs Desktop on Linux

An unofficial native port for **Linux Mint 22 / Ubuntu 24.04, 64-bit, X11**. Streamlabs does not
provide or support it. What was changed, and why, is in [CHANGES.md](CHANGES.md).

## Install

```bash
sudo apt install ./dist/streamlabs-desktop_1.22.6+linux1_amd64.deb
```

`apt` also installs the libraries it needs. Remove it with `sudo apt remove streamlabs-desktop`.
Settings and scenes are in `~/.config/slobs-client` and stay there. There are no automatic
updates: install a newer `.deb` over the old one.

## Build

```bash
linux/build.sh
```

Needs no root, about 30 GB of disk space, and `git`, `gcc`, `g++`, `python3`, `curl` and `dpkg-dev`.
Everything else is downloaded into `linux/.work`: pinned sources and tools with checksums, and
Ubuntu's development packages, which are unpacked there and not installed.

| Step                                                   | Script                           |
| ------------------------------------------------------ | -------------------------------- |
| OBS, obs-studio-node and the native modules            | `linux/build-engine.sh`          |
| Copy them into `node_modules` (part of `yarn install`) | `scripts/install-native-deps.js` |
| Make the `.deb` from the compiled app                  | `linux/package/build-deb.sh`     |
| Save changes to the native sources as patches          | `linux/save-patches.sh`          |

## Check

| Script                                             | What it checks                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------- |
| `linux/test/engine/run.sh`                         | The engine alone: devices, capture, preview, recording            |
| `linux/test/engine/devices.sh`                     | Audio devices that change or go away, on a private sound server   |
| `linux/test/hotkeys/run.sh`                        | Global hotkeys, on a private X server                             |
| `linux/test/app/run.sh linux/test/app/features.js` | Sources, recording, streaming to a server on this machine, saving |
| `linux/test/app/run.sh linux/test/app/capture.js`  | Game Capture in all its modes, devices in the audio settings      |
| `linux/test/app/run.sh linux/test/app/sweep.js`    | Opens every settings page and every source, lists all errors      |
| `linux/test/app/run.sh linux/test/app/restart.js`  | Scenes after a restart, position of the preview                   |
| `linux/test/app/run.sh linux/test/app/extras.js`   | NVENC, window capture, links, settings windows, engine crash      |

`linux/test/app/collections.js` opens Windows scene collections as Linux copies. It can also try the
real ones of a `SceneCollections` folder given as `COLLECTIONS`, which it only reads.

`restart.js` and `extras.js` need the profile of `features.js`: run all three with the same `PROFILE=<folder>`. Set
`APP=<path to the executable>` to check a packaged app; its windows then get no internet access,
so that tests do not report usage to Streamlabs.

## Limitations

**Not available.** The code is still there, but these need Windows or macOS components that have no
Linux version:

- The in-game overlay
- AI Highlighter, Replay, Streamlabs Vision and Reactive Sources, the AI avatar
- Collab Cam, NDI, WHIP, VST plugins, Spout, OpenVR, audio capture of a single application
- Motion and Shuffle transitions, the color picker for the whole screen, Logitech G HUB

**Different from Windows.**

- Game Capture captures the window of the game and adds nothing to the game itself. In automatic mode
  it finds games started by Steam, Lutris or Heroic, Windows games on Streamlabs' list, and fullscreen
  Windows programs. Choose others as a specific window. A minimized game cannot be captured. On NVIDIA
  cards a window can only be captured by one source at a time.
- Scene collections belong to the system they were made on. Selecting one from Windows offers to open
  a converted copy, and the original stays as it is. Cameras,
  windows and special audio devices have to be selected again, and what has no Linux version is left
  out and listed. Images and videos come from the Streamlabs cloud backup; those that were never
  backed up have to be selected again. Collections from macOS can't be opened.
- Wayland sessions run the app through XWayland, where Display Capture cannot see the desktop. Use
  an X11 session, which is the default on Mint Cinnamon.
- Virtual Webcam needs the `v4l2loopback` kernel module. Settings → Virtual Webcam shows the commands.
- VLC sources need `libvlc5`, which is installed with the package by default. Blackmagic devices need Blackmagic's driver.
- The text labels of Linux-only sources are in English.
- Crash reports are not sent anywhere. Usage statistics are sent to Streamlabs, as on Windows.

**Not tested**, for lack of hardware or an account: webcams and capture cards, VAAPI encoding on AMD
and Intel, several monitors, display scaling other than 100 %, logging in, streaming to a real
service, widgets and alerts, overlays from the library, Virtual Webcam with the module installed.

The same sources still contain the Windows and macOS code paths, but builds for those systems were
not run after the changes.
