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
    assert($('recLabBtn').textContent.includes('开发中'));
    assert($('playLabBtn'));
    const C = w.DCCore,
      chart = C.validateChart({
        bpm: 120,
        timings: [],
        effects: [],
        offset: 0,
        audioName: 'local.wav',
        name: 'Classic QA',
        level: 12,
        tier: 2,
        notes: [
          { id: 'a', lane: 0, beat: 2, end: null },
          { id: 'b', lane: 0, beat: 4, end: null },
          { id: 'h', lane: 1, beat: 2, end: 6 },
          { id: 'fake', lane: 2, beat: 3, end: 3 },
        ],
      }),
      mc = C.toMC(chart, { title: 'Playtest QA', artist: 'Synthetic' }),
      zip = C.zipStore([
        { name: 'test.mc', data: new TextEncoder().encode(JSON.stringify(mc)) },
        { name: 'local.wav', data: new Uint8Array([1, 2, 3, 4]) },
      ]),
      file = $('chartFile'),
      before = w.DC.state.songs.length;
    Object.defineProperty(file, 'files', {
      value: [new File([zip], 'playtest.zip', { type: 'application/zip' })],
      configurable: true,
    });
    file.dispatchEvent(new w.Event('change'));
    await until(
      () => w.DC.state.songs.length === before + 1 && w.DC.currentChart.name === 'Classic QA',
      'import',
    );
    const chartSnapshot = () =>
      JSON.stringify(w.DC.state.songs.map((s) => ({ id: s.id, song: s.song, charts: s.charts })));
    // 6.14.0: songs that are not open hold chart stubs; all are loaded (and pinned) before comparing.
    for (const s of w.DC.state.songs) {
      w.DCCharts.pin(s.id, 'test');
      await w.DCCharts.ensure(s.id);
    }
    const snapshot = chartSnapshot();
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup loaded');
    assert.equal(doc.querySelectorAll('[data-pad]').length, 12);
    assert.equal($('playSong').value, w.DC.state.activeSongId);
    assert($('playSelection').textContent.includes('13 物量'));
    $('playRange').value = 'part';
    $('playRange').dispatchEvent(new w.Event('change'));
    assert(!$('playStart').disabled, 'fractional duration defaults to a valid practice end');
    $('playFrom').value = '1.5';
    $('playTo').value = '2.5';
    $('playFrom').dispatchEvent(new w.Event('input'));
    assert($('playSelection').textContent.includes('7 物量'));
    assert(!$('playRangeFields').hidden);
    $('playTo').value = '1';
    $('playTo').dispatchEvent(new w.Event('input'));
    assert($('playStart').disabled);
    assert($('playError').textContent.includes('区间'));
    $('playRange').value = 'full';
    $('playRange').dispatchEvent(new w.Event('change'));
    $('playMode').value = 'custom';
    $('playMode').dispatchEvent(new w.Event('change'));
    const inner = doc.querySelector('[data-window="0"]');
    inner.value = '60';
    inner.dispatchEvent(new w.Event('input'));
    $('playSetup').dispatchEvent(new w.Event('submit', { cancelable: true }));
    assert($('playError').textContent.includes('递增'));
    assert(!$('playGame'));
    $('playMode').value = 'standard';
    $('playMode').dispatchEvent(new w.Event('change'));
    const binds = doc.querySelectorAll('[data-bind]');
    binds[0].dispatchEvent(
      new w.KeyboardEvent('keydown', { key: '2', code: 'Digit2', bubbles: true, cancelable: true }),
    );
    $('playSetup').dispatchEvent(new w.Event('submit', { cancelable: true }));
    assert($('playError').textContent.includes('不同的热键'));
    $('playResetLayout').click();
    const oldTool = doc.querySelector('[data-tool].active')?.dataset.tool;
    // 6.21.1: without the count-in (it starts 4 beats before beat 0, here 2.3 s) the game starts 2 s early, as these timings expect
    $('playBeatSound').checked = false;
    $('playSetup').dispatchEvent(new w.Event('submit', { cancelable: true }));
    await until(() => $('playGame')?.dataset.state === 'playing', 'game loading');
    assert(!$('modal').open);
    assert.equal(doc.querySelectorAll('.play-touch-pad').length, 6);
    const audio = w.__qa.audio(),
      start = audio.currentTime;
    const key = (type, code) =>
      w.dispatchEvent(
        new w.KeyboardEvent(type, { code, key: code.replace('Digit', ''), bubbles: true, cancelable: true }),
      );
    audio.now = start + 3;
    key('keydown', 'Digit1');
    key('keydown', 'Digit2');
    assert.equal($('playScore').textContent, '0', 'HUD updates on a render');
    assert.equal($('playPotential').textContent, '100.00%', 'best possible result starts at 100.00%');
    assert.equal($('playProgress').parentElement, $('playCanvas').parentElement, 'progress spans the screen');
    await until(() => $('playScore').textContent === '100', 'first tap HUD');
    assert(doc.querySelector('[data-lane="1"]').classList.contains('pressed'));
    key('keydown', 'Digit1');
    await wait(20);
    assert.equal($('playScore').textContent, '100', 'repeat owner cannot retrigger');
    key('keyup', 'Digit1');
    audio.now = start + 3.7;
    key('keyup', 'Digit2');
    audio.now = start + 4;
    key('keydown', 'Digit1');
    key('keyup', 'Digit1');
    audio.now = start + 4.3;
    key('keydown', 'Digit2');
    audio.now = start + 5;
    key('keyup', 'Digit2');
    audio.now = start + 5.11;
    await until(() => $('playScore').textContent === '1,146', 'hold retake HUD');
    assert(parseFloat($('playPotential').textContent) < 100, 'an 86% hold lowers the best possible result');
    assert.equal($('playScore').textContent, '1,146', '100 + 100 + 11*86 at exactly 80% hold');
    assert.equal(
      doc.querySelector('[data-tool].active')?.dataset.tool,
      oldTool,
      'game keys never change editor tools',
    );
    $('playPause').click();
    assert.equal($('playGame').dataset.state, 'paused');
    assert(!$('playTouchPads').querySelector('.pressed'));
    $('playResume').click();
    await until(() => $('playGame').dataset.state === 'playing', 'resume');
    assert(audio.starts.at(-1).when >= audio.currentTime + 1 - 1e-8, 'resume has one second preparation');
    audio.now = start + 10;
    await until(() => $('playGame').dataset.state === 'finished', 'finish');
    $('playOpenImage').click();
    doc.querySelector('[data-shape="landscape"]').click();
    assert.equal($('playResultImage').width, 1920);
    doc.querySelector('[data-shape="portrait"]').click();
    assert.equal($('playResultImage').width, 1080);
    $('playPanelClose').click();
    $('playOpenDetails').click();
    assert(!doc.querySelector('.play-detail-table'));
    $('playDownloadDetails').click();
    assert.equal(downloads.at(-1).type, 'text/csv;charset=utf-8');
    assert((await downloads.at(-1).text()).includes('Great'));
    $('playRetry').click();
    await until(() => $('playGame').dataset.state === 'playing', 'retry');
    await until(() => $('playScore').textContent === '0', 'retry score reset');
    const retryClock = audio.now;
    audio.now = retryClock + 3;
    const screen = $('playGame'),
      padPrefs = Array.from({ length: 6 }, (_, i) => ({ key: 'Digit' + (i + 1), distance: 0.9, size: 2 })),
      pads = w.DCPlayCore.pads(600, 600, padPrefs),
      pad = pads[0],
      pointer = (type, id, x, y) => {
        const event = new w.MouseEvent(type, {
          clientX: x,
          clientY: y,
          button: 0,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(event, 'pointerId', { value: id });
        screen.dispatchEvent(event);
      };
    pointer('pointerdown', 7, pad.x - pad.r * 2, pad.y);
    pointer('pointermove', 7, pad.x + pad.r * 2, pad.y);
    pointer('pointerup', 7, pad.x + pad.r * 2, pad.y);
    await until(() => $('playScore').textContent === '100', 'fast swipe: ' + uiErrors.map(String).join(';'));
    key('keydown', 'Digit2');
    pointer('pointerdown', 8, pads[1].x, pads[1].y);
    pointer('pointercancel', 8, pads[1].x, pads[1].y);
    assert(doc.querySelector('[data-lane="1"]').classList.contains('pressed'));
    key('keyup', 'Digit2');
    assert(!doc.querySelector('[data-lane="1"]').classList.contains('pressed'));
    w.dispatchEvent(new w.Event('blur'));
    assert.equal($('playGame').dataset.state, 'paused');
    $('playQuit').click();
    assert(!$('playGame'));
    assert(!w.DCPlayLab.active());
    assert(chartSnapshot() === snapshot, 'playing does not mutate charts, REC or song metadata');
    assert(!doc.querySelector('.app-shell').inert);
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join('\n'));
    console.log(
      'PASS 6.0 full-app classic entry, selection/clipped units, invalid ranges/windows/keys, fullscreen fallback, resources, keyboard scoring/hold retake, editor isolation, pause/resume, results/CSV, retry and cleanup.',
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
