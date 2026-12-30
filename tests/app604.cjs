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
        name: 'Results QA',
        notes: [
          { id: 'tap1', lane: 0, beat: 1, end: null },
          { id: 'short', lane: 1, beat: 1, end: 1.1 },
          { id: 'tap2', lane: 2, beat: 2, end: null },
        ],
      }),
      zip = C.zipStore([
        {
          name: 'test.mc',
          data: new TextEncoder().encode(
            JSON.stringify(C.toMC(chart, { title: 'Results verification', artist: 'Synthetic' })),
          ),
        },
        { name: 'local.wav', data: new Uint8Array([1, 2, 3, 4]) },
      ]),
      count = w.DC.state.songs.length,
      file = $('chartFile');
    Object.defineProperty(file, 'files', {
      value: [new File([zip], 'results.zip', { type: 'application/zip' })],
      configurable: true,
    });
    file.dispatchEvent(new w.Event('change'));
    await until(
      () => w.DC.state.songs.length === count + 1 && w.DC.currentChart.name === 'Results QA',
      'import',
    );
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup');
    const rows = (key) => [...doc.querySelectorAll('[data-property="' + key + '"]')],
      input = (id, value) => {
        $(id).value = value;
        $(id).dispatchEvent(new w.Event('input'));
      };
    assert($('playSyncSize').checked && $('playSyncDistance').checked);
    assert(rows('size').every((e) => e.disabled && e.value === '3.5'));
    assert(rows('distance').every((e) => e.disabled && e.value === '1'));
    assert.equal($('playPadFeedback').value, '0');
    input('playAllSize', '3');
    assert(!$('playStart').disabled, 'tap zones may overlap');
    input('playSlideSize', '6');
    assert($('playStart').disabled);
    assert($('playError').textContent.includes('滑动判定区重叠'));
    input('playSlideSize', '1.6');
    input('playSlideStretch', '80');
    assert(!$('playStart').disabled);
    assert.equal($('playSlideStretchValue').textContent, '80%');
    input('playAllDistance', '2');
    assert(!$('playStart').disabled);
    assert(rows('size').every((e) => e.value === '3'));
    assert(rows('distance').every((e) => e.value === '2'));
    $('playSyncSize').click();
    assert(rows('size').every((e) => !e.disabled));
    assert($('playAllSize').disabled);
    rows('size')[0].value = '2.5';
    rows('size')[0].dispatchEvent(new w.Event('input'));
    assert.equal(rows('size')[1].value, '3');
    $('playSyncSize').click();
    assert(rows('size').every((e) => e.value === '3' && e.disabled));
    input('playAllDistance', '0');
    assert($('playStart').disabled);
    $('playResetLayout').click();
    assert(!$('playStart').disabled);
    assert(rows('distance').every((e) => e.value === '1'));
    input('playPadFeedback', '45');
    assert.equal($('playPadFeedbackValue').textContent, '45%');
    // 6.21.1: without the count-in (it starts 4 beats before beat 0, here 2.3 s) the game starts 2 s early, as these timings expect
    $('playBeatSound').checked = false;
    $('playSetup').dispatchEvent(new w.Event('submit', { cancelable: true }));
    await until(() => $('playGame')?.dataset.state === 'playing', 'game');
    assert.equal($('playGame').style.getPropertyValue('--pad-feedback'), '0.45');
    let start = audio.now;
    const key = (type, code) =>
      w.dispatchEvent(new w.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
    const tap = (code, time) => {
      audio.now = start + 2 + time;
      key('keydown', code);
      key('keyup', code);
    };
    tap('Digit1', 0.97);
    tap('Digit2', 1);
    tap('Digit3', 2.07);
    audio.now = start + 8;
    await until(() => $('playGame').dataset.state === 'finished', 'FC finish');
    assert.equal($('playClearBanner').textContent, 'FullCombo');
    assert.equal($('playRank').textContent, 'SS');
    assert($('playRank').classList.contains('glow'));
    assert(!$('playResultImage'), 'badge appears before score image');
    $('playOpenResult').click();
    assert($('playResultChart').hidden);
    assert(!$('playCover').querySelector('table'), 'no 200-row table');
    const image = $('playResultImage');
    assert.equal(image.width, 1000);
    $('playLoadChart').click();
    assert(!$('playResultChart').hidden);
    assert($('playLoadChart').hidden);
    assert($('playChartPan').disabled);
    input('playChartZoom', '100');
    assert(!$('playChartPan').disabled);
    input('playChartPan', '2');
    assert(doc.querySelector('[data-chart-range]').textContent.includes('3～3'));
    const canvas = $('playChartCanvas');
    canvas.dispatchEvent(new w.MouseEvent('click', { bubbles: true, clientX: 200, clientY: 150 }));
    assert($('playChartInfo').textContent.includes('(3, 70.00ms)'));
    assert($('playChartInfo').textContent.includes('延后'));
    canvas.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    assert($('playChartInfo').textContent.includes('(1, 30.00ms)'));
    assert($('playChartInfo').textContent.includes('提前'));
    $('playDownloadDetails').click();
    const csv = await downloads.at(-1).text();
    assert(csv.includes('bonus_seconds,effective_held_seconds'));
    assert(csv.includes('Great'));
    $('playRetry').click();
    await until(() => $('playGame').dataset.state === 'playing', 'AP retry');
    start = audio.now;
    tap('Digit1', 1);
    tap('Digit2', 1);
    tap('Digit3', 2);
    audio.now = start + 8;
    await until(() => $('playGame').dataset.state === 'finished', 'AP finish');
    assert.equal($('playClearBanner').textContent, 'AllPerfect');
    assert.equal($('playRank').textContent, 'SSS');
    $('playOpenResult').click();
    $('playLoadChart').click();
    input('playChartZoom', '100');
    input('playChartPan', '1');
    $('playChartCanvas').dispatchEvent(
      new w.MouseEvent('click', { bubbles: true, clientX: 200, clientY: 150 }),
    );
    assert($('playChartInfo').textContent.includes('(2, 0.00%)'));
    $('playRetry').click();
    await until(() => $('playGame').dataset.state === 'playing', 'miss retry');
    audio.now += 8;
    await until(() => $('playGame').dataset.state === 'finished', 'D finish');
    assert.equal($('playRank').textContent, 'D');
    assert(!$('playClearBanner'));
    $('playOpenResult').click();
    $('playLoadChart').click();
    $('playChartCanvas').dispatchEvent(
      new w.MouseEvent('click', { bubbles: true, clientX: 120, clientY: 150 }),
    );
    assert($('playChartInfo').textContent.includes('100ms+'));
    $('playReturn').click();
    assert(!$('playGame'));
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS app global locks/sync, >2 sizes and overlap guard, new zone defaults, independent feedback opacity, short-tap Perfect, FC/AP pre-result banners, D/SS/SSS, lazy dual-axis bars, zoom/pan/click/keyboard inspection, bonus CSV and cleanup.',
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
