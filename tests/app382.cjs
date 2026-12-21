'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { indexedDB, IDBKeyRange } = require(process.env.DC_FAKE_IDB || 'fake-indexeddb'),
  { createCanvas, loadImage } = require(
    process.env.DC_CANVAS ||
      require.resolve('@napi-rs/canvas', {
        paths: [__dirname, process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
      }),
  );
const root = path.join(__dirname, '../dist'),
  html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'),
  dom = new JSDOM(html, {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  }),
  w = dom.window,
  doc = w.document,
  canvases = new WeakMap(),
  downloads = [],
  uiErrors = [];
w.addEventListener('error', (event) => uiErrors.push(event.error || event.message));
Object.assign(w, {
  TextEncoder,
  TextDecoder,
  Response,
  Blob,
  File,
  DecompressionStream,
  ReadableStream,
  indexedDB,
  IDBKeyRange,
  structuredClone,
});
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new w.Event('close'));
};
w.HTMLElement.prototype.getBoundingClientRect = function () {
  const width = this.id === 'editorCanvas' ? 340 : 600,
    height = this.id === 'timelineCanvas' ? 60 : this.id === 'timeTicksCanvas' ? 22 : 600;
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON() {
      return { width, height };
    },
  };
};
w.HTMLElement.prototype.getClientRects = function () {
  return [this.getBoundingClientRect()];
};
w.HTMLCanvasElement.prototype.getContext = function () {
  let state = canvases.get(this);
  if (!state) {
    const canvas = createCanvas(this.width || 1, this.height || 1),
      context = canvas.getContext('2d');
    state = {
      canvas,
      proxy: new Proxy(context, {
        get(target, key) {
          if (key === 'drawImage')
            return (image, ...args) => target.drawImage(canvases.get(image)?.canvas || image, ...args);
          const value = target[key];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, key, value) {
          target[key] = value;
          return true;
        },
      }),
    };
    canvases.set(this, state);
  }
  if (state.canvas.width !== this.width) state.canvas.width = this.width;
  if (state.canvas.height !== this.height) state.canvas.height = this.height;
  return state.proxy;
};
w.createImageBitmap = async (blob) => loadImage(Buffer.from(await blob.arrayBuffer()));
w.URL.createObjectURL = (blob) => {
  downloads.push(blob);
  return 'blob:https://fixture.invalid/' + downloads.length;
};
w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () {};
class AudioContextFixture {
  constructor() {
    this.start = Date.now();
    this.destination = {};
  }
  get currentTime() {
    return (Date.now() - this.start) / 1000;
  }
  createGain() {
    return { gain: { value: 1 }, connect() {} };
  }
  createAnalyser() {
    return {
      fftSize: 256,
      frequencyBinCount: 128,
      connect() {},
      getByteFrequencyData(array) {
        array.fill(0);
      },
    };
  }
  async decodeAudioData() {
    throw Error('Fixture intentionally uses silent playback');
  }
  async resume() {}
}
w.AudioContext = AudioContextFixture;
w.fetch = async (input) => {
  const url = new URL(input, w.location.href);
  if (url.origin !== 'https://fixture.invalid') throw Error('Offline test prevents external requests');
  const file = path.join(root, decodeURIComponent(url.pathname));
  if (!fs.existsSync(file)) return new Response('missing', { status: 404 });
  return new Response(fs.readFileSync(file));
};
const files = [...html.matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]);
for (const file of files)
  w.eval(
    fs.readFileSync(path.join(root, file), 'utf8') +
      (file === 'app.js'
        ? `
window.__unitCounter={total:()=>chartUnits(chart()),render:()=>{let seen=null;const original=skin.drawNumber;skin.drawNumber=function(c,text,...args){seen=text;return original.call(this,c,text,...args)};try{drawPreview();}finally{skin.drawNumber=original;}return seen;}};`
        : ''),
  );
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, message) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await wait(25);
  }
  throw Error('Timeout ' + message);
}

(async () => {
  try {
    await until(() => w.DC?.state && doc.getElementById('boot').hidden, 'boot');
    const $ = (id) => doc.getElementById(id);
    assert.equal(w.DC.currentChart.level, 17);
    assert.equal(w.__unitCounter.total(), 1900);
    w.DC.seek(10000);
    assert.equal(w.__unitCounter.render(), '1900');
    $('settingsBtn').click();
    assert(!doc.querySelector('[data-pref=unitModel]'));
    assert.deepEqual(
      [...doc.querySelector('[data-pref=targetFps]').options].map((o) => o.value),
      ['60', '120'],
    );
    $('webSettingsForm').querySelector('button[type=submit]').click();
    await until(() => !$('modal').open, 'settings commit');
    assert.equal($('totalUnits').textContent.replace(/,/g, ''), '1900');
    w.DC.seek(0);
    assert.equal(w.__unitCounter.render(), '0');
    const source = w.DCShow.rawChart(
      w.DCShow.parseTXT('1-0-3\nA-0-3\n4L180-0-3\n0R60-4\n', {
        bpm: 60,
        beginSeconds: 0,
        slot: 105,
        level: 0,
      }),
    );
    source.shownotes.find((n) => n.kind === 'slide').stack = 2;
    const manifest = {
        format: 'dc-show-package-1',
        song: { title: 'Live units', artist: 'Fixture' },
        charts: [source],
      },
      zip = w.DCCore.zipStore([
        { name: 'dc-show.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
      ]),
      input = $('chartFile'),
      before = w.DC.state.songs.length;
    Object.defineProperty(input, 'files', {
      value: [new File([zip], 'units.zip', { type: 'application/zip' })],
      configurable: true,
    });
    input.dispatchEvent(new w.Event('change'));
    await until(
      () => w.DC.state.songs.length === before + 1 && w.DC.currentChart.mode === 'show',
      'show import',
    );
    w.DC.seek(0.1);
    assert.equal(w.__unitCounter.render(), '4');
    w.DC.seek(0.5);
    assert.equal(w.__unitCounter.render(), '12');
    w.DC.seek(1.1);
    assert.equal(w.__unitCounter.render(), '24');
    w.DC.seek(10);
    assert.equal(w.__unitCounter.render(), String(w.__unitCounter.total()));
    w.DC.seek(0.5);
    assert.equal(w.__unitCounter.render(), '12');
    w.DC.seek(1.1);
    assert.equal(w.__unitCounter.render(), '24');
    assert.equal(w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').segments[0].angle, 180);
    assert.equal(w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').stack, 2);
    assert.equal(uiErrors.length, 0);
    console.log(
      'PASS v3.8.2 full app Canvas/DOM: reference1900, real settings changes, classic/show ongoing units, stacked chains, reverse seek and chart preservation. Offline only.',
    );
  } finally {
    dom.window.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
