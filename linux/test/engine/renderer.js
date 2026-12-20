const { ipcRenderer } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const osnDir = process.env.OSN_DIR;
const outDir = process.env.OUT_DIR;
const keepOpen = Number(process.env.KEEP_OPEN || 4) * 1000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return true;
    await sleep(100);
  }
  return false;
}
const log = (...args) => ipcRenderer.send('log', args.join(' '));
let clicks = 0;
window.addEventListener('mousedown', () => clicks++);

const failures = [];
function check(name, ok, detail = '') {
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

function createVideo(osn) {
  const video = osn.VideoFactory.create();
  video.video = {
    fpsNum: 30, fpsDen: 1, baseWidth: 1280, baseHeight: 720, outputWidth: 1280, outputHeight: 720,
    outputFormat: 2 /* NV12 */, colorspace: 2 /* CS709 */, range: 1 /* Partial */,
    scaleType: 3 /* Bilinear */, fpsType: 2 /* Fractional */,
  };
  return video;
}

/** See devices.sh */
async function checkDevices(osn) {
  const pactl = (...args) =>
    new Promise((resolve, reject) =>
      execFile('pactl', args, (error, out) => (error ? reject(error) : resolve(out))),
    );
  // Which device a source records, by the name of its stream
  const recorded = async name => {
    const sources = (await pactl('list', 'short', 'sources')).split('\n').map(l => l.split('\t'));
    const streams = (await pactl('list', 'source-outputs')).split(/Source Output #/);
    const stream = streams.find(s => s.includes(`media.name = "${name}"`));
    const id = /Source: (\d+)/.exec(stream || '');
    return id ? (sources.find(s => s[0] === id[1]) || [])[1] : undefined;
  };
  const checkRecorded = async (what, name, device) => {
    let found;
    const ok = await until(async () => (found = await recorded(name).catch(() => undefined)) === device, 12000);
    check(what, ok, `${found}`);
  };

  createVideo(osn); // sources look for changes while there is video
  const desktop = osn.InputFactory.create('pulse_output_capture', 'desktop audio', {});
  const chosen = osn.InputFactory.create('pulse_output_capture', 'chosen', { device_id: 'headset.monitor' });
  const mic = osn.InputFactory.create('pulse_input_capture', 'mic', {});
  await checkRecorded('desktop audio records the default device', 'desktop audio', 'speakers.monitor');
  await checkRecorded('a chosen device is recorded', 'chosen', 'headset.monitor');
  await checkRecorded('the microphone is recorded', 'mic', 'mic');

  await pactl('set-default-sink', 'headset');
  await checkRecorded('desktop audio follows the default device', 'desktop audio', 'headset.monitor');

  const modules = (await pactl('list', 'short', 'modules')).split('\n');
  const headset = modules.find(m => m.includes('sink_name=headset'));
  await pactl('unload-module', headset.split('\t')[0]);
  await checkRecorded('desktop audio survives losing its device', 'desktop audio', 'speakers.monitor');
  await pactl('load-module', 'module-null-sink', 'sink_name=headset');
  await checkRecorded('a chosen device is used again when it is back', 'chosen', 'headset.monitor');

  // The server restarts with the devices of the pulse modules gone
  const folder = process.env.PRIVATE_SERVER;
  const server = fs.readdirSync('/proc').find(entry => {
    try {
      return (
        fs.readFileSync(`/proc/${entry}/comm`, 'utf8').trim() === 'pipewire-pulse' &&
        fs.readFileSync(`/proc/${entry}/environ`, 'utf8').includes(`XDG_RUNTIME_DIR=${folder}`)
      );
    } catch (e) {
      return false;
    }
  });
  process.kill(Number(server));
  await until(() => pactl('info').then(() => false, () => true), 5000);
  await until(() => pactl('info').then(() => true, () => false), 10000);
  await pactl('load-module', 'module-null-sink', 'sink_name=speakers');
  await pactl('set-default-sink', 'speakers');
  await checkRecorded('desktop audio returns after the sound server restarted', 'desktop audio', 'speakers.monitor');
  [desktop, chosen, mic].forEach(source => source.release());
}

async function main() {
  const osn = require(osnDir);
  const obs = osn.NodeObs;

  const exitCode = obs.IPC.host(`slobs-engine-test-${process.pid}`);
  check('obs64 starts', exitCode === 0, `code ${exitCode}`);
  obs.SetWorkingDirectory(osnDir);
  const init = obs.OBS_API_initAPI({
    language: 'en-US',
    appDataPath: path.join(outDir, 'slobs-client'),
    version: '0.0.0-test',
    crashServerUrl: '',
  });
  check('OBS API initialises', init === 0, `code ${init}`);
  // decklink needs the vendor's driver, as it does on Windows
  const failed = obs.OBS_API_getModuleLoadFailures().filter(f => f.module !== 'decklink');
  check('no plugin failed to load', failed.length === 0, JSON.stringify(failed));

  const inputs = osn.InputFactory.types();
  log('input types:', inputs.join(', '));
  for (const id of ['xshm_input', 'xcomposite_input', 'pulse_input_capture', 'browser_source', 'ffmpeg_source']) {
    check(`source ${id}`, inputs.includes(id));
  }
  const mics = obs.OBS_settings_getInputAudioDevices();
  const speakers = obs.OBS_settings_getOutputAudioDevices();
  log('audio inputs:', JSON.stringify(mics));
  log('audio outputs:', JSON.stringify(speakers));
  log('video devices:', JSON.stringify(obs.OBS_settings_getVideoDevices()));
  check('lists audio outputs', speakers.length > 0);

  // Audio still arrives for a moment after a source is gone, which once crashed the engine.
  // The first source keeps the connection to the sound server open.
  const keeper = osn.InputFactory.create('pulse_output_capture', 'keeper', {});
  for (let round = 0; round < 40; round++) {
    const sources = [0, 1, 2, 3, 4, 5].map(i =>
      osn.InputFactory.create(i % 2 ? 'pulse_input_capture' : 'pulse_output_capture', `audio-${round}-${i}`, {}),
    );
    await sleep(30 + round);
    // A changed device restarts the stream
    sources.slice(0, 3).forEach(source => source.update({ device_id: 'default' }));
    sources.forEach(source => source.release());
  }
  await sleep(200);
  check('audio sources can be removed while they record', keeper.name === 'keeper' && osn.InputFactory.types().length > 0);
  keeper.release();
  if (process.env.PRIVATE_SERVER) await checkDevices(osn);
  if (process.env.ONLY_AUDIO) return ipcRenderer.send('done', failures.length ? 1 : 0);

  const video = createVideo(osn);

  const scene = osn.SceneFactory.create('test-scene');
  const colour = osn.InputFactory.create('color_source', 'colour', { color: 0xff2080ff, width: 1280, height: 720 });
  const page = osn.InputFactory.create('browser_source', 'page', {
    url: 'data:text/html,<body style="background:%2300aa44;color:white;font:80px sans-serif">CEF <span id=t></span><script>setInterval(()=>t.textContent=Date.now()%25100000,50)</script>',
    width: 600, height: 300,
  });
  const screen = osn.InputFactory.create('xshm_input', 'screen', {});
  scene.add(colour).video = video;
  const screenItem = scene.add(screen);
  screenItem.video = video;
  screenItem.scale = { x: 0.3, y: 0.3 };
  screenItem.position = { x: 660, y: 20 };
  const pageItem = scene.add(page);
  pageItem.video = video;
  pageItem.position = { x: 20, y: 380 };
  osn.Global.setOutputSource(0, scene);
  const desktopAudio = osn.InputFactory.create('pulse_output_capture', 'desktop', {
    device_id: process.env.AUDIO_DEVICE || 'default',
  });
  osn.Global.setOutputSource(1, desktopAudio);

  const handle = Buffer.from(await ipcRenderer.invoke('handle'));
  log(`window handle: ${handle.length} bytes`);
  obs.OBS_content_createDisplay(handle, 'preview', 0, false, video);
  obs.OBS_content_moveDisplay('preview', 20, 60);
  obs.OBS_content_resizeDisplay('preview', 960, 540);
  const text = osn.InputFactory.create('text_ft2_source', 'text', {
    text: 'Text', custom_font: 'missing.ttf', font: { face: 'Arial', size: 40, flags: 0 },
  });
  check('text without its font file is visible', await until(() => text.width > 0), `${text.width}x${text.height}`);
  text.release();
  check('screen capture has a size', await until(() => screen.width > 0), `${screen.width}x${screen.height}`);
  let fps = 0;
  const rendering = await until(() => (fps = obs.OBS_API_getPerformanceStatistics().frameRate) > 25);
  check('renders frames', rendering, `${fps} fps`);

  // The preview is a native window over the page, so look at the real window contents
  const shot = async name => ipcRenderer.invoke('capture', path.join(outDir, name));
  await sleep(1000);
  const first = await shot('preview-1.png');
  const orange = ([red, green, blue]) => red > 200 && green > 90 && green < 170 && blue < 90;
  check('preview shows the scene', orange(first.point), `rgb(${first.point})`);
  await sleep(500);
  const second = await shot('preview-2.png');
  check('preview is live', first.hash !== second.hash);

  for (const encoder of (process.env.ENCODERS || 'obs_x264').split(',')) {
    const recording = osn.AdvancedRecordingFactory.create();
    recording.path = outDir;
    recording.format = 'mkv';
    recording.fileFormat = encoder;
    recording.overwrite = true;
    recording.noSpace = false;
    recording.video = video;
    recording.videoEncoder = osn.VideoEncoderFactory.create(encoder, `enc-${encoder}`);
    osn.AudioTrackFactory.setAtIndex(osn.AudioTrackFactory.create(160, 'track1'), 1);
    recording.mixer = 1;
    const signals = [];
    recording.signalHandler = signal => signals.push(signal);
    recording.useStreamEncoders = false;
    recording.start();
    await sleep(5000);
    recording.stop();
    await until(() => signals.some(s => s.signal === 'wrote'));
    const last = recording.lastFile();
    const bad = signals.filter(s => s.code);
    check(`records with ${encoder}`, bad.length === 0 && fs.existsSync(last) && fs.statSync(last).size > 50000,
      `${last} ${fs.existsSync(last) ? fs.statSync(last).size : 0} bytes ${JSON.stringify(bad)}`);
  }

  await sleep(keepOpen);
  obs.OBS_content_resizeDisplay('preview', 480, 270);
  await sleep(500);
  const small = await shot('preview-small.png');
  check('preview follows a resize', !orange(small.point), `rgb(${small.point})`);
  log(`clicks seen by the page: ${clicks}`);

  obs.OBS_content_destroyDisplay('preview');
  for (const item of scene.getItems()) item.remove();
  osn.Global.setOutputSource(0, null);
  osn.Global.setOutputSource(1, null);
  scene.release();
  for (const input of [colour, page, screen, desktopAudio]) input.release();
  video.destroy();
  obs.InitShutdownSequence();
  obs.OBS_service_removeCallback();
  obs.IPC.disconnect();
  const obs64Running = () =>
    new Promise(resolve =>
      execFile('ps', ['-o', 'stat=,comm=', '--ppid', String(process.pid)], (_e, out) =>
        resolve(out.split('\n').some(line => /^[^Z]\S*\s+obs64/.test(line))),
      ),
    );
  check('obs64 exits', await until(async () => !(await obs64Running()), 15000));
  log(failures.length ? `RESULT: ${failures.length} failed` : 'RESULT: all passed');
  ipcRenderer.send('done', failures.length ? 1 : 0);
}

main().catch(e => {
  log(`ERROR ${e.stack}`);
  ipcRenderer.send('done', 1);
});
