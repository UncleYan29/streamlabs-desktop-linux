// Global hotkey check. Run it on a private X server: linux/test/hotkeys/run.sh
const assert = require('assert');
const { execFile } = require('child_process');
const path = require('path');
const { promisify } = require('util');

const hook = require(process.env.HOOK_DIR);
const press = (...keys) =>
  promisify(execFile)('python3', ['-I', path.join(__dirname, 'press.py'), ...keys]).then(
    () => new Promise(resolve => setTimeout(resolve, 50)),
  );

const none = { alt: false, ctrl: false, shift: false, meta: false };
let seen = [];
const bind = (name, key, modifiers = {}, eventType = 'registerKeydown') => ({
  key,
  eventType,
  modifiers: { ...none, ...modifiers },
  callback: () => seen.push(name),
});
async function expect(title, keys, names) {
  seen = [];
  await press(...keys);
  assert.deepStrictEqual(seen, names, title);
  console.log(`PASS  ${title}`);
}

const SHIFT = 50;
const CTRL = 37;
const RCTRL = 105;
const ALT = 64;
const A = 38;
const F13 = 191;

(async () => {
  assert.strictEqual(hook.startHook(), true);
  assert.strictEqual(hook.startHook(), false);
  const plain = bind('a', 'KeyA');
  assert.strictEqual(hook.registerCallback(plain), true);
  assert.strictEqual(hook.registerCallback(plain), false);
  assert.strictEqual(hook.registerCallback(bind('x', 'NoSuchKey')), false);
  hook.registerCallback(bind('a up', 'KeyA', {}, 'registerKeyup'));
  hook.registerCallback(bind('ctrl+a', 'KeyA', { ctrl: true }));
  hook.registerCallback(bind('ctrl+shift+f13', 'F13', { ctrl: true, shift: true }));
  hook.registerCallback(bind('mouse4', 'X1MouseButton'));
  hook.registerCallback(bind('alt', 'AltLeft'));
  console.log('PASS  registration results');

  await expect('press and release', [`+${A}`, `-${A}`], ['a', 'a up']);
  await expect('ctrl picks the ctrl binding', [`+${CTRL}`, `+${A}`, `-${A}`, `-${CTRL}`], ['ctrl+a']);
  await expect('right ctrl counts too', [`+${RCTRL}`, `+${A}`, `-${A}`, `-${RCTRL}`], ['ctrl+a']);
  await expect('extra modifier blocks', [`+${SHIFT}`, `+${A}`, `-${A}`, `-${SHIFT}`], []);
  await expect('two modifiers', [`+${CTRL}`, `+${SHIFT}`, `+${F13}`, `-${F13}`, `-${SHIFT}`, `-${CTRL}`], ['ctrl+shift+f13']);
  await expect('mouse button', ['+b8', '-b8'], ['mouse4']);
  await expect('modifier bound on its own', [`+${ALT}`, `-${ALT}`], ['alt']);

  hook.unregisterCallback(plain);
  await expect('unregistered callback stays silent', [`+${A}`, `-${A}`], ['a up']);
  assert.strictEqual(hook.stopHook(), true);
  await expect('stopped hook stays silent', [`+${A}`, `-${A}`], []);
  hook.startHook();
  await expect('works after a restart', [`+${A}`, `-${A}`], ['a up']);
  hook.unregisterAllCallbacks();
  await expect('all unregistered', [`+${A}`, `-${A}`], []);
  console.log('RESULT: all passed');
})().catch(e => {
  console.error(e);
  process.exit(1);
});
// No explicit exit on success: the hook must not keep the process alive
