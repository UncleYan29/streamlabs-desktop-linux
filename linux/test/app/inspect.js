// Connects to the app's windows over the Chromium debugging port
const fs = require('fs');
const path = require('path');

const { OUT, PORT, APP_PID } = process.env;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function appRuns() {
  try {
    process.kill(Number(APP_PID), 0);
    return true;
  } catch (e) {
    return false;
  }
}

async function until(what, check, seconds = 90) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (!appRuns()) throw new Error(`The app exited while waiting for ${what}`);
    const failure = /Received startup error.*/.exec(
      fs.readFileSync(path.join(OUT, 'app.log'), 'utf8'),
    );
    if (failure) throw new Error(failure[0]);
    const result = await check().catch(() => undefined);
    if (result) return result;
    await sleep(250);
  }
  throw new Error(`No ${what} after ${seconds} s`);
}

class Window {
  constructor(name, socket) {
    this.name = name;
    this.socket = socket;
    this.errors = [];
    this.pending = new Map();
    this.nextId = 1;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        this.pending.get(message.id)(message);
        this.pending.delete(message.id);
      } else if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        this.errors.push((details.exception && details.exception.description) || details.text);
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.errors.push(message.params.args.map(a => a.description || a.value).join(' '));
      }
    };
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise(resolve => {
      this.pending.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async run(expression) {
    const { result } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      const { exception, text } = result.exceptionDetails;
      throw new Error((exception && exception.description) || text);
    }
    return result.result.value;
  }

  async screenshot(file) {
    const { result } = await this.send('Page.captureScreenshot');
    fs.writeFileSync(path.join(OUT, file), Buffer.from(result.data, 'base64'));
  }
}

async function connect(name) {
  const target = await until(`${name} window`, async () => {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    return targets.find(
      t =>
        t.type === 'page' && !t.url.startsWith('devtools:') && t.url.includes(`windowId=${name}`),
    );
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const window = new Window(name, socket);
  await window.send('Runtime.enable');
  return window;
}

async function run() {
  const worker = await connect('worker');
  const main = await connect('main');
  const windows = { worker, main, until, sleep, connect };
  try {
    await until('finished start', () =>
      main.run(
        `!!document.querySelector('[data-name="title-bar"]') && !document.querySelector('.main-loading')`,
      ),
    );
    await sleep(3000);
    await main.screenshot('main.png');
    console.log('--- main window text');
    console.log((await main.run('document.body.innerText')).slice(0, 1500));
    if (process.argv[2]) await require(path.resolve(process.argv[2]))(windows);
  } finally {
    for (const window of [worker, main]) {
      console.log(`--- ${window.name} errors: ${window.errors.length}`);
      [...new Set(window.errors)].slice(0, 25).forEach(e => console.log('*', e.slice(0, 400)));
    }
  }
}

run().then(
  () => process.exit(0),
  error => {
    console.error(error.message);
    process.exit(1);
  },
);
