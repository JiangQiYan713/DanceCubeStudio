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
    const audio = w.__qa.audio();
    assert.equal(doc.querySelectorAll('.creation-buttons>.lab-action').length, 5); // 6.17.0: 手序分析
    for (const e of doc.querySelectorAll('.lab-action')) {
      assert(e.querySelector('.lab-label'));
      assert(e.querySelector('.lab-badge'));
    }
    assert(
      !$('playLabBtn').classList.contains('play-button'),
      'feature does not inherit 33px transport width',
    );
    assert($('playBtn').classList.contains('play-button'), 'transport retains its compact class');
    $('settingsBtn').click();
    doc.querySelector('[data-pref=theme]').value = 'hacker';
    doc.querySelector('#webSettingsForm button[type=submit]').click();
    await until(() => !$('modal').open, 'apply hacker');
    assert.equal(doc.documentElement.dataset.theme, 'hacker');
    assert.equal(w.DC.state.settings.theme, 'hacker');
    w.DC.flushSave();
    assert.equal(
      ((v) => ({ ...v.skeleton, charts: Object.values(v.charts) }))(
        JSON.parse(w.localStorage.getItem('dc-studio-session-v3')),
      ).settings.theme,
      'hacker',
    );
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'play setup');
    assert.equal(+$('playSpeed').value, Number(w.DC.state.settings.noteSpeed), 'inherits preview speed');
    $('playAutoCalibration').click();
    assert($('playCalibration'));
    let before = audio.starts.length;
    $('playCalAV').click();
    await until(() => audio.starts.length === before + 4, 'four scheduled sounds');
    const av = audio.starts.slice(-4);
    assert.deepEqual(
      av.map((x, i) => x.when - av[0].when),
      [0, 0.5, 1, 1.5],
    );
    $('playCalStop').click();
    assert(!$('playCalStop').disabled === false);
    assert($('playCalUse').disabled);
    $('playCalVisual').value = '-25';
    $('playCalVisual').dispatchEvent(new w.Event('input'));
    before = audio.starts.length;
    $('playCalMeasure').click();
    await until(() => audio.starts.length === before + 4, 'input measure');
    const times = audio.starts.slice(-4).map((x) => x.when);
    for (const t of times) {
      audio.now = t + 0.06;
      w.dispatchEvent(
        new w.KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }),
      );
    }
    audio.now = times[3] + 0.35;
    await until(() => !$('playCalUse').disabled, 'four cues complete');
    assert(!$('playCalUse').disabled);
    assert($('playCalResult').textContent.includes('-60ms'));
    $('playCalUse').click();
    assert.equal($('playCalInput').value, '-60');
    $('playCalApply').click();
    assert(!$('playCalibration'));
    assert.equal($('playOffset').value, '-60');
    assert.equal($('playVisualOffset').value, '-25');
    $('playAutoCalibration').click();
    $('playCalInput').value = '120';
    $('playCalClose').click();
    assert.equal($('playOffset').value, '-60', 'cancel is read-only');
    $('playOffset').value = '0';
    $('playVisualOffset').value = '0';
    $('playShowPads').checked = false;
    $('playShowPads').dispatchEvent(new w.Event('change'));
    $('playRange').value = 'part';
    $('playRange').dispatchEvent(new w.Event('change'));
    $('playFrom').value = '0';
    $('playTo').value = '3';
    $('playTo').dispatchEvent(new w.Event('input'));
    $('playSetup').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => $('playGame')?.dataset.state === 'playing', 'hidden-pad game');
    assert.equal($('playGame').dataset.padsHidden, 'true');
    assert.equal(doc.querySelectorAll('#playJudgements b').length, 4);
    assert.equal($('playLiveJudge').parentElement.id, 'playJudgements');
    const started = audio.now;
    audio.now = started + 2;
    const button = doc.querySelector('[data-lane="0"]'),
      x = parseFloat(button.style.left),
      y = parseFloat(button.style.top),
      ev = new w.MouseEvent('pointerdown', {
        clientX: x,
        clientY: y,
        button: 0,
        bubbles: true,
        cancelable: true,
      });
    Object.defineProperty(ev, 'pointerId', { value: 88 });
    $('playGame').dispatchEvent(ev);
    assert.equal(button.getAttribute('aria-pressed'), 'true', 'hidden pad still receives touch input');
    $('playTogglePads').click();
    assert.equal($('playGame').dataset.padsHidden, 'false');
    $('playTogglePads').click();
    assert.equal($('playGame').dataset.padsHidden, 'true');
    $('playPause').click();
    $('playQuit').click();
    assert(!$('playGame'));
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup again');
    $('playAutoCalibration').click();
    before = audio.starts.length;
    $('playCalAV').click();
    await until(() => audio.starts.length === before + 4, 'cancel run');
    const stopped = audio.stops.length;
    $('modal').close();
    assert(!$('playCalibration'));
    assert(audio.stops.length >= stopped + 4, 'closing parent stops scheduled calibration sounds');
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS 6.0.1 uniform actions, hacker persistence, four audio-clock cues, signed calibration/apply/cancel, preview speed, external judgement panel, hidden pad hit testing and audio cleanup.',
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
