// Game Capture finds, keeps and loses games, and the audio settings show the devices in use.
// glxgears (mesa-utils) plays the games.
const { execFileSync, spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const service = name => `sm.getService('${name}').instance`;

module.exports = async ({ worker, until, sleep, connect }) => {
  const children = [];
  const play = (command, args = [], env = {}) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: 'ignore' });
    children.push(child);
    return child;
  };
  // glxgears does not tell its process, as games do
  const identify = (child, title) =>
    until(
      `the window of ${title}`,
      async () => {
        const set = [
          '-name',
          title,
          '-f',
          '_NET_WM_PID',
          '32c',
          '-set',
          '_NET_WM_PID',
          `${child.pid}`,
        ];
        try {
          execFileSync('xprop', set, { stdio: 'ignore' });
          return true;
        } catch (e) {
          return false;
        }
      },
      8,
    );
  const exited = child =>
    new Promise(r => (child.exitCode !== null || child.signalCode ? r() : child.on('exit', r)));
  const quit = async child => {
    child.kill();
    await exited(child);
  };
  const size = () =>
    worker.run(`(() => { const i = ${service(
      'SourcesService',
    )}.views.getSource(window.gameId).getObsInput();
      return i.width + 'x' + i.height; })()`);
  const set = settings =>
    worker.run(
      `${service('SourcesService')}.views.getSource(window.gameId).updateSettings(${JSON.stringify(
        settings,
      )})`,
    );
  const windows = () =>
    worker
      .run(
        `JSON.stringify(${service('SourcesService')}.views.getSource(window.gameId)
        .getPropertiesFormData().find(p => p.name === 'window').options)`,
      )
      .then(JSON.parse);
  const shot = async name => {
    // The settings window has a preview of the source
    const handle = await child.run(
      `require('@electron/remote').getCurrentWindow().getNativeWindowHandle().readUInt32LE(0)`,
    );
    const script = path.join(__dirname, '../engine/window-shot.py');
    execFileSync('python3', ['-I', script, String(handle), path.join(process.env.OUT, name)]);
  };
  const lastTarget = () => {
    const folder = path.join(process.env.PROFILE, 'slobs-client/node-obs/logs');
    const file = fs.readdirSync(folder).sort().pop();
    const lines = fs.readFileSync(path.join(folder, file), 'utf8').match(/\[game-capture: .*/g);
    return lines ? lines[lines.length - 1].replace(/^.*?'\] /, '') : '';
  };

  await worker.run(`${service('OnboardingService')}.finish()`);
  const child = await connect('child');

  // The default sources use default devices, which the settings have to name
  await worker.run(`${service('SettingsService')}.showSettings('Audio')`);
  await until(
    'the audio settings',
    async () => child.run(`document.body.innerText.includes('Desktop Audio Device 1')`),
    10,
  );
  const audio = await worker
    .run(
      `JSON.stringify(${service('SettingsService')}.state.Audio.formData
    .flatMap(c => c.parameters).filter(p => /Audio|Aux/.test(p.name)).map(p => [p.name, p.value, p.options.map(o => o.value)]))`,
    )
    .then(JSON.parse);
  console.log('audio:', JSON.stringify(audio));
  for (const [name, value, options] of audio) {
    assert(options.includes(value), `${name} shows no device: ${value}`);
  }
  assert.strictEqual(audio[0][1], 'default');

  try {
    await worker.run(`(() => {
      window.gameId = ${service('ScenesService')}.views.activeScene
        .createAndAddSource('Game Capture', 'game_capture', {}, { display: 'horizontal' }).sourceId;
      ${service('SourcesService')}.showSourceProperties(window.gameId);
    })()`);
    await sleep(2500);
    await child.screenshot('capture-properties.png');
    const canvas = await worker.run(
      `(() => { const v = ${service(
        'VideoSettingsService',
      )}; return v.baseWidth + 'x' + v.baseHeight; })()`,
    );
    console.log('canvas:', canvas);
    assert.strictEqual(await size(), canvas);
    const saved = await worker.run(
      `JSON.stringify(${service('SourcesService')}.views.getSource(window.gameId).getSettings())`,
    );
    console.log('settings:', saved);

    await shot('capture-searching.png');

    // An ordinary program is not a game, one that Steam started is
    const plain = play('glxgears', ['-geometry', '500x400']);
    await identify(plain, 'glxgears');
    await sleep(2500); // two searches
    assert.strictEqual(lastTarget(), '', 'captured a program that is not a game');
    await quit(plain);
    const steam = play('glxgears', ['-geometry', '500x400'], { SteamAppId: '1' });
    await identify(steam, 'glxgears');
    await until('the Steam game', async () => /capturing 'glxgears'/.test(lastTarget()), 8);
    assert.strictEqual(await size(), canvas);
    await sleep(1500);
    await shot('capture-steam.png');
    await quit(steam);
    await until('the end of the Steam game', async () => /is gone/.test(lastTarget()), 8);
    console.log('auto: ok');

    // One certain window, also after it was closed
    await set({ capture_mode: 'window' });
    let gears = play('glxgears', ['-geometry', '500x500']);
    await identify(gears, 'glxgears');
    const option = await (async () => {
      let found;
      await until(
        'glxgears in the list',
        async () => (found = (await windows()).find(o => /glxgears/.test(o.value))),
        10,
      );
      return found;
    })();
    console.log('window:', JSON.stringify(option));
    const own = (await windows()).filter(o => /:streamlabs-desktop$/.test(o.value));
    assert.deepStrictEqual(own, [], 'lists the windows of the app');
    await set({ window: option.value });
    await until('the window', async () => (await size()) === '500x500', 8);
    await quit(gears);
    await until('the window to close', async () => (await size()) === '0x0', 8);
    gears = play('glxgears', ['-geometry', '500x500']);
    await identify(gears, 'glxgears');
    await until('the window again', async () => (await size()) === '500x500', 10);
    console.log('window: ok');
    await quit(gears);

    // Fullscreen
    await set({ capture_mode: 'any_fullscreen' });
    const full = play('glxgears', ['-fullscreen']);
    await until('the fullscreen program', async () => (await size()) === '1920x1080', 8);
    await quit(full);
    await until('the fullscreen program to close', async () => (await size()) === '0x0', 8);
    console.log('fullscreen: ok');

    // Hotkeys
    await set({ capture_mode: 'hotkey' });
    const keys = await worker.run(
      `JSON.stringify(${service(
        'HotkeysService',
      )}.getHotkeysSet().sources[window.gameId].map(h => h.actionName))`,
    );
    console.log('hotkeys:', keys);
    assert(keys.includes('GAME_CAPTURE_HOTKEY_START') && keys.includes('GAME_CAPTURE_HOTKEY_STOP'));
    const press = name =>
      worker.run(`(() => {
      const key = ${service(
        'HotkeysService',
      )}.getHotkeysSet().sources[window.gameId].find(h => h.actionName === '${name}');
      const api = require('obs-studio-node').NodeObs;
      api.OBS_API_ProcessHotkeyStatus(key.hotkeyId, true);
      api.OBS_API_ProcessHotkeyStatus(key.hotkeyId, false);
    })()`);
    const active = play('glxgears', ['-geometry', '600x300']);
    await sleep(1500);
    await press('GAME_CAPTURE_HOTKEY_START');
    await until('the active window', async () => (await size()) === '600x300', 8);
    await press('GAME_CAPTURE_HOTKEY_STOP');
    await until('the release', async () => (await size()) === '0x0', 8);
    await quit(active);
    console.log('hotkey: ok');
  } finally {
    children.forEach(c => c.kill());
  }
};
