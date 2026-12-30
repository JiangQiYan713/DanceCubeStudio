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
    return this.createBuffer(1, 240004, 48000);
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
    const $ = (id) => doc.getElementById(id);
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    assert.equal(
      doc.querySelector('.version').textContent,
      fs.readFileSync(path.join(__dirname, '../VERSION'), 'utf8').trim(),
    );
    const C = w.DCCore,
      audio = w.__qa.audio();
    const chart = C.validateChart({
        bpm: 60,
        offset: 0,
        audioName: 'local.wav',
        name: 'Press ownership QA',
        notes: [
          { id: 'h1', lane: 0, beat: 1, end: 2 },
          { id: 'h2', lane: 0, beat: 2.5, end: 3.5 },
          { id: 't', lane: 1, beat: 0.95, end: null },
          { id: 'h3', lane: 1, beat: 1, end: 2 },
        ],
      }),
      zip = C.zipStore([
        {
          name: 'test.mc',
          data: new TextEncoder().encode(
            JSON.stringify(C.toMC(chart, { title: 'Hold rules verification', artist: 'Synthetic' })),
          ),
        },
        { name: 'local.wav', data: new Uint8Array([1, 2, 3, 4]) },
      ]),
      count = w.DC.state.songs.length,
      file = $('chartFile');
    Object.defineProperty(file, 'files', {
      value: [new File([zip], 'ownership.zip', { type: 'application/zip' })],
      configurable: true,
    });
    file.dispatchEvent(new w.Event('change'));
    await until(
      () => w.DC.state.songs.length === count + 1 && w.DC.currentChart.name === 'Press ownership QA',
      'import',
    );
    const snapshot = JSON.stringify(w.DC.currentChart);
    const notes = [],
      judges = [],
      originalNote = w.DCPreview.drawClassicNote,
      originalJudge = w.DCPreview.drawJudgement;
    w.DCPreview.drawClassicNote = function (c, skin, l, item, options) {
      notes.push({ time: options.time, head: item.time, lane: item.n.lane, alpha: options.alpha });
      return originalNote.call(this, c, skin, l, item, options);
    };
    w.DCPreview.drawJudgement = function (c, skin, l, d, grade, options) {
      judges.push({ key: d.key, grade });
      return originalJudge.call(this, c, skin, l, d, grade, options);
    };
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup');
    // 6.21.1: without the count-in (it starts 4 beats before beat 0, here 2.3 s) the game starts 2 s early, as these timings expect
    $('playBeatSound').checked = false;
    $('playSetup').dispatchEvent(new w.Event('submit', { cancelable: true }));
    await until(() => $('playGame')?.dataset.state === 'playing', 'game');
    let start = audio.now;
    const key = (type, code) =>
      w.dispatchEvent(new w.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
    audio.now = start + 2.9;
    key('keydown', 'Digit1');
    key('keydown', 'Digit2');
    audio.now = start + 4.1;
    await until(
      () => $('playScore').textContent === '700',
      'one hold + earlier tap, no second note for same down',
    );
    assert(judges.some((r) => r.key === '1' && r.grade === 'perfect'));
    assert(judges.some((r) => r.key === '2' && r.grade === 'miss'));
    assert(!$('playJudgeImage'));
    assert(!$('playLiveJudge').querySelector('canvas,img'), 'external dynamic judgement is text-only');
    audio.now = start + 5.6;
    await until(
      () => $('playJudge-miss').textContent === '2',
      'continuous input cannot activate subsequent long',
    );
    assert.equal($('playScore').textContent, '700');
    key('keyup', 'Digit1');
    key('keyup', 'Digit2');
    $('playPause').click();
    $('playRetry').click();
    await until(() => $('playGame').dataset.state === 'playing', 'retry');
    start = audio.now;
    audio.now = start + 2.9;
    key('keydown', 'Digit1');
    audio.now = start + 3.75;
    key('keyup', 'Digit1');
    notes.length = 0;
    await until(() => $('playScore').textContent === '600', 'early Perfect on release');
    assert(judges.some((r) => r.key === '1' && r.grade === 'perfect'));
    assert(!notes.some((r) => r.lane === 0 && r.head === 1), 'completed long disappears before tail');
    assert(!doc.querySelector('[data-lane="0"]').classList.contains('pressed'));
    audio.now = start + 4.4;
    await until(() => notes.some((r) => r.lane === 0 && r.head === 2.5), 'next long remains visible');
    key('keydown', 'Digit1');
    audio.now = start + 5.5;
    key('keyup', 'Digit1');
    await until(() => $('playScore').textContent === '1,200', 'fresh down activates second long');
    assert.equal($('playJudge-perfect').textContent, '2');
    audio.now = start + 8;
    await until(() => $('playGame').dataset.state === 'finished', 'end');
    $('playOpenResult').click();
    $('playDownloadDetails').click();
    const csv = await downloads.at(-1).text();
    assert(csv.includes('Perfect'));
    assert.equal(JSON.stringify(w.DC.currentChart), snapshot, 'playtest leaves chart unchanged');
    $('playReturn').click();
    assert(!$('playGame'));
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS app press-bound scoring, earlier tap priority, no held carry-over, strict early Perfect and immediate disappearance, lane-local Perfect/Miss sprites, text-only external HUD, retry and chart immutability.',
    );
  } finally {
    w.DCPlayLab?.active() && doc.getElementById('playQuit')?.click();
    w.__qa?.pause();
    dom.window.close();
  }
})()
  .then(() => process.exit(0)) // timers of the closed page must not outlive the checks
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
