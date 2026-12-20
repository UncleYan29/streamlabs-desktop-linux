// Opens Windows scene collections as Linux copies, the first one through the menu.
// COLLECTIONS can name a SceneCollections folder whose Windows collections are tried as well.
const { execFileSync } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const service = name => `sm.getService('${name}').instance`;
const collections = service('SceneCollectionsService');

const node = (nodeType, items, schemaVersion = 1) => ({ schemaVersion, nodeType, items });

/** A collection as an older Windows version saved it, with a source for every conversion */
function windowsCollection(template) {
  const filter = (type, settings = {}) => ({ name: type, type, settings, enabled: true });
  const sources = [
    ['Game', 'game_capture', { capture_overlays: true }],
    ['Monitor', 'monitor_capture', { monitor: 0, capture_cursor: false }],
    ['Window', 'window_capture', { window: 'Title:Class:app.exe' }],
    ['Simple', 'screen_capture', { capture_source_list: 'monitor:0' }],
    [
      'Cam',
      'dshow_input',
      { res_type: 1, resolution: '1280x720', video_device_id: 'Cam:\\\\?\\usb' },
    ],
    [
      'Text',
      'text_gdiplus',
      {
        text: 'From Windows',
        font: { face: 'Arial', size: 40, flags: 0 },
        color: 0xff00ff,
        opacity: 50,
        custom_font: 'C:\\Users\\x\\Fonts\\Some.ttf',
      },
    ],
    [
      'Color',
      'color_source',
      { width: 100, height: 50 },
      [filter('color_filter'), filter('chroma_key_filter'), filter('nv_background_blur_filter')],
    ],
    ['Image', 'image_source', { file: 'C:\\Users\\x\\a.png' }],
    ['NDI', 'ndi_source', {}],
    ['Desktop Audio', 'wasapi_output_capture', { device_id: 'default' }, [], 1],
    [
      'Mic/Aux',
      'wasapi_input_capture',
      { device_id: '{0.0.1}.{abc}' },
      [filter('noise_suppress_filter', { method: 'nvafx' })],
      3,
    ],
  ].map(([name, type, settings, filters = [], channel]) => ({
    id: `test_${name}`,
    name,
    type,
    settings,
    channel,
    volume: 1,
    muted: channel === 3,
    filters: { items: filters },
    propertiesManager: 'default',
    propertiesManagerSettings: {},
  }));
  const root = JSON.parse(template);
  root.operatingSystem = 'win32';
  root.schemaVersion = 4;
  delete root.relativeCoordinates;
  root.sources = node('SourcesNode', sources, 4);
  const items = sources
    .filter(s => !s.channel)
    .map((source, i) => ({
      sceneNodeType: 'item',
      id: `item_${i}`,
      sourceId: source.id,
      x: i * 10,
      y: 20,
      scaleX: 0.5,
      scaleY: 0.5,
      visible: true,
      locked: false,
      rotation: 0,
      crop: { top: 0, bottom: 0, left: 0, right: 0 },
      hotkeys: node('HotkeysNode', [], 2),
      display: 'horizontal',
    }));
  root.scenes.items[0].sceneItems.items = items;
  root.transitions.transitions[0].type = 'motion_transition';
  return JSON.stringify(root);
}

const count = data => {
  const root = JSON.parse(data);
  return {
    sources: root.sources.items.length,
    items: root.scenes.items.flatMap(s => s.sceneItems.items).length,
  };
};

