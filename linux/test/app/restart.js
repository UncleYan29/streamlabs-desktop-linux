// Second session with the same profile: the scenes of features.js have to be there
const { execFileSync } = require('child_process');
const path = require('path');

module.exports = async ({ worker, main, until }) => {
  const sources = await worker.run(
    `sm.getService('SourcesService').instance.views.sources.map(s => s.name + ' ' + s.type + ' ' + s.width + 'x' + s.height)`,
  );
  console.log('sources after restart:\n ', sources.join('\n  '));
  const missing = ['T Display', 'T Window', 'T Color', 'T Text', 'T Browser', 'T Tone', 'Desktop Audio', 'Mic/Aux']
    .filter(name => !sources.some(s => s.startsWith(name)));
  if (missing.length) throw new Error(`Missing after the restart: ${missing.join(', ')}`);
  console.log('items in scene:', await worker.run(
    `sm.getService('ScenesService').instance.views.activeScene.getItems().length`,
  ));

  // The welcome dialog of a first start hides the preview, so it is checked here
  await until('preview', () => main.run(`!document.querySelector('.ant-modal-wrap') && document.body.innerText.includes('T Display')`), 20);
  const handle = await main.run(
    `require('@electron/remote').getCurrentWindow().getNativeWindowHandle().readUInt32LE(0)`,
  );
  const shot = path.join(process.env.OUT, 'window.png');
  const script = path.join(__dirname, '../engine/window-shot.py');
  console.log('real window:', execFileSync('python3', ['-I', script, String(handle), shot], { encoding: 'utf8' }).trim());
};
