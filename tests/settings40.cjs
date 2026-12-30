'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { createCanvas, loadImage } = require(
    require.resolve('@napi-rs/canvas', {
      paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
    }),
  );
const dom = new JSDOM('<dialog id="modal"><div id="modalBody"></div></dialog>', {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
  }),
  w = dom.window,
  d = w.document,
  cache = new Map(),
  urls = new Map(),
  downloads = [],
  draws = [];
let serial = 0,
  p,
  changes = 0,
  failCommit = false;
const notices = [];
Object.assign(w, { TextEncoder, TextDecoder, URL: w.URL, Blob, File });
w.URL.createObjectURL = (blob) => {
  const url = 'blob:https://fixture.invalid/' + ++serial;
  urls.set(url, blob);
  return url;
};
w.URL.revokeObjectURL = (url) => urls.delete(url);
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
w.HTMLMediaElement.prototype.play = () => Promise.resolve();
const canvases = new WeakMap();
w.HTMLCanvasElement.prototype.getContext = function () {
  let cv = canvases.get(this);
  if (!cv) {
    cv = createCanvas(this.width, this.height);
    canvases.set(this, cv);
  }
  if (cv.width !== this.width) cv.width = this.width;
  if (cv.height !== this.height) cv.height = this.height;
  const c = cv.getContext('2d');
  return new Proxy(c, {
    get(target, key) {
      if (key === 'drawImage') return (img, ...args) => target.drawImage(img.image || img, ...args);
      const v = target[key];
      return typeof v === 'function' ? v.bind(target) : v;
    },
    set(target, key, v) {
      target[key] = v;
      return true;
    },
  });
};
w.Image = class {
  set src(value) {
    Promise.resolve(urls.get(value)?.arrayBuffer())
      .then((b) => loadImage(Buffer.from(b)))
      .then((image) => {
        this.image = image;
        this.naturalWidth = image.width;
        this.naturalHeight = image.height;
        this.onload?.();
      })
      .catch(() => this.onerror?.());
  }
};
for (const file of ['core', 'units', 'settings-core', 'project', 'beat-sound', 'cursors', 'web-settings'])
  w.eval(fs.readFileSync(distFile(file), 'utf8'));
p = w.DCSettings.normalize({ ...w.DCProject.DEFAULT_SETTINGS });
const esc = (s) =>
    String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]),
  hooks = {
    settings: () => p,
    esc,
    header: (s) => '<h3>' + esc(s) + '</h3>',
    open: (html) => {
      d.getElementById('modalBody').innerHTML = html;
      d.getElementById('modal').open = true;
    },
    get: async (key) => cache.get(key),
    put: async (items) => {
      for (const [key, v] of items) cache.set(key, v);
    },
    download: (text, name) => downloads.push({ text, name }),
    toast: (text) => notices.push(text),
    refresh: () => 120,
    changed: () => changes++,
    commit: async (value) => {
      if (failCommit) {
        failCommit = false;
        throw Error('fixture commit failure');
      }
      p = w.DCSettings.normalize(value);
    },
  };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await wait(10);
  }
  throw Error('UI operation did not complete');
}

const audio = {
    sampleRate: 1000,
    currentTime: 0,
    createBuffer(ch, len, sr) {
      const data = new Float32Array(len);
      return {
        length: len,
        sampleRate: sr,
        duration: len / sr,
        numberOfChannels: 1,
        getChannelData: () => data,
      };
    },
    async decodeAudioData(bytes) {
      if (new Uint8Array(bytes)[0] !== 1) throw Error('fixture audio decode error');
      const b = this.createBuffer(1, 200, 1000);
      b.getChannelData(0).fill(0.8, 45, 65);
      return b;
    },
    async resume() {},
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
    createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() {} }),
  },
  player = new w.DCBeatSound.Player({ audio: () => audio, output: () => ({}) });
hooks.beatAudio = player;
const $ = (id) => d.getElementById(id),
  pref = (key) => d.querySelector('[data-pref="' + key + '"]'),
  change = () => pref('beatSound.type').dispatchEvent(new w.Event('change')),
  apply = () => $('webSettingsForm').querySelector('button[type=submit]').click(),
  plain = (x) => JSON.parse(JSON.stringify(x));
