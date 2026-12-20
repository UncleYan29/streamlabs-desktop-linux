// Second session with the same profile: the scenes of features.js have to be there
const { execFileSync } = require('child_process');
const path = require('path');

module.exports = async ({ worker, main, until }) => {
  const sources = await worker.run(
    `sm.getService('SourcesService').instance.views.sources.map(s => s.name + ' ' + s.type + ' ' + s.width + 'x' + s.height)`,
  );
  console.log('sources after restart:\n ', sources.join('\n  '));
  const missing = [
    'T Display',
    'T Window',
    'T Color',
    'T Text',
    'T Browser',
    'T Tone',
    'Desktop Audio',
    'Mic/Aux',
  ].filter(name => !sources.some(s => s.startsWith(name)));
  if (missing.length) throw new Error(`Missing after the restart: ${missing.join(', ')}`);
  console.log(
    'items in scene:',
    await worker.run(`sm.getService('ScenesService').instance.views.activeScene.getItems().length`),
  );

  // The welcome dialog of a first start hides the preview, so it is checked here
  await until(
    'preview',
    () =>
      main.run(
        `!document.querySelector('.ant-modal-wrap') && document.body.innerText.includes('T Display')`,
      ),
    20,
  );
  const handle = await main.run(
    `require('@electron/remote').getCurrentWindow().getNativeWindowHandle().readUInt32LE(0)`,
  );
  const shot = path.join(process.env.OUT, 'window.png');
  const script = path.join(__dirname, '../engine/window-shot.py');
  execFileSync('python3', ['-I', script, String(handle), shot]);

  // The native preview has to be exactly where the page leaves room for it
  async function checkPosition(state) {
    let last = '';
    await until(
      `aligned preview (${state})`,
      async () => {
        const page = await main.run(`(() => {
        const r = document.querySelector('.display').getBoundingClientRect();
        return [r.left, r.top, r.width, r.height].map(v => v * devicePixelRatio);
      })()`);
        const xprop = execFileSync('xprop', ['-id', String(handle), '_GTK_FRAME_EXTENTS'], {
          encoding: 'utf8',
        });
        const border = xprop.includes('=')
          ? xprop.split('=')[1].split(',').map(Number)
          : [0, 0, 0, 0];
        const tree = execFileSync('xwininfo', ['-id', String(handle), '-children'], {
          encoding: 'utf8',
        });
        const previews = [...tree.matchAll(/(\d+)x(\d+)\+(-?\d+)\+(-?\d+) /g)].map(m => {
          const [width, height, x, y] = m.slice(1).map(Number);
          return [x - border[0], y - border[2], width, height];
        });
        last = `page ${page.map(Math.round)}, native ${previews.join(' | ')}, border ${border}`;
        return previews.some(p => p.every((v, i) => Math.abs(v - page[i]) <= 1));
      },
      10,
    ).catch(e => {
      throw new Error(`${e.message}: ${last}`);
    });
    console.log(`preview aligned (${state}): ${last}`);
  }
  const win = `require('@electron/remote').getCurrentWindow()`;
  await checkPosition('normal');
  await main.run(`${win}.maximize()`);
  await until('maximized window', () => main.run(`${win}.isMaximized()`), 10);
  await checkPosition('maximized');
  await main.run(`${win}.unmaximize()`);
  await until('restored window', () => main.run(`!${win}.isMaximized()`), 10);
  await checkPosition('restored');
};
