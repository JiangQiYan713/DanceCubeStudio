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
        bpm: 120,
        timings: [],
        effects: [],
        offset: 0,
        audioName: 'local.wav',
        name: 'FX QA',
        level: 12,
        tier: 2,
        notes: [
          { id: 'tap', lane: 0, beat: 2, end: null },
          { id: 'hold', lane: 1, beat: 2, end: 6 },
        ],
      }),
      zip = C.zipStore([
        {
          name: 'test.mc',
          data: new TextEncoder().encode(
            JSON.stringify(C.toMC(chart, { title: 'FX verification', artist: 'Synthetic' })),
          ),
        },
        { name: 'local.wav', data: new Uint8Array([1, 2, 3, 4]) },
      ]),
      beforeSongs = w.DC.state.songs.length,
      file = $('chartFile');
    Object.defineProperty(file, 'files', {
      value: [new File([zip], 'fx.zip', { type: 'application/zip' })],
      configurable: true,
    });
    file.dispatchEvent(new w.Event('change'));
    await until(
      () => w.DC.state.songs.length === beforeSongs + 1 && w.DC.currentChart.name === 'FX QA',
      'import',
    );
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup');
    const rows = (key) => [...doc.querySelectorAll('[data-property="' + key + '"]')];
    assert(rows('size').every((e) => e.value === '3.5'));
    assert.equal($('playAllSize').value, '3.5');
    $('playAllSize').value = '1.6';
    $('playAllSize').dispatchEvent(new w.Event('input'));
    assert(rows('size').every((e) => e.value === '1.6'));
    $('playSyncSize').click();
    rows('size')[0].value = '1.2';
    rows('size')[0].dispatchEvent(new w.Event('input'));
    assert($('playAllSize').disabled, 'unchecked global is disabled');
    assert.equal(rows('size')[1].value, '1.6');
    $('playAllDistance').value = '1.3';
    $('playAllDistance').dispatchEvent(new w.Event('input'));
    assert(rows('distance').every((e) => e.value === '1.3'));
    $('playResetLayout').click();
    assert(rows('size').every((e) => e.value === '3.5'));
    assert(rows('distance').every((e) => e.value === '1'));
    assert.equal($('playAllSize').value, '3.5');
    $('playHitFx').value = '25';
    $('playHitFx').dispatchEvent(new w.Event('input'));
    assert.equal($('playHitFxValue').textContent, '25%');
    // Fast enough that the next beat is not on screen yet.
    $('playSpeed').value = '8';
    $('playSpeed').dispatchEvent(new w.Event('input'));
    $('playAutoCalibration').click();
    const before = audio.starts.length;
    $('playCalMeasure').click();
    await until(() => audio.starts.length === before + 4, 'four cues');
    const times = audio.starts.slice(-4).map((s) => s.when),
      skin = w.__qa.showHooks.skin(),
      texture = skin.config('note-5').tex,
      originalDraw = skin.draw;
    let names = [];
    skin.draw = function (c, name, ...args) {
      names.push(name);
      return originalDraw.call(this, c, name, ...args);
    };
    audio.now = times[0] + 0.02;
    w.dispatchEvent(
      new w.KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }),
    );
    assert.equal(+$('playCalFeedback').dataset.errorMs, 20);
    assert($('playCalFeedback').textContent.includes('晚 20.0ms'));
    assert.equal($('playCalibration').dataset.afterimages, '1');
    assert(!names.includes(texture), 'accepted tap disappears immediately, before its regular expiry');
    skin.draw = originalDraw;
    await until(() => $('playCalibration').dataset.afterimages === '0', '500ms outline cleanup');
    for (let i = 1; i < 4; i++) {
      audio.now = times[i] + 0.02;
      w.dispatchEvent(
        new w.KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }),
      );
    }
    assert($('playCalUse').disabled, 'early completion must not cancel the last audio cue');
    audio.now = times[3] + 0.35;
    await until(() => !$('playCalUse').disabled, 'all cues complete');
    $('playCalUse').click();
    assert.equal($('playCalInput').value, '-20');
    $('playCalApply').click();
    $('playOffset').value = '0';
    const calls = [],
      judges = [],
      originalJudge = w.DCPreview.drawJudgement;
    w.DCPreview.drawJudgement = function (c, skin, l, d, grade, options) {
      judges.push({ key: d.key, grade });
      return originalJudge.call(this, c, skin, l, d, grade, options);
    };
    const originalEffects = w.DCPreview.drawEffects;
    w.DCPreview.drawEffects = function (c, skin, l, d, r, t, options) {
      calls.push({ hold: r.end !== null, intensity: options.hitFx, judgement: options.judgement });
      return originalEffects.call(this, c, skin, l, d, r, t, options);
    };
    // 6.21.1: without the count-in (it starts 4 beats before beat 0, here 2.3 s) the game starts 2 s early, as these timings expect
    $('playBeatSound').checked = false;
    $('playSetup').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => $('playGame')?.dataset.state === 'playing', 'game');
    const start = audio.now;
    audio.now = start + 3;
    const key = (type, code) =>
      w.dispatchEvent(new w.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
    key('keydown', 'Digit1');
    key('keydown', 'Digit2');
    await until(
      () => calls.some((r) => !r.hold) && calls.some((r) => r.hold),
      'tap and held-long skin effects',
    );
    assert(calls.every((r) => r.intensity === 25 && r.judgement === false));
    assert(judges.some((r) => r.key === '1' && r.grade === 'perfect'));
    assert(!$('playJudgeImage'), 'skin judgement must not appear in HUD');
    assert.equal($('playLiveJudge').textContent, 'Perfect');
    key('keyup', 'Digit1');
    key('keyup', 'Digit2');
    $('playPause').click();
    $('playPauseFx').value = '0';
    $('playPauseFx').dispatchEvent(new w.Event('input'));
    assert.equal($('playPauseFxValue').textContent, '0%');
    $('playResume').click();
    await until(() => $('playGame').dataset.state === 'playing', 'resume');
    audio.now += 1.3;
    calls.length = 0;
    key('keydown', 'Digit2');
    await until(() => calls.some((r) => r.hold && r.intensity === 0), 'live zero effect intensity');
    key('keyup', 'Digit2');
    $('playPause').click();
    $('playQuit').click();
    assert(!$('playGame'));
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS 6.1.0 default size 2, master/per-lane/reset controls, immediate ms feedback and disappearance, 500ms ghost cleanup, four-cue completion, tap/held FX and live intensity.',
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