(async () => {
  try {
    await w.DCWebSettings.init(hooks);
    w.DCWebSettings.open();
    assert.equal(d.querySelectorAll('.web-setting-group').length, 18); // 6.19.0: 字体; 6.18.7: 编辑区设置 pointer, 可选组件; 6.12.0: 保存与同步; 6.14.0: 制谱须知; 6.17.10: 3D 演出, 键位测试, 存储明细, 运行记录 in, 制谱须知 out
    assert(
      d.querySelectorAll('.web-setting-group:not([hidden])').length === 1 &&
        d.querySelectorAll('[data-settings-tab]').length === 18,
      'one category is shown at a time',
    );
    assert(
      [...d.querySelectorAll('.settings-grid input[type=range]')].every((el) =>
        el.closest('label').classList.contains('range-setting'),
      ),
      'range controls have half-row layout',
    );
    assert.equal(pref('playfieldOpacity').value, '100');
    pref('playfieldOpacity').value = '42';
    assert.deepEqual(
      [...pref('targetFps').options].map((n) => n.value),
      ['0', '60', '120'],
    );
    // 6.21.1: the sound page — sliders for every volume, the 使用场景 matrix, the four new defaults
    for (const key of [
      'volume',
      'beatSound.volume',
      'answerSound.volume',
      'hitSound.volume',
      'uiConfirm.volume',
    ])
      assert.equal(pref(key).type, 'range', key + ' is a slider');
    assert.equal(pref('beatSound.type').value, 'clear');
    assert.equal(pref('beatSound.volume').value, '100');
    assert.equal(pref('answerSound.type').value, 'moderate');
    assert.equal(pref('hitSound.type').value, 'clap');
    assert.equal(pref('hitSound.volume').value, '0');
    assert.equal(pref('uiWarn.type').value, 'cowbell');
    assert(!pref('beatSound.everyBeat').checked && !pref('answerSound.holdTails').checked);
    const matrix = $('soundMatrix');
    assert(
      matrix.querySelector('table') &&
        /编辑区播放/.test(matrix.textContent) &&
        /谱面试玩/.test(matrix.textContent),
    );
    const cell = (sound, scene) =>
      matrix.querySelector(`[data-sound-cell="${sound}:${scene}"]`)?.textContent.trim();
    assert.equal(cell('beatSound', 'editor'), '√');
    assert.equal(cell('hitSound', 'play'), '⚪', '打击音 is used in 试玩 but its volume is 0');
    assert.equal(cell('hitSound', 'editor'), '', '打击音 is not used in the editor');
    pref('answerSound.enabled').checked = false;
    pref('answerSound.enabled').dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.equal(cell('answerSound', 'editor'), '⚪');
    pref('answerSound.enabled').checked = true;
    pref('answerSound.enabled').dispatchEvent(new w.Event('change', { bubbles: true }));
    assert(!$('customBeatSoundFields').hidden);
    pref('beatSound.type').value = 'custom';
    change();
    const f = $('webBeatSoundFile');
    Object.defineProperty(f, 'files', {
      configurable: true,
      value: [new File([new Uint8Array([1, 2, 3, 4])], 'snap.wav', { type: 'audio/wav' })],
    });
    f.dispatchEvent(new w.Event('change'));
    await until(() => $('webSettingsStatus').textContent.includes('起音已校准'));
    assert.equal(pref('beatSound.delay1Ms').value, '45');
    pref('beatSound.delay2Ms').value = '-12';
    pref('beatSound.delay2Ms').dispatchEvent(new w.Event('input'));
    assert($('beatSoundDelayTotal').textContent.includes('33 ms'));
    apply();
    await until(() => !$('modal').open);
    assert.equal(p.playfieldOpacity, 42);
    assert.equal(d.documentElement.style.getPropertyValue('--playfield-opacity'), '0.42');
    assert.equal(p.beatSound.type, 'custom');
    assert.equal(p.beatSound.delay1Ms, 45);
    assert.equal(p.beatSound.delay2Ms, -12);
    assert.equal(p.beatSound.customName, 'snap.wav');
    assert.equal(cache.get('web-beatSound').data.length, 4);
    assert.equal(player.record.name, 'snap.wav');
    w.DCWebSettings.open();
    pref('beatSound.delay1Ms').value = '';
    pref('rulerSize').value = '';
    $('includeWebMedia').checked = true;
    $('exportWebSettings').click();
    await until(() => downloads.length === 1);
    const exported = JSON.parse(downloads[0].text);
    assert.equal(exported.settings.playfieldOpacity, 42);
    assert.equal(exported.settings.beatSound.delay1Ms, 45);
    assert.equal(exported.media.beatSound.base64, 'AQIDBA==');
    assert.equal(exported.mediaRefs.beatSound.size, 4);
    assert.equal(exported.settings.rulerSize, 10);
    assert(!/access_token/.test(downloads[0].text));
    apply();
    await until(() => !$('modal').open);
    // Restore without an attached audio file in a new browser falls back, never fetches a guessed URL.
    const lean = plain(exported);
    delete lean.media;
    cache.delete('web-beatSound');
    p = w.DCSettings.normalize({});
    await w.DCWebSettings.init(hooks);
    w.DCWebSettings.open();
    async function importJSON(raw) {
      const input = $('importWebSettings');
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new File([JSON.stringify(raw)], 'settings.json', { type: 'application/json' })],
      });
      input.dispatchEvent(new w.Event('change'));
    }
    await importJSON(lean);
    await until(() => !$('modal').open);
    assert.equal(p.beatSound.type, 'moderate');
    assert(notices.some((x) => x.includes('未包含匹配的节拍音')));
    w.DCWebSettings.open();
    await importJSON(exported);
    await until(() => !$('modal').open);
    assert.equal(p.beatSound.type, 'custom');
    assert.equal(player.record.name, 'snap.wav');
    assert.equal(cache.get('web-beatSound').data[0], 1);
    // CRC, type and decode failures cannot overwrite the old cache/settings.
    for (const mode of ['crc', 'mime', 'decode']) {
      const bad = plain(exported);
      if (mode === 'crc') bad.mediaRefs.beatSound.crc32 = '00000000';
      if (mode === 'mime') bad.media.beatSound.mime = 'image/png';
      if (mode === 'decode') {
        bad.media.beatSound.base64 = 'AgMEBQ==';
        delete bad.mediaRefs.beatSound;
      }
      const before = JSON.stringify(p);
      w.DCWebSettings.open();
      await importJSON(bad);
      await until(() => $('webSettingsStatus').textContent.startsWith('导入失败'));
      assert.equal(JSON.stringify(p), before);
      assert.equal(cache.get('web-beatSound').data[0], 1);
      assert.equal(player.record.data[0], 1);
      $('modal').close();
    }
    const before = JSON.stringify(p);
    const replacement = plain(exported);
    replacement.media.beatSound.name = 'other.wav';
    replacement.settings.beatSound.customName = 'other.wav';
    delete replacement.mediaRefs.beatSound;
    failCommit = true;
    w.DCWebSettings.open();
    await importJSON(replacement);
    await until(() => $('webSettingsStatus').textContent.includes('fixture commit failure'));
    assert.equal(JSON.stringify(p), before);
    assert.equal(cache.get('web-beatSound').name, 'snap.wav');
    assert.equal(player.record.name, 'snap.wav');
    $('modal').close();
    // First-level timing is active only for custom audio; manual entry survives JSON.
    w.DCWebSettings.open();
    pref('beatSound.type').value = 'clear';
    change();
    assert(pref('beatSound.delay1Ms').disabled);
    apply();
    await until(() => !$('modal').open);
    assert.equal(p.beatSound.delay1Ms, 45);
    assert.equal(w.DCBeatSound.delay(p.beatSound), -12);
    assert.equal(w.DCSettings.unpack(w.DCSettings.pack(p)).beatSound.delay2Ms, -12);
    console.log(
      'PASS real settings clicks: four tones/custom upload, automatic 45ms onset + secondary delay, optional blanks, sound JSON/ref/base64 portability, missing-file fallback, CRC/MIME/decode isolation and atomic media rollback.',
    );
  } finally {
    player.stop();
    dom.window.close();
  }
})()
  .then(() => process.exit(0)) // timers of the closed page must not outlive the checks
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
