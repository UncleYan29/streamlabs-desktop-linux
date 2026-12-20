# What the Linux port changes

Everything that only concerns Linux is in `linux/`, or behind a check for Linux. Windows and macOS
keep their branches. The commits on `linux-port` follow the same order as this list.

## App

- `app/util/operating-systems.ts`: `OS.Linux`. `byOS()` requires an answer for every system, so the
  type checker finds each place that has none.
- `app/services/sources/`: sources for X11 displays (`xshm_input`) and windows (`xcomposite_input`),
  PulseAudio and PipeWire (`pulse_*`), cameras (`v4l2_input`). `linuxSources` lists what a scene
  collection can contain; without it, loading a collection would drop its sources.
- `scene-collections/`: default sources, overlays and webcams use the Linux source types.
- `scene-collections/windows-to-linux.ts`: converts a Windows collection, always into a copy. The menu
  of scene collections and the window to manage them offer it (`shared/openLinuxCopy.ts`).
- `video.ts`, `editor.ts`, `windows.ts`: preview coordinates and scale work as on Windows.
- `source.ts`: keys typed into browser sources are sent as X11 key symbols.
- `settings.ts`, `virtual-webcam.ts`, `clipboard.ts`, `protocol-links.ts`, `highlighter/constants.ts`
  and components: the Linux counterpart of each Windows or macOS case.
- `settings.ts`: the audio settings show the default device of sources that never chose one.
- `SourceSelector.tsx`, `scene.ts`: no errors while a source is added or removed. `Main.tsx`: ignores
  dropped things that are not files.
- `shared/Tooltip.m.less` was `ToolTip.m.less`. Linux distinguishes upper and lower case.
- `main.js`: runs on X11, does not start the updater, does not register `slobs://` (the package does)
  and does not send crash reports to Streamlabs. `app.ts` does not either.
- `updater/bundle-updater.ts`: uses the bundles of the package. The server's are for Windows and macOS.

## Native modules

Streamlabs publishes these for Windows and macOS only. `linux/build-engine.sh` builds them from pinned
sources with the patches in `linux/patches/`:

- **obs-studio**: Streamlabs' fork; load the OpenGL renderer on Linux, do not load plugins twice, fix a
  crash when listing cameras, and let the muxer find its libraries. Fix a crash when an audio source is
  removed or restarted while sound arrives, and show text in a similar font when its font file is missing.
  Add Game Capture for X11 (`linux-capture/game-capture.c`), with the settings of the Windows source.
  Audio sources follow the default device, and return after their device or the sound server does.
  Cameras: use the first one by default, and wait quietly when there is none.
- **obs-studio-node** and **lib-streamlabs-ipc**: start and stop the engine, talk to it through named
  pipes, and show previews in X11 child windows (`x11-preview-window.cpp`), which follow the invisible
  border Electron adds to its windows.
- **node-libuiohook**: global hotkeys with XInput2.
- **font-manager**, **node-fontinfo**: use the system's fontconfig and FreeType.
- **crash-handler** (`linux/crash-handler`): replacement that offers a restart when the engine stops. It
  collects and uploads nothing.

`scripts/install-native-deps.js` copies them from `linux/.work/native` instead of downloading.

## Package

`linux/package/`: electron-builder lays out the app, `dpkg-deb` packs it into `/opt/streamlabs-desktop`
with a menu entry, icons and the `slobs://` handler. It has no scripts that run as root.
`check-depends.py` stops the build when a library is missing from `depends.txt`.
