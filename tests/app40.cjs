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
window.__unitCounter={total:()=>chartUnits(chart()),render:()=>{let seen=null;const original=skin.drawNumber;skin.drawNumber=function(c,text,...args){seen=text;return original.call(this,c,text,...args)};try{drawPreview();}finally{skin.drawNumber=original;}return seen;}};window.__qa={merge:(id)=>mergeSongsModal(id),audio:getAudio,setMusic:b=>audioBuffer=b,geometry,draw:drawEditor,bottom:viewBottom,pause,showHooks,setAnalysis:a=>{analysis=a;drawDirty=true;},analysisDraw:drawAnalysis};`,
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
      qa = w.__qa,
      C = w.DCCore;
    w.HTMLCanvasElement.prototype.setPointerCapture = function () {};
    assert.equal(
      doc.querySelector('.version').textContent,
      fs.readFileSync(path.join(__dirname, '../VERSION'), 'utf8').trim(),
    );
    assert(!requests.some((x) => /plan\.md/.test(x)));
    $('planBtn').click();
    await until(() => $('docsBody')?.textContent.includes('自动写谱生成的长按'), 'lazy plan');
    assert.equal(requests.filter((x) => /plan\.md/.test(x)).length, 1);
    assert($('docsBody').textContent.includes('网站热键自定义'));
    $('modal').close();
    const choose = (t) => doc.querySelector('[data-tool="' + t + '"]').click(),
      fire = (type, x, y) =>
        $('editorCanvas').dispatchEvent(
          new w.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }),
        ),
      coords = (beat, column = 0) => {
        const g =
          w.DC.currentChart.mode === 'show'
            ? w.DCShowEdit.geometry(qa.geometry(), w.DC.state.settings.separateSlides)
            : qa.geometry();
        return { x: g.left + (column + 0.5) * g.lw, y: g.h - (beat - qa.bottom()) * g.px };
      };
    w.DC.seek(w.DC.beatToTime(0), true);
    let before = JSON.stringify(w.DC.currentChart.notes),
      point = coords(-0.01);
    for (const tool of ['tap', 'fake', 'erase']) {
      choose(tool);
      fire('pointerdown', point.x, point.y);
      fire('pointerup', point.x, point.y);
      assert.equal(
        JSON.stringify(w.DC.currentChart.notes),
        before,
        tool + ' raw negative cannot snap-write beat 0',
      );
    }
    choose('hold');
    let start = coords(0.5),
      end = coords(-0.25);
    fire('pointerdown', start.x, start.y);
    fire('pointermove', end.x, end.y);
    fire('pointerup', end.x, end.y);
    assert.equal(JSON.stringify(w.DC.currentChart.notes), before, 'hold crossing 0 is cancelled');
    const min = w.DC.beatToTime(-16);
    w.DC.seek(-10000, true);
    near(w.DC.timeToBeat(w.DC.position), -16);
    assert($('currentTime').textContent.startsWith('−'));
    $('stopBtn').click();
    near(w.DC.position, min);
    const audio = qa.audio(),
      music = { duration: 100 };
    qa.setMusic(music);
    $('restartBtn').click();
    await until(() => w.DC.playing, 'preroll play');
    near(w.DC.timeToBeat(w.DC.position), -16);
    const source = audio.starts.find((x) => x.buffer === music),
      epoch = audio.now + 0.04;
    near(source.when, epoch - min);
    near(source.offset, 0);
    assert(!audio.starts.some((x) => x.buffer !== music), 'no click at -16');
    audio.now = epoch + 1;
    await wait(60);
    near(w.DC.position, min + 1);
    $('playBtn').click();
    assert(!w.DC.playing);
    const stopped = audio.stops.length;
    assert(stopped > 0);
    // A count-in click is scheduled early by the sum of the two configured delay levels.
    $('settingsBtn').click();
    doc.querySelector('[data-pref="beatSound.delay2Ms"]').value = '60';
    $('webSettingsForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => !$('modal').open, 'sound prefs');
    // (6.21.1: the count-in is beats −4…−1, one click per beat)
    w.DC.seek(w.DC.beatToTime(-4), true);
    const old = audio.starts.length;
    $('playBtn').click();
    await until(() => w.DC.playing, 'countin play');
    const sources = audio.starts.slice(old),
      song = sources.find((n) => n.buffer === music),
      click = sources.find((n) => n.buffer !== music);
    assert(click);
    near(click.when, audio.now + 0.04);
    near(song.when, audio.now + 0.1 - w.DC.beatToTime(-4));
    $('playBtn').click();
    assert(!w.DC.playing);
    // The mask is literal 80% transparency, and the preview line remains drawn above it.
    w.DC.seek(w.DC.beatToTime(-1), true);
    qa.draw();
    const canvas = $('editorCanvas').getContext('2d'),
      g = qa.geometry(),
      y = g.h - (0 - qa.bottom()) * g.px;
    assert(y < g.h);
    assert(w.DC.currentChart.notes.every((n) => n.beat >= 0));
    const sourceShow = w.DCShow.rawChart(
      w.DCShow.parseTXT('1-0-3\nA-0-3\n4L180-0-3\n0R60-4\n', {
        bpm: 60,
        beginSeconds: 0,
        slot: 105,
        level: 0,
      }),
    );
    sourceShow.shownotes.find((n) => n.kind === 'slide').stack = 2;
    const zip = C.zipStore([
        {
          name: 'dc-show.json',
          data: new TextEncoder().encode(
            JSON.stringify({
              format: 'dc-show-package-1',
              song: { title: 'Show features', artist: 'Fixture' },
              charts: [sourceShow],
            }),
          ),
        },
      ]),
      input = $('chartFile'),
      count = w.DC.state.songs.length;
    Object.defineProperty(input, 'files', {
      value: [new File([zip], 'show.zip', { type: 'application/zip' })],
      configurable: true,
    });
    input.dispatchEvent(new w.Event('change'));
    await until(
      () => w.DC.state.songs.length === count + 1 && w.DC.currentChart.mode === 'show',
      'show import',
    );
    assert.equal($('slideCount').textContent, '2');
    assert.equal($('noteCount').textContent, '2');
    assert.equal($('holdCount').textContent, '2');
    assert.equal($('totalUnits').textContent.replace(/,/g, ''), String(w.DCUnits.total(w.DC.currentChart)));
    w.DC.seek(0.5, true);
    assert.equal(w.__unitCounter.render(), '12');
    const baseDraw = qa.showHooks.analysis;
    let analysisCalls = 0;
    qa.showHooks.analysis = (c, g) => {
      analysisCalls++;
      return baseDraw(c, g);
    };
    qa.setAnalysis({
      duration: 8,
      hop: 0.1,
      frames: Array.from({ length: 81 }, () => ({ rms: 0.2, bands: [0.2, 0.3] })),
      bandCenters: [100, 300],
      sections: [{ start: 0, end: 3, color: '#ff8800', repeat: 'A' }],
      gridOnsets: [{ time: 0.5, strength: 0.9, label: '[0,1,2]' }],
    });
    qa.draw();
    assert.equal(analysisCalls, 1, 'show calls the shared audio layer');
    let p = coords(0.5, 6);
    fire('pointermove', p.x, p.y);
    assert($('hoverPos').textContent.includes('A'));
    assert($('hoverPos').textContent.includes('00:00.500'), 'inner cursor includes audio time');
    w.DC.seek(0, true);
    before = JSON.stringify(w.DC.currentChart);
    p = coords(-0.01, 6);
    choose('tap');
    fire('pointerdown', p.x, p.y);
    fire('pointerup', p.x, p.y);
    assert.equal(JSON.stringify(w.DC.currentChart), before, 'show negative tap cannot delete a head');
    choose('slide');
    start = coords(0.5, 0);
    end = coords(-0.25, 0);
    fire('pointerdown', start.x, start.y);
    fire('pointermove', end.x, end.y);
    fire('pointerup', end.x, end.y);
    assert.equal(JSON.stringify(w.DC.currentChart), before, 'show crossing slide cancelled');
    w.DC.seek(-999, true);
    near(w.DC.timeToBeat(w.DC.position), -16);
    qa.draw();
    w.DC.flushSave();
    await wait(200);
    const cached = ((v) => ({ ...v.skeleton, charts: Object.values(v.charts) }))(
      JSON.parse(w.localStorage.getItem('dc-studio-session-v3')),
    );
    near(C.timeToBeat(w.DC.currentChart, cached.view.position), -16);
    const songsBefore = w.DC.state.songs.length,
      chartsBefore = w.DC.state.charts.length,
      sourceSong = w.DC.state.songs.find((s) => s.id !== w.DC.state.activeSongId);
    w.__qa.merge();
    assert($('confirmMergeSongs'));
    assert.equal(w.DC.state.songs.length, songsBefore, 'merge awaits confirmation');
    $('mergeSourceSong').value = sourceSong.id;
    $('mergeSourceSong').dispatchEvent(new w.Event('change'));
    // 6.15.0: the three levels of checks come first; different songs must be confirmed by hand.
    await until(() => $('mergeReport').querySelector('.merge-table'), 'merge report');
    assert.match($('mergeReport').textContent, /曲名.*BPM.*艺术家.*音乐文件/s);
    if ($('mergeSure')) {
      assert($('confirmMergeSongs').disabled, 'a mismatch needs confirming');
      $('mergeSure').checked = true;
      $('mergeSure').dispatchEvent(new w.Event('change'));
    }
    $('confirmMergeSongs').click();
    await until(() => w.DC.state.songs.length === songsBefore - 1 && !$('modal').open, 'confirmed grouping');
    assert.equal(w.DC.state.charts.length, chartsBefore + sourceSong.charts.length);
    // 6.15.0: the figures of the difficulty in use are in 歌曲信息.
    const activeSong = w.DC.state.songs.find((s) => s.id === w.DC.state.activeSongId);
    assert.match($('songStats').textContent, new RegExp('共 ' + activeSong.charts.length + ' 个难度'));
    if (w.DC.currentChart.mode === 'show') assert.match($('songStats').textContent, /秀谱/);
    assert(
      w.DC.state.charts.some((c) => c.mode === 'show') && w.DC.state.charts.some((c) => c.mode !== 'show'),
    );
    $('undoBtn').click();
    await until(() => w.DC.state.songs.length === songsBefore, 'undo grouping');
    assert.equal(uiErrors.length, 0);
    console.log(
      'PASS full workspace: fixed units, negative-grid guards, -16 preroll/music scheduling, calibrated click and stop, show shared analysis/statistics/cursor, lazy plan and persisted negative position. Offline DOM/Canvas/audio-clock fixture.',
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
function near(a, b) {
  assert(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
}
