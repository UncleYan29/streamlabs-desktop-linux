// Linux stand-in for Streamlabs' crash-handler, with the same exports.
//
// On Windows and macOS this module starts a separate program that watches the
// app's processes. On Linux obs64 and the renderers already exit when the app
// does, so what is left is noticing that obs64 died and offering a restart.
// That needs no extra process. Nothing is collected or uploaded.

const { execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

const POLL_INTERVAL = 1000;
const REGISTER = 0;
const UNREGISTER = 1;

const processes = new Map(); // pid -> critical
let pipePath = '';
let pipe = null;
let timer = null;
let logPath = '';

function log(message) {
  console.log(`[crash-handler] ${message}`);
  if (!logPath) return;
  try {
    fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`);
  } catch (e) {
    logPath = '';
  }
}

function isRunning(pid) {
  try {
    // A crashed child stays as a zombie (Z) until its parent collects it
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return !/^[ZX]/.test(stat.slice(stat.lastIndexOf(')') + 2));
  } catch (e) {
    return false;
  }
}

function registerProcess(pid, isCritical = false) {
  processes.set(pid, !!isCritical);
}

function unregisterProcess(pid) {
  processes.delete(pid);
}

// obs64 reports itself through the pipe, in the format used on the other platforms
function readMessages(data) {
  let offset = 0;
  while (offset < data.length) {
    const action = data.readUInt8(offset);
    if (action === REGISTER && data.length - offset >= 6) {
      registerProcess(data.readUInt32LE(offset + 2), data.readUInt8(offset + 1) !== 0);
      offset += 6;
    } else if (action === UNREGISTER && data.length - offset >= 5) {
      unregisterProcess(data.readUInt32LE(offset + 1));
      offset += 5;
    } else {
      return;
    }
  }
}

function openPipe() {
  execFileSync('mkfifo', ['-m', '600', pipePath]);
  // Opened for writing too, so the pipe stays open between messages
  const fd = fs.openSync(pipePath, fs.constants.O_RDWR | fs.constants.O_NONBLOCK);
  pipe = new net.Socket({ fd, readable: true, writable: false });
  pipe.on('data', readMessages);
  pipe.on('error', e => log(`Pipe error: ${e.message}`));
  pipe.unref();
}

function stop() {
  clearInterval(timer);
  timer = null;
  processes.clear();
  if (pipe) pipe.destroy();
  pipe = null;
  if (pipePath) fs.rmSync(pipePath, { force: true });
  pipePath = '';
}

async function offerRestart() {
  const { app, dialog } = require('electron');
  const { response } = await dialog.showMessageBox({
    type: 'error',
    title: 'Streamlabs Desktop',
    message: 'The streaming engine stopped unexpectedly.',
    detail:
      'Any stream or recording has ended. Recordings made before this point are kept.\n' +
      'Streamlabs Desktop has to restart to continue.',
    buttons: ['Restart', 'Quit'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response === 0) app.relaunch();
  app.exit(1);
}

function checkProcesses() {
  for (const [pid, critical] of processes) {
    if (isRunning(pid)) continue;
    processes.delete(pid);
    log(`Process ${pid} is gone${critical ? ' and was critical' : ''}`);
    if (critical) {
      stop();
      offerRestart();
      return;
    }
  }
}

function startCrashHandler(workingDirectory, version, isDevEnv, cachePath = '', socketPrefix = '') {
  stop();
  if (cachePath) logPath = path.join(cachePath, 'crash-handler.log');
  pipePath = `/tmp/${socketPrefix || 'slobs'}-crash-handler`;
  fs.rmSync(pipePath, { force: true });
  try {
    openPipe();
  } catch (e) {
    log(`Cannot create ${pipePath}, engine crashes will not be noticed: ${e.message}`);
  }
  timer = setInterval(checkProcesses, POLL_INTERVAL);
  timer.unref();
  process.once('exit', stop);
}

// The app is closing on purpose, so processes going away is expected from here on
function markShutdownIntent() {
  stop();
}

async function terminateCrashHandler() {
  stop();
}

module.exports = {
  startCrashHandler,
  registerProcess,
  unregisterProcess,
  markShutdownIntent,
  terminateCrashHandler,
};
