// Engine check without the app: starts obs64 from an Electron window, lists
// devices, shows a live preview, records a file, and shuts down.
// Usage: linux/test/engine/run.sh [seconds to keep the preview open]
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

app.commandLine.appendSwitch('ozone-platform', 'x11');
app.commandLine.appendSwitch('no-sandbox');

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000,
    height: 640,
    title: 'slobs-engine-test',
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  ipcMain.handle('handle', () => win.getNativeWindowHandle());
  ipcMain.on('log', (_e, line) => {
    process.stdout.write(`${line}\n`);
    fs.appendFileSync(path.join(process.env.OUT_DIR, 'result.log'), `${line}\n`);
  });
  ipcMain.handle('capture', async (_e, file) => {
    const id = win.getNativeWindowHandle().readUInt32LE(0);
    execFileSync('python3', ['-I', path.join(__dirname, 'window-shot.py'), String(id), file]);
    const image = nativeImage.createFromPath(file);
    const bitmap = image.toBitmap();
    // inside the scene's plain area while the preview is 960x540, outside it at 480x270
    const x = 700;
    const y = 500;
    const [blue, green, red] = bitmap.subarray((y * image.getSize().width + x) * 4);
    return {
      point: [red, green, blue],
      hash: crypto.createHash('sha1').update(bitmap).digest('hex'),
    };
  });
  ipcMain.on('done', (_e, code) => app.exit(code));
  win.webContents.on('render-process-gone', (_e, details) => {
    process.stdout.write(`renderer gone: ${JSON.stringify(details)}\n`);
    app.exit(2);
  });
  win.loadFile('index.html');
});