module.exports = async ({ worker, main, until }) => {
  await worker.run(`${service('OnboardingService')}.finish()`);
  // The welcome dialog of a first start would cover the question
  await main.run(
    `document.querySelectorAll('.ant-modal-root').forEach(m => (m.style.display = 'none'))`,
  );
  await until('first collection', () => worker.run(`${collections}.collectionLoaded`), 30);
  await worker.run(`${collections}.save()`);
  const state = await worker.run(`(() => {
    const c = ${collections};
    const show = c.showLinuxCopyReport.bind(c);
    c.showLinuxCopyReport = (name, report) => { window.report = report; if (name.startsWith('Test')) show(name, report); };
    return { folder: c.stateService.collectionsDirectory, id: c.activeCollection.id,
      data: c.stateService.readCollectionFile(c.activeCollection.id) };
  })()`);

  const tests = [{ id: 'test-windows', name: 'Test Windows', data: windowsCollection(state.data) }];
  if (process.env.COLLECTIONS) {
    const read = name =>
      fs.readFileSync(path.join(process.env.COLLECTIONS, `${name}.json`), 'utf8');
    JSON.parse(read('manifest'))
      .collections.filter(c => c.operatingSystem === 'win32' && !c.deleted)
      .forEach(c => tests.push({ id: c.id, name: c.name, data: read(c.id) }));
  }
  for (const test of tests) {
    await worker.run(`(() => {
      const s = ${collections}.stateService;
      s.writeDataToCollectionFile(${JSON.stringify(test.id)}, ${JSON.stringify(test.data)});
      s.ADD_COLLECTION(${JSON.stringify(test.id)}, ${JSON.stringify(
      test.name,
    )}, new Date().toISOString(), 'win32');
    })()`);
  }

  for (const test of tests) {
    if (test === tests[0]) {
      await main.run(`document.querySelector('[data-name="SceneSelectorDropdown"]').click()`);
      const entry = `document.querySelector('#sceneSelector [data-name="Test Windows"]')`;
      await until('menu', () => main.run(`!!${entry}`), 10);
      await main.screenshot('collections-menu.png');
      const logos = await main.run(
        `[...document.querySelectorAll('#sceneSelector [data-name] i.fab')].map(i => i.className)`,
      );
      assert(
        logos.some(l => /fa-linux/.test(l)) && !logos.some(l => /fa-apple/.test(l)),
        `logos: ${logos}`,
      );
      await main.run(`${entry}.click()`);
      const ok = `document.querySelector('.ant-modal-confirm .ant-btn-primary')`;
      await until('question', () => main.run(`!!${ok}`), 10);
      await main.screenshot('collections-question.png');
      await main.run(`${ok}.click()`);
    } else {
      await worker.run(
        `window.report = null; ${collections}.openAsLinuxCopy(${JSON.stringify(test.id)})`,
      );
    }
    await until(
      `copy of ${test.name}`,
      () => worker.run(`!!window.report && ${collections}.collectionLoaded`),
      60,
    );
    if (test === tests[0]) {
      // Its font file does not exist here, so it has to use a similar font
      await until(
        'visible text',
        () =>
          worker.run(
            `${service('SourcesService')}.views.sources.find(s => s.name === 'Text').width > 0`,
          ),
        10,
      );
    }
    const result = await worker.run(`(async () => {
      const c = ${collections};
      await c.save();
      await c.fileManagerService.flushAll();
      return { id: c.activeCollection.id, name: c.activeCollection.name, os: c.activeCollection.operatingSystem,
        blocked: c.coordinateMigrationBlockedCollectionId, report: window.report,
        sources: ${service(
          'SourcesService',
        )}.views.sources.filter(s => s.type !== 'scene').map(s => s.name + ' ' + s.type + ' ' + s.width + 'x' + s.height) };
    })()`);
    const saved = fs.readFileSync(path.join(state.folder, `${result.id}.json`), 'utf8');
    const removed = result.report.removed.length;
    console.log(
      `copy "${result.name}":`,
      JSON.stringify(count(test.data)),
      '->',
      JSON.stringify(count(saved)),
      JSON.stringify(result.report),
    );
    test.copy = { id: result.id, count: count(saved) };
    assert.strictEqual(result.name, `${test.name} (Linux)`);
    assert.strictEqual(result.os, 'linux');
    assert.strictEqual(result.blocked, null);
    const original = fs.readFileSync(path.join(state.folder, `${test.id}.json`), 'utf8');
    assert(original === test.data, 'the original was changed');
    if (test === tests[0]) {
      console.log(' ', result.sources.join('\n  '));
      assert.deepStrictEqual(result.report, {
        needSelection: ['Window', 'Cam', 'Mic/Aux'],
        removed: ['Color: nv_background_blur_filter', 'NDI'],
      });
      const root = JSON.parse(saved);
      const source = name => root.sources.items.find(s => s.name === name);
      assert.deepStrictEqual(
        source('Color').filters.items.map(f => f.type),
        ['color_filter', 'chroma_key_filter'],
      );
      assert.strictEqual(source('Game').type, 'game_capture');
      assert.strictEqual(source('Mic/Aux').filters.items[0].settings.method, 'rnnoise');
      assert.strictEqual(source('Text').settings.color1, 0x7fff00ff);
      assert.strictEqual(root.transitions.transitions[0].type, 'fade_transition');
      assert.deepStrictEqual(count(saved), { sources: 10, items: 8 });
      await until(
        'report',
        async () =>
          /"Streamlabs Desktop": /.test(
            execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }),
          ),
        10,
      );
    } else {
      // Nothing may disappear without being in the report
      assert.strictEqual(count(saved).sources + removed, count(test.data).sources);
      assert.strictEqual(removed, 0);
      assert.strictEqual(count(saved).items, count(test.data).items);
    }
    await main.screenshot(`collections-${test.id}.png`);
  }

  for (const test of tests) {
    const again = await worker.run(`(async () => {
      const c = ${collections};
      await c.load(${JSON.stringify(test.copy.id)});
      await c.save();
      await c.fileManagerService.flushAll();
      return c.stateService.readCollectionFile(c.activeCollection.id);
    })()`);
    assert.deepStrictEqual(count(again), test.copy.count, `${test.name} after switching`);
  }
  console.log(`${tests.length} collections converted, opened again without losses`);
};
