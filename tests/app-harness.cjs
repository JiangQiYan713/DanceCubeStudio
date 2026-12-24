'use strict';
/* The whole page in JSDOM, offline, with a fake audio device. Used by the 6.5.0 tests. */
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
            return (image, ...args) =>
              target.drawImage(canvases.get(image)?.canvas || image.image || image, ...args);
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
window.__unitCounter={total:()=>chartUnits(chart()),render:()=>{let seen=null;const original=skin.drawNumber;skin.drawNumber=function(c,text,...args){seen=text;return original.call(this,c,text,...args)};try{drawPreview();}finally{skin.drawNumber=original;}return seen;}};window.__qa={switchSong:(id)=>switchSong(id),deleteSong:(id)=>deleteLocalModal(id),switchChart:(id)=>switchChart(id),merge:(id)=>mergeSongsModal(id),addShow:()=>addShowChart(),addClassic:()=>addClassicChart(),loadedMedia:()=>[...assets.values()].filter((r)=>!DCMedia.isStub(r)).length,decoded:()=>!!audioBuffer,groupFor,toggleGroup,project:()=>session,importFiles:handleImports,layout:applyDeviceLayout,audio:getAudio,setMusic:b=>audioBuffer=b,geometry,draw:drawEditor,bottom:viewBottom,pause,showHooks,setAnalysis:a=>{analysis=a;drawDirty=true;},analysisDraw:drawAnalysis,mergeClock,mergeBpm};`,
);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, message) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await wait(25);
  }
  throw Error('Timeout ' + message);
}

module.exports = { w, doc, root, downloads, uiErrors, requests, wait, until };
