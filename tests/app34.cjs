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
require('./load-app.cjs')(
  w,
  root,
  'window.__qa={addShow:()=>addShowChart(),switchChart:(id)=>switchChart(id),exportModal:()=>exportModal()};',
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
    w.HTMLCanvasElement.prototype.setPointerCapture = function () {};
    const $ = (id) => doc.getElementById(id),
      original = w.DC.state.songs.length,
      source = w.DCShow.parseTXT('1-0\nA-0\n12-1-2\nCD-1-2\n4R60-3-4\n0L60-5\n', {
        bpm: 120,
        beginSeconds: 1,
        slot: 105,
        level: 17,
      });
    source.name = '传奇秀17';
    const manifest = {
        format: 'dc-show-package-1',
        song: { title: 'Editable fixture', artist: 'Fixture' },
        charts: [source],
      },
      zip = w.DCCore.zipStore([
        { name: 'dc-show.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
      ]),
      input = $('chartFile');
    Object.defineProperty(input, 'files', {
      value: [new File([zip], 'editable.zip', { type: 'application/zip' })],
      configurable: true,
    });
    input.dispatchEvent(new w.Event('change'));
    await until(() => w.DC.state.songs.length === original + 1, 'legacy show file import');
    assert.equal(w.DC.currentChart.mode, 'show');
    assert(doc.body.classList.contains('show-editing'));
    assert($('generateBtn').disabled);
    assert(!$('bpm').disabled);
    assert(!$('hitFx'), 'hit FX has moved into website preferences');
    assert(!$('creator').disabled);
    assert(!doc.querySelector('[data-tool="hold"]').disabled);
    assert.equal($('noteSpeed').type, 'number');
    assert.equal($('noteSpeed').min, '1');
    assert.equal($('noteSpeed').max, '12');
    assert($('noteSpeed').closest('.preview-side'));
    assert($('rate').closest('.preview-side'));
    assert($('brightness').closest('.preview-side'));
    assert.equal($('laneHead').children.length, 14);
    $('noteSpeed').value = '12';
    $('noteSpeed').dispatchEvent(new w.Event('input'));
    assert.equal(w.DC.state.settings.noteSpeed, 12);
    assert($('speedHint').textContent.includes('0.2500 秒（3 ÷ 流速）'));
    $('noteSpeed').value = '8';
    $('noteSpeed').dispatchEvent(new w.Event('input'));
    $('settingsBtn').click();
    assert.equal(doc.querySelectorAll('.web-setting-group').length, 18); // 6.19.0: 字体; 6.12.0: 保存与同步; 6.14.0: 制谱须知; 6.17.10: 15 pages; 6.18.7: 编辑区设置, 可选组件
    assert(doc.querySelector('[data-pref="hitFx"]'));
    assert.equal(doc.querySelectorAll('[data-line]').length, w.DCSettings.LINES.length);
    doc.querySelector('[data-pref="theme"]').value = 'custom';
    doc.querySelector('[data-theme-hex="accent"]').value = '#123abc';
    doc.querySelector('[data-line="sub4"] [data-line-prop="cap"]').value = 'round';
    doc.querySelector('[data-line="sub4"] [data-line-prop="width"]').value = '2.3';
    doc.querySelector('[data-offset="outer"]').value = '7.5';
    $('webSettingsForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => !$('modal').open, 'website settings apply');
    assert.equal(w.DC.state.settings.theme, 'custom');
    assert.equal(doc.documentElement.style.getPropertyValue('--accent'), '#123abc');
    assert.equal(w.DC.state.settings.lineStyles.sub4.cap, 'round');
    assert.equal(w.DC.state.settings.lineStyles.sub4.width, 2.3);
    assert.equal(w.DC.state.settings.previewOffsets.outer, 7.5);
    // 6.13.0: no default wallpaper (the old address no longer answers).
    assert(!doc.getElementById('webBackground').querySelector('iframe'));
    $('settingsBtn').click();
    $('exportWebSettings').click();
    await until(() => downloads.length > 0, 'website JSON export');
    const config = JSON.parse(await downloads.at(-1).text());
    assert.equal(config.format, 'dc-web-settings-1');
    assert(!JSON.stringify(config).includes('access_token'));
    assert.equal(config.settings.customColors.accent, '#123abc');
    $('restoreWebDefaults').click();
    assert(!$('webResetConfirm').hidden);
    assert.equal(w.DC.state.settings.theme, 'custom', 'reset requires explicit confirmation');
    $('confirmWebDefaults').click();
    await until(() => !$('modal').open, 'website default reset');
    assert.equal(w.DC.state.settings.theme, 'neon');
    assert.equal(w.DC.currentChart.mode, 'show');
    const raw = w.DC.currentChart.originalTXT,
      showId = w.DC.currentChart.id,
      initialUnits = w.DC.currentChart.showStats.units;
    const choose = (t) => doc.querySelector('[data-tool="' + t + '"]').click(),
      fire = (type, x, y) =>
        $('editorCanvas').dispatchEvent(
          new w.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }),
        ),
      coords = (position, beat, type = 'outer') => {
        const g = w.DCShowEdit.geometry(
            { w: 340, h: 600, left: 61.2, right: 12, px: 112 },
            $('separateSlides').checked,
          ),
          entity = { position, type },
          column = w.DCShowEdit.columnOf(entity, $('separateSlides').checked);
        return { x: g.left + (column + 0.5) * g.lw, y: g.h - (beat - w.DC.state.view.bottomBeat) * 112 };
      };
    w.DC.seek(2.5, true);
    let pt = coords('4', 3, 'slide');
    choose('select');
    fire('pointerdown', pt.x, pt.y);
    fire('pointerup', pt.x, pt.y);
    assert.equal(w.DC.selection.length, 1);
    $('noteProperties').click();
    assert($('showPropertyStack'));
    $('showPropertyStack').value = '3';
    $('showProperties').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    assert.equal(w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').stack, 3);
    assert(w.DC.currentChart.showStats.units > initialUnits);
    choose('erase');
    fire('pointerdown', pt.x, pt.y);
    fire('pointerup', pt.x, pt.y);
    assert.equal(
      w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').stack,
      2,
      'click erase decrements one instance',
    );
    $('undoBtn').click();
    await until(
      () => w.DC.currentChart.shownotes.find((n) => n.kind === 'slide')?.stack === 3,
      'undo decrement',
    );
    choose('select');
    fire('pointerdown', 70, 20);
    fire('pointermove', 335, 590);
    fire('pointerup', 335, 590);
    assert(
      w.DC.selection.includes(w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').id),
      'box selection includes whole stacked chain',
    );
    $('deleteBtn').click();
    assert(
      !w.DC.currentChart.shownotes.some((n) => n.kind === 'slide'),
      'selection delete removes all stack instances',
    );
    $('undoBtn').click();
    await until(
      () => w.DC.currentChart.shownotes.find((n) => n.kind === 'slide')?.stack === 3,
      'undo box delete',
    );
    $('separateSlides').checked = true;
    $('separateSlides').dispatchEvent(new w.Event('change'));
    assert.equal($('laneHead').children.length, 20);
    assert.equal(w.DC.state.settings.separateSlides, true);
    assert.equal(
      [...$('laneHead').querySelectorAll('span.slide')].map((el) => el.firstChild.textContent).join(''),
      '123654',
    );
    $('separateSlides').checked = false;
    $('separateSlides').dispatchEvent(new w.Event('change'));
    // Add an inner tap through the same pointer path used by a mouse or touch.
    w.DC.seek(2.5, true);
    choose('tap');
    pt = coords('F', 3, 'inner');
    const beforeInner = w.DC.currentChart.shownotes.length;
    fire('pointerdown', pt.x, pt.y);
    fire('pointerup', pt.x, pt.y);
    assert.equal(w.DC.currentChart.shownotes.length, beforeInner + 1);
    assert(w.DC.currentChart.shownotes.some((n) => n.position === 'F' && n.kind === 'tap'));
    w.DC.seek(2.5, true);
    choose('tap');
    pt = coords('4', 3, 'outer');
    const classicCount = w.DC.currentChart.notes.length;
    fire('pointerdown', pt.x, pt.y);
    fire('pointerup', pt.x, pt.y);
    assert.equal(w.DC.currentChart.notes.length, classicCount + 1, 'ordinary tap can share the slide head');
    assert.equal(
      w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').stack,
      3,
      'writing ordinary tap does not erase a slide',
    );
    $('convertChartBtn').click();
    assert($('confirmChartType'));
    assert.equal(w.DC.currentChart.mode, 'show', 'type does not change until confirmation');
    $('confirmChartType').click();
    assert.equal(w.DC.currentChart.mode, 'classic');
    assert(w.DC.currentChart.showBackup.shownotes.length > 0);
    assert(!$('generateBtn').disabled);
    $('convertChartBtn').click();
    $('confirmChartType').click();
    assert.equal(w.DC.currentChart.mode, 'show');
    assert(w.DC.currentChart.shownotes.some((n) => n.position === 'F'));
    assert.equal(w.DC.currentChart.shownotes.find((n) => n.kind === 'slide').stack, 3);
    w.__qa.addShow();
    $('newShowLevel').value = '0';
    $('newShowForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    assert.equal(w.DC.currentChart.level, 0);
    assert.equal(w.DC.currentChart.mode, 'show');
    assert.equal(w.DC.currentChart.shownotes.length, 0);
    assert.equal(w.DC.currentChart.notes.length, 0);
    w.__qa.switchChart(showId);
    await until(() => w.DC.currentChart.id === showId, 'switch back');
    w.DC.seek(2.5);
    $('playBtn').click();
    await until(() => w.DC.playing, 'silent preview playback');
    await wait(100);
    assert(w.DC.position > 2.5);
    $('playBtn').click();
    assert(!w.DC.playing);
    w.__qa.exportModal();
    $('exportFormat').value = 'mcz';
    $('exportFormat').dispatchEvent(new w.Event('change'));
    assert(!$('mczShowWarning').hidden);
    const before = downloads.length;
    $('packageExportForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    assert.equal(downloads.length, before, 'MCZ requires explicit show-loss acknowledgment');
    $('exportFormat').value = 'zip';
    $('exportFormat').dispatchEvent(new w.Event('change'));
    $('packageExportForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    // 6.13.0: the package is built in the task terminal, then offered.
    await until(() => downloads.length > before, 'export task');
    const out = await w.DCCore.unzip(await downloads.at(-1).arrayBuffer()),
      index = JSON.parse(new TextDecoder().decode(out.find((f) => f.name === 'dc-show.json').data));
    assert.equal(index.format, 'dc-show-package-2');
    assert.equal(index.charts.length, 2);
    assert(index.charts.every((c) => out.some((f) => f.name === c.filename)));
    const main = out
      .map((f) => f.name.endsWith('.json') && JSON.parse(new TextDecoder().decode(f.data)))
      .find((c) => c.id === showId);
    assert(main.shownotes.some((n) => n.kind === 'slide' && n.stack === 3));
    assert(main.notes.every((n) => n.lane < 6));
    assert(main.effect);
    $('exportFormat').value = 'txt';
    $('exportFormat').dispatchEvent(new w.Event('change'));
    assert(!$('showSVOptions').hidden);
    assert(!$('forceShowSV').checked);
    $('packageExportForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    const txtOut = await w.DCCore.unzip(await downloads.at(-1).arrayBuffer());
    assert(!txtOut.some((f) => /-sv\.txt$/.test(f.name)));
    w.DC.flushSave();
    await wait(100);
    const cached = ((v) => ({ ...v.skeleton, charts: Object.values(v.charts) }))(
      JSON.parse(w.localStorage.getItem('dc-studio-session-v3')),
    );
    assert.equal(cached.charts.find((c) => c.id === showId).originalTXT, raw);
    assert(!cached.charts.find((c) => c.id === showId).showSource);
    assert.equal(uiErrors.length, 0, 'No unhandled UI errors');
    console.log(
      'PASS v3.5 offline full-workspace DOM/Canvas: legacy migration, editable show controls, stack properties/decrement/undo, box deletion, 12/18 lanes, inner pointer edit, confirmed type conversion/backups, new zero-level show, silent playback, canonical ZIP and default-no-SV TXT export, local persistence. Not a real browser/audio/API test.',
    );
  } finally {
    dom.window.close();
  }
})()
  .then(() => process.exit(0)) // timers of the closed page must not outlive the checks
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
