// Opens every settings page and adds every available source with its properties, and reports all errors
const service = name => `sm.getService('${name}').instance`;
const expected = /Failed to fetch|ResizeObserver loop|net::ERR/; // the tests have no internet

module.exports = async ({ worker, main, until, sleep, connect }) => {
  await worker.run(`${service('OnboardingService')}.finish()`);
  const child = await connect('child');
  const problems = [];
  const collect = what => {
    for (const window of [worker, main, child]) {
      const errors = [...new Set(window.errors)].filter(e => !expected.test(e));
      window.errors.length = 0;
      for (const error of errors) problems.push(`${what} [${window.name}] ${error.slice(0, 500)}`);
    }
  };
  collect('start');

  const pages = await worker.run(`${service('SettingsService')}.getCategories()`);
  for (const page of pages) {
    await worker.run(`${service('SettingsService')}.showSettings(${JSON.stringify(page)})`);
    await sleep(1200);
    const text = (await child.run('document.body.innerText')).replace(/\s+/g, ' ');
    console.log(`page ${page}: ${text.length} characters`);
    if (page === 'Audio') console.log('  ', text.slice(230, 900));
    await child.screenshot(`sweep-${page.replace(/\W+/g, '-')}.png`);
    collect(`page ${page}`);
  }

  const types = await worker.run(
    `${service('SourcesService')}.getAvailableSourcesTypesList().map(t => t.value)`,
  );
  console.log('types:', types.join(' '));
  for (const type of types.filter(t => t !== 'scene')) {
    try {
      await worker.run(`(() => {
        const item = ${service(
          'ScenesService',
        )}.views.activeScene.createAndAddSource('Sweep', ${JSON.stringify(
        type,
      )}, {}, { display: 'horizontal' });
        window.sweepItem = item;
        window.sweepId = item.sourceId;
        ${service('SourcesService')}.showSourceProperties(item.sourceId);
      })()`);
      await sleep(1500);
      const form = await worker.run(`${service(
        'SourcesService',
      )}.views.getSource(window.sweepId).getPropertiesFormData()
        .map(p => p.name + '=' + JSON.stringify(p.value) + (p.options ? '{' + p.options.map(o => o.description).join('|') + '}' : '')).join('; ')`);
      const shown = (await child.run('document.body.innerText')).replace(/\s+/g, ' ');
      console.log(`source ${type}: ${form.slice(0, 420)}\n    shown: ${shown.slice(0, 200)}`);
      await child.screenshot(`sweep-source-${type}.png`);
      await worker.run(
        `${service('WindowsService')}.closeChildWindow(); window.sweepItem.remove()`,
      );
    } catch (e) {
      problems.push(`source ${type}: ${e.message.slice(0, 400)}`);
    }
    await sleep(300);
    collect(`source ${type}`);
  }
  console.log(`PROBLEMS: ${problems.length}`);
  problems.forEach(p => console.log('!!', p));
};
