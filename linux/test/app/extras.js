// Linux specific parts. Run it with the profile of features.js, because it uses those scenes.
// It ends by killing the engine, to see the app notice.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const { OUT, APP_PID, SLOBS_CACHE_DIR } = process.env;
const WORK = process.env.WORK || path.join(__dirname, '../../.work');
const FFMPEG = path.join(WORK, 'tools/ffmpeg-pkg/usr/bin/ffmpeg');
const service = name => `sm.getService('${name}').instance`;
const results = [];

async function check(name, action) {
  try {
    results.push(true);
    console.log(`ok   ${name}: ${await action()}`);
  } catch (e) {
    results[results.length - 1] = false;
    console.log(`FAIL ${name}: ${e.message}`);
  }
}

function descendants(pid) {
  const children = fs
    .readdirSync(`/proc/${pid}/task`)
    .flatMap(task =>
      fs.readFileSync(`/proc/${pid}/task/${task}/children`, 'utf8').split(' ').filter(Boolean),
    );
  return children.flatMap(child => [child, ...descendants(child)]);
}

module.exports = async ({ worker, main, until, connect }) => {
  const handle = await main.run(
    `require('@electron/remote').getCurrentWindow().getNativeWindowHandle().readUInt32LE(0)`,
  );
  const child = await connect('child');

  await check('window class', async () => {
    const text = execFileSync('xprop', ['-id', String(handle), 'WM_CLASS'], { encoding: 'utf8' });
    const desktop = fs.readFileSync(
      path.join(__dirname, '../../package/streamlabs-desktop.desktop'),
      'utf8',
    );
    const expected = /StartupWMClass=(.*)/.exec(desktop)[1];
    if (!text.includes(`"${expected}"`))
      throw new Error(`${text.trim()}, desktop file has ${expected}`);
    return text.trim();
  });

  await check('window capture', async () => {
    const source = `${service('SourcesService')}.views.sources.find(s => s.name === 'T Window')`;
    const options = await worker.run(`(() => {
      const list = ${source}.getPropertiesFormData().find(p => p.name === 'capture_window');
      return list.options.map(o => ({ value: o.value, description: o.description }));
    })()`);
    const own = options.find(o => String(o.value).startsWith(String(handle)));
    if (!own) throw new Error(`own window is not among the ${options.length} listed`);
    await worker.run(`${source}.updateSettings({ capture_window: ${JSON.stringify(own.value)} })`);
    return until(
      'picture',
      () =>
        worker.run(
          `(() => { const s = ${source}; return s.width > 0 && s.width + 'x' + s.height; })()`,
        ),
      10,
    );
  });

  await check('NVIDIA recording', async () => {
    const folder = path.join(OUT, 'nvenc');
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder);
    const encoders = await worker.run(`(() => {
      const settings = ${service('SettingsService')};
      const p = settings.state.Output.formData.flatMap(c => c.parameters).find(p => p.name === 'StreamEncoder');
      return p.options.map(o => o.value);
    })()`);
    const encoder =
      encoders.find(e => /nvenc.*h264|h264.*nvenc/.test(e)) || encoders.find(e => /nvenc/.test(e));
    if (!encoder) throw new Error(`not offered: ${encoders}`);
    await worker.run(`(() => {
      const settings = ${service('SettingsService')};
      settings.setSettingValue('Output', 'StreamEncoder', ${JSON.stringify(encoder)});
      settings.setSettingValue('Output', 'FilePath', ${JSON.stringify(folder)});
    })()`);
    const recording = () =>
      worker.run(`${service('StreamingService')}.state.status.horizontal.recording`);
    await worker.run(`${service('StreamingService')}.toggleRecording()`);
    await until('recording', async () => (await recording()) === 'recording', 20);
    const file = await until(
      'recorded data',
      async () => {
        const name = fs.readdirSync(folder)[0];
        return (
          name && fs.statSync(path.join(folder, name)).size > 1000000 && path.join(folder, name)
        );
      },
      30,
    );
    await worker.run(`${service('StreamingService')}.toggleRecording()`);
    await until('end of recording', async () => (await recording()) === 'offline', 30);
    execFileSync(FFMPEG, ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-']);
    const log = fs.readFileSync(path.join(OUT, 'app.log'), 'utf8');
    if (!/'video-encoder-[^']*' \(\S*nvenc\S*\) created/.test(log))
      throw new Error('the engine did not use NVENC');
    return `${encoder}, offered: ${encoders.join(' ')}`;
  });

  await check('slobs:// link', async () => {
    await worker.run(
      `require('electron').ipcRenderer.on('protocolLink', (e, link) => { window.testLink = link; }); 0`,
    );
    const second = spawn(
      `/proc/${APP_PID}/exe`,
      [
        ...fs
          .readFileSync(`/proc/${APP_PID}/cmdline`, 'utf8')
          .split('\0')
          .slice(1)
          .filter(a => a && !/^--(remote-debugging-port|host-resolver)/.test(a)),
        'slobs://linux-test/path',
      ],
      {
        stdio: 'ignore',
        env: { ...process.env, SLOBS_CACHE_DIR, LD_LIBRARY_PATH: path.join(WORK, 'runtime-libs') },
      },
    );
    const exit = new Promise(resolve => second.on('exit', resolve));
    const link = await until('link in the first instance', () => worker.run('window.testLink'), 20);
    await exit;
    if (link !== 'slobs://linux-test/path') throw new Error(link);
    return link;
  });

  const childShows = async (name, open, pattern) =>
    check(name, async () => {
      await worker.run(open);
      const text = await until(
        'content',
        async () => {
          const shown = await child.run('document.body.innerText');
          return pattern.test(shown) && shown;
        },
        20,
      );
      await child.screenshot(`child-${name.replace(/\W+/g, '-')}.png`);
      return text.replace(/\s+/g, ' ').slice(0, 160);
    });
  await childShows('settings', `${service('SettingsService')}.showSettings('Output')`, /NVENC/);
  await childShows(
    'virtual webcam',
    `${service('SettingsService')}.showSettings('Virtual Webcam')`,
    /v4l2loopback|Start Virtual/,
  );
  await childShows('add source', `${service('SourcesService')}.showShowcase()`, /Window Capture/);
  await childShows(
    'source properties',
    `(() => { const s = ${service(
      'SourcesService',
    )}; s.showSourceProperties(s.views.sources.find(x => x.name === 'T Display').sourceId); })()`,
    /Screen|Cursor/i,
  );

  await check('engine crash is noticed', async () => {
    const engine = descendants(APP_PID).filter(
      pid => fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === 'obs64',
    );
    if (engine.length !== 1) throw new Error(`${engine.length} engines`);
    process.kill(Number(engine[0]), 'SIGKILL');
    await until(
      'report',
      async () => /was critical/.test(fs.readFileSync(path.join(OUT, 'app.log'), 'utf8')),
      15,
    );
    // The dialog is the only window with exactly this title
    return until(
      'restart dialog',
      async () =>
        /"Streamlabs Desktop": /.test(
          execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }),
        ) && 'restart dialog is shown',
      10,
    );
  });

  console.log(
    'errors of the child window:',
    [...new Set(child.errors)].filter(e => !/Failed to fetch/.test(e)).map(e => e.slice(0, 200)),
  );
  if (results.includes(false))
    throw new Error(`${results.filter(r => !r).length} of ${results.length} failed`);
};
