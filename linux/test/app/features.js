// First session: builds a scene, records it and streams it to an RTMP server on this machine
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.env.OUT;
const WORK = process.env.WORK || path.join(__dirname, '../../.work');
const FFMPEG = path.join(WORK, 'tools/ffmpeg-pkg/usr/bin/ffmpeg');
const STREAM = path.join(OUT, 'stream.flv');
const RECORDINGS = path.join(OUT, 'recordings');
const service = name => `sm.getService('${name}').instance`;

function inspectMedia(file) {
  // Decodes everything, so a damaged file shows up as an error
  const script = `"${FFMPEG}" -hide_banner -nostats -i "${file}" -af volumedetect -f null - 2>&1`;
  const log = execFileSync('sh', ['-c', script], { encoding: 'utf8' });
  return log
    .split('\n')
    .filter(line => /Duration|Stream #0.*(Video|Audio)|frame=|max_volume|rror|nvalid/.test(line))
    .map(line => line.trim())
    .join('\n  ');
}

module.exports = async ({ worker, main, until }) => {
  fs.rmSync(RECORDINGS, { recursive: true, force: true });
  fs.rmSync(STREAM, { force: true });
  fs.mkdirSync(RECORDINGS, { recursive: true });

  await worker.run(`${service('OnboardingService')}.finish()`);
  await until('audio sources', () =>
    worker.run(`${service('SourcesService')}.views.sources.some(s => s.name === 'Mic/Aux')`),
  );
  console.log(
    'available sources:',
    await worker.run(`${service('SourcesService')}.getAvailableSourcesTypes().join(' ')`),
  );
  await worker.run(`(() => {
    const sources = ${service('SourcesService')};
    sources.views.sources.filter(s => s.name === 'Mic/Aux').forEach(s => sources.setMuted(s.sourceId, true));
    const scene = ${service('ScenesService')}.views.activeScene;
    const display = { display: 'horizontal' };
    scene.createAndAddSource('T Display', 'xshm_input', {}, display);
    scene.createAndAddSource('T Window', 'xcomposite_input', {}, display);
    scene.createAndAddSource('T Color', 'color_source', { width: 300, height: 200, color: 0xff0000ff }, display);
    scene.createAndAddSource('T Text', 'text_ft2_source', { text: 'Linux text' }, display);
    scene.createAndAddSource('T Browser', 'browser_source',
      { url: 'data:text/html,<body style="background:lime">browser</body>', width: 320, height: 240 }, display);
    scene.createAndAddSource('T Tone', 'ffmpeg_source',
      { is_local_file: true, local_file: ${JSON.stringify(
        path.join(WORK, 'tone.wav'),
      )}, looping: true }, display);
  })()`);
  await until(
    'source sizes',
    () =>
      worker.run(`['T Display', 'T Color', 'T Text', 'T Browser'].every(n =>
        ${service('SourcesService')}.views.sources.find(s => s.name === n).width > 0)`),
    20,
  );
  console.log(
    'sources:',
    await worker.run(
      `${service(
        'SourcesService',
      )}.views.sources.map(s => s.name + ' ' + s.type + ' ' + s.width + 'x' + s.height).join('\\n  ')`,
    ),
  );

  const server = spawn(
    FFMPEG,
    [
      '-y',
      '-loglevel',
      'error',
      '-listen',
      '1',
      '-i',
      'rtmp://127.0.0.1:19350/live/test',
      '-c',
      'copy',
      STREAM,
    ],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
  const serverExit = new Promise(resolve => server.on('exit', resolve));
  try {
    console.log(
      'encoder:',
      await worker.run(`(() => {
      const settings = ${service('SettingsService')};
      settings.setSettingValue('General', 'KeepRecordingWhenStreamStops', true);
      settings.setSettingValue('Output', 'FilePath', ${JSON.stringify(RECORDINGS)});
      ${service('StreamSettingsService')}.setSettings({
        streamType: 'rtmp_custom', server: 'rtmp://127.0.0.1:19350/live', key: 'test',
        warnBeforeStartingStream: false, warnBeforeStoppingStream: false,
      });
      const output = settings.state.Output.formData;
      return ['Mode', 'StreamEncoder', 'RecEncoder', 'RecFormat', 'FilePath'].map(name =>
        name + '=' + (output.flatMap(c => c.parameters).find(p => p.name === name) || {}).value).join(' ');
    })()`),
    );
    const status = () =>
      worker
        .run(`JSON.stringify(${service('StreamingService')}.state.status.horizontal)`)
        .then(JSON.parse);

    await worker.run(`${service('StreamingService')}.toggleRecording()`);
    await until('recording', async () => (await status()).recording === 'recording', 20);
    await worker.run(`${service('StreamingService')}.toggleStreaming(undefined, true)`);
    await until('live stream', async () => (await status()).streaming === 'live', 30);
    await until('stream data', async () => fs.statSync(STREAM).size > 1500000, 40);
    console.log(
      'performance:',
      await worker.run(`JSON.stringify(${service('PerformanceService')}.state)`),
    );
    await worker.run(`${service('StreamingService')}.toggleStreaming()`);
    await until('end of stream', async () => (await status()).streaming === 'offline', 30);
    const { recording } = await status();
    if (recording !== 'recording') throw new Error(`Recording is ${recording} after the stream`);
    await worker.run(`${service('StreamingService')}.toggleRecording()`);
    await until('end of recording', async () => (await status()).recording === 'offline', 30);
    await serverExit;
  } finally {
    server.kill();
  }

  const recordings = fs.readdirSync(RECORDINGS).map(f => path.join(RECORDINGS, f));
  if (!recordings.length) throw new Error('No recording was written');
  [STREAM, ...recordings].forEach(f => console.log(`${path.basename(f)}:\n  ${inspectMedia(f)}`));
  await main.screenshot('main-after.png');
  // Closing the window the normal way is what saves the scenes
  await main.run(`setTimeout(() => require('@electron/remote').getCurrentWindow().close(), 0); 0`);
  const closed = Date.now();
  await until('exit', async () => false, 30).catch(e => {
    if (!/exited/.test(e.message)) throw e;
  });
  console.log(`closed normally in ${Date.now() - closed} ms`);
};
