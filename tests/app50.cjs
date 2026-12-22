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
    this.now = 10;
    this.sampleRate = 48000;
    this.starts = [];
    this.stops = [];
    this.destination = {};
  }
  get currentTime() {
    return this.now;
  }
  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(length);
    return {
      duration: length / sampleRate,
      length,
      sampleRate,
      numberOfChannels: 1,
      getChannelData: () => data,
    };
  }
  createBufferSource() {
    const node = {
      buffer: null,
      playbackRate: { value: 1 },
      connect() {},
      disconnect() {},
      start: (when, offset) =>
        this.starts.push({ when, offset, buffer: node.buffer, rate: node.playbackRate.value }),
      stop: () => this.stops.push(node),
    };
    return node;
  }
  createGain() {
    return { gain: { value: 1 }, connect() {}, disconnect() {} };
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
    throw Error('Fixture intentionally uses silent music');
  }
  async resume() {}
}
w.AudioContext = AudioContextFixture;
const requests = [];
w.fetch = async (input) => {
  requests.push(String(input));
  const url = new URL(input, w.location.href);
  if (url.origin !== 'https://fixture.invalid') throw Error('Offline test prevents external requests');
  const file = path.join(root, decodeURIComponent(url.pathname));
  if (!fs.existsSync(file)) return new Response('missing', { status: 404 });
  return new Response(fs.readFileSync(file));
};
require('./load-app.cjs')(
  w,
  root,
  `
window.__unitCounter={total:()=>chartUnits(chart()),render:()=>{let seen=null;const original=skin.drawNumber;skin.drawNumber=function(c,text,...args){seen=text;return original.call(this,c,text,...args)};try{drawPreview();}finally{skin.drawNumber=original;}return seen;}};window.__qa={audio:getAudio,setMusic:b=>audioBuffer=b,geometry,draw:drawEditor,bottom:viewBottom,pause,showHooks,setAnalysis:a=>{analysis=a;drawDirty=true;},analysisDraw:drawAnalysis};`,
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
    const $ = (id) => doc.getElementById(id),
      C = w.DCCore,
      R = w.DCRecCore;
    assert.equal(
      doc.querySelector('.version').textContent,
      fs.readFileSync(path.join(__dirname, '../VERSION'), 'utf8').trim(),
    );
    assert($('recLabBtn'));
    const original = JSON.stringify(w.DC.state.songs);
    $('recLabBtn').click();
    await until(() => $('recLab'), 'lab');
    assert.equal($('recLab').dataset.step, '0');
    assert($('recVideo').required);
    assert($('recClassic').required);
    assert.equal($('recFPS').value, '');
    assert(!$('recSpeed'));
    $('recCancel').click();
    assert(!$('modal').open);
    assert.equal(JSON.stringify(w.DC.state.songs), original, 'cancel creates no songs');
    const ch = R.applyRhythm(
      R.transcribe(
        [
          { lane: 0, time: 1, type: 'head', confidence: 40, reasons: ['遮挡'], samples: 3, speed: 3.2 },
          { lane: 1, time: 2, type: 'head', confidence: 90, reasons: [], samples: 10, speed: 3.2 },
        ],
        { tempos: R.parseTempos('0,120'), firstAudio: 0.5, level: 17, tier: 3, fps: 60 },
      ),
    );
    const zip = C.zipStore([
        {
          name: 'rec.mc',
          data: new TextEncoder().encode(
            JSON.stringify(C.toMC(ch, { title: 'REC UI verification', artist: 'Synthetic' })),
          ),
        },
      ]),
      before = w.DC.state.songs.length,
      input = $('chartFile');
    Object.defineProperty(input, 'files', {
      value: [new File([zip], 'rec.zip', { type: 'application/zip' })],
      configurable: true,
    });
    input.dispatchEvent(new w.Event('change'));
    await until(() => w.DC.state.songs.length === before + 1, 'import REC');
    assert.equal(w.DC.currentChart.rec.status, 'pending');
    assert(!$('recReviewBar').hidden);
    assert($('recReviewSummary').textContent.includes('1 个'));
    assert(doc.querySelector('.rec-badge'));
    w.__qa.draw();
    $('recReviewBtn').click();
    assert($('recFinalize').disabled);
    assert.equal(doc.querySelectorAll('[data-rec-id]').length, 1);
    assert(doc.querySelector('[data-rec-restore]'));
    doc.querySelector('[data-rec-restore]').click();
    assert.equal(w.DC.currentChart.notes[0].beat, w.DC.currentChart.notes[0].rec.rawBeat);
    assert.equal(w.DC.currentChart.notes[0].rec.snapErrorMs, 0);
    doc.querySelector('[data-rec-beat]').value = '[1,0,4]';
    doc.querySelector('[data-rec-end]').value = '[2,0,4]';
    doc
      .querySelector('[data-rec-id]')
      .dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    assert.equal(R.unresolved(w.DC.currentChart).length, 0);
    assert.equal(w.DC.currentChart.notes[0].beat, 1);
    assert.equal(w.DC.currentChart.notes[0].end, 2);
    assert(!$('recFinalize').disabled);
    $('recFinalize').click();
    assert.equal(w.DC.currentChart.name, '大师17');
    assert.equal(w.DC.currentChart.rec.status, 'verified');
    assert(!doc.querySelector('.rec-badge'));
    assert(!$('modal').open);
    const mc = w.DC.toMC();
    assert.equal(mc.extra.dc_rec.status, 'verified');
    assert(mc.note.some((n) => n.extra?.dc_rec?.reviewed));
    $('undoBtn').click();
    await until(() => w.DC.currentChart.rec.status === 'pending', 'undo finalize');
    $('redoBtn').click();
    await until(() => w.DC.currentChart.rec.status === 'verified', 'redo finalize');
    w.DC.flushSave();
    await wait(200);
    const saved = ((v) => ({ ...v.skeleton, charts: Object.values(v.charts) }))(
      JSON.parse(w.localStorage.getItem('dc-studio-session-v3')),
    );
    assert(saved.charts.some((c) => c.rec?.status === 'verified'));
    assert.equal(uiErrors.length, 0);
    console.log(
      'PASS REC full-app entry/cancel, imported metadata/red-review state, per-note time/hold correction, finish gate, REC removal, export, undo/redo and persistence.',
    );
  } finally {
    w.__qa?.pause();
    dom.window.close();
  }
})()
  .then(() => process.exit(0)) // timers of the closed page must not outlive the checks
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
