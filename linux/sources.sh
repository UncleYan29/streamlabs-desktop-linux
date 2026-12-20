# Everything the engine build downloads, pinned. Sourced by build-engine.sh and save-patches.sh.

# name, repository, commit, submodules to fetch
SOURCES=(
  "obs-studio https://github.com/streamlabs/obs-studio.git f634f80b02a0477d042b7a1ccb1c4630b9c8af25 plugins/obs-browser plugins/obs-ndi" # 32.1.1sl35
  "obs-studio-node https://github.com/streamlabs/obs-studio-node.git 531f9c9646979786a324eb9970642ebed551a362 lib-streamlabs-ipc" # 0.27.46
  "node-libuiohook https://github.com/streamlabs/node-libuiohook.git 614881105f0835207ec9e64a3c89c901854c0992"
  "font-manager https://github.com/streamlabs/font-manager.git 66580cfe565b5642988b2be1044592ec4c6db57e"
  "node-fontinfo https://github.com/streamlabs/node-fontinfo.git dba8d9c27329e6e81b697ca84ac3541be60d7cba"
)

# Must match "electron" in package.json
ELECTRON_VERSION=43.8.3

NODE_URL=https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-x64.tar.xz
NODE_SHA256=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2

ADDON_API_URL=https://registry.npmjs.org/node-addon-api/-/node-addon-api-7.1.1.tgz
ADDON_API_SHA256=b10455d15a977c0cd17a1cb0eb679e03d939f8ef8d4302eb33e1f78dacc71f82

# The hash is "ubuntu-x86_64" from the OBS fork's CMakePresets.json. The Streamlabs
# server named there answers 403 for the Linux file, OBS's own server has the same one.
CEF_URL=https://cdn-fastly.obsproject.com/downloads/cef_binary_6533_linux_x86_64_v6.tar.xz
CEF_SHA256=7963335519a19ccdc5233f7334c5ab023026e2f3e9a0cc417007c09d86608146
