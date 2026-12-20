// Lays out the app in dist/linux-unpacked. build-deb.sh makes the package from it.
process.env.SLOBS_NO_SIGN = 'true'; // Windows and macOS signing does not apply
const base = require('../../electron-builder/base.config.js');

// The hooks sign and notarize for Windows and macOS
const { beforePack, afterPack, afterSign, ...shared } = base;

module.exports = {
  ...shared,
  publish: null, // no automatic updates
  electronDist: 'node_modules/electron/dist',
  files: [
    ...base.files,
    // Prebuilt files for phones and for other C libraries
    '!node_modules/realm/react-native',
    '!node_modules/**/*musl*/**',
  ],
  // Libraries are loaded by the system, which cannot read them inside app.asar
  asarUnpack: [...base.asarUnpack, '**/obs-studio-node/**', '**/@img/**'],
  linux: {
    target: 'dir',
    executableName: 'streamlabs-desktop',
    icon: 'linux/package/icons',
    category: 'AudioVideo',
    extraFiles: base.win.extraFiles,
  },
};
