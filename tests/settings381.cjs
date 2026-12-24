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
  imageHangs = false;
const notices = [];
let videoPauses = 0,
  videoLoads = 0;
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
w.HTMLMediaElement.prototype.pause = () => videoPauses++;
w.HTMLMediaElement.prototype.load = () => videoLoads++;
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
    if (imageHangs || !value) return;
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
for (const file of ['core', 'settings-core', 'project', 'cursors', 'web-settings'])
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
    toast: (message) => notices.push(message),
    refresh: () => 120,
    changed: () => changes++,
    commit: async (value) => {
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

const plain = (value) => JSON.parse(JSON.stringify(value));
const png = (width, height, color) => {
  const cv = createCanvas(width, height),
    c = cv.getContext('2d');
  c.fillStyle = color;
  c.fillRect(0, 0, width, height);
  return new Uint8Array(cv.toBuffer('image/png'));
};
const record = (name, data) => ({ name, mime: 'image/png', data }),
  inline = (record) => ({
    name: record.name,
    mime: record.mime,
    base64: Buffer.from(record.data).toString('base64'),
  }),
  A = record('old-blue', png(16, 8, '#55aaff')),
  B = record('new-red', png(10, 10, '#ff4444')),
  preset = record('default-green', png(12, 18, '#22ee88'));
async function importConfig(raw) {
  w.DCWebSettings.open();
  const input = d.getElementById('importWebSettings');
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File([JSON.stringify(raw)], 'settings.json', { type: 'application/json' })],
  });
  input.dispatchEvent(new w.Event('change'));
  await until(
    () =>
      !d.getElementById('modal').open || d.getElementById('webSettingsStatus')?.textContent.includes('失败'),
  );
  return d.getElementById('modal').open ? d.getElementById('webSettingsStatus').textContent : null;
}
async function applyForm() {
  d.getElementById('webSettingsForm').dispatchEvent(
    new w.Event('submit', { cancelable: true, bubbles: true }),
  );
  await until(
    () =>
      !d.getElementById('modal').open || d.getElementById('webSettingsStatus')?.textContent.includes('失败'),
  );
}
(async () => {
  try {
    await w.DCWebSettings.init(hooks);
    const baseCommit = hooks.commit;
    let fullCommits = 0;
    hooks.commit = async (value) => {
      fullCommits++;
      await baseCommit(value);
    };
    await w.DCWebSettings.previewCursor(A);
    assert.equal(
      fullCommits,
      0,
      'cursor preview does not invoke the full settings commit that pauses playback',
    );
    hooks.commit = baseCommit;
    const original = plain(p),
      originalImage = w.DCWebSettings.cursor,
      originalURLs = urls.size;
    const missingBackground = w.DCSettings.pack({
      ...p,
      theme: 'day',
      background: { ...p.background, enabled: true, source: 'local' },
    });
    missingBackground.media = { cursor: inline(B) };
    assert((await importConfig(missingBackground)).includes('缺少匹配的本地背景'));
    assert.deepEqual(plain(p), original);
    assert.equal(w.DCWebSettings.cursor, originalImage);
    assert.equal(cache.get('web-cursor'), A);
    assert(!cache.has('web-background'));
    assert.equal(urls.size, originalURLs);
    const put = hooks.put,
      commit = hooks.commit;
    hooks.put = async () => {
      throw Error('cache quota fixture');
    };
    await assert.rejects(() => w.DCWebSettings.previewCursor(B), /quota/);
    hooks.put = put;
    assert.equal(w.DCWebSettings.cursor, originalImage);
    assert.equal(cache.get('web-cursor'), A);
    assert.deepEqual(plain(p), original);
    assert.equal(urls.size, originalURLs);
    let rejectCommit = true;
    hooks.commit = async (value) => {
      await commit(value);
      if (rejectCommit) {
        rejectCommit = false;
        throw Error('UI commit fixture');
      }
    };
    const failedUI = w.DCSettings.pack({ ...p, theme: 'day' });
    failedUI.media = { cursor: inline(B) };
    assert((await importConfig(failedUI)).includes('UI commit fixture'));
    hooks.commit = commit;
    assert.equal(w.DCWebSettings.cursor, originalImage);
    assert.equal(cache.get('web-cursor'), A);
    assert.deepEqual(plain(p), original);
    assert.equal(urls.size, originalURLs);
    await assert.rejects(
      () => w.DCWebSettings.previewCursor(record('bad', new Uint8Array([1, 2, 3]))),
      /无法解码/,
    );
    assert.equal(w.DCWebSettings.cursor, originalImage);
    assert.equal(cache.get('web-cursor'), A);
    assert.equal(urls.size, originalURLs);
    const invalidBackground = w.DCSettings.pack(p);
    invalidBackground.media = {
      background: { name: 'bad', mime: 'image/png', base64: 'AQID' },
      cursor: inline(B),
    };
    assert((await importConfig(invalidBackground)).includes('无法解码'));
    assert.equal(w.DCWebSettings.cursor, originalImage);
    assert.equal(cache.get('web-cursor'), A);
    assert(!cache.has('web-background'));
    const mismatch = w.DCSettings.pack(p);
    mismatch.media = { cursor: inline(B) };
    mismatch.mediaRefs = { cursor: w.DCWebSettings.mediaRef(A) };
    assert((await importConfig(mismatch)).includes('校验信息不匹配'));
    assert.equal(cache.get('web-cursor'), A);
    assert.equal(w.DCWebSettings.cursor, originalImage);
    const colors = w.DCSettings.pack({
      ...p,
      theme: 'custom',
      customColors: { ...p.customColors, accent: '#abc', panel: '#11223380' },
      rulerColor: '#def',
      lineStyles: { ...p.lineStyles, sub4: { ...p.lineStyles.sub4, color: '#abcdef44' } },
    });
    assert.equal(await importConfig(colors), null);
    w.DCWebSettings.open();
    assert.equal(d.querySelector('[data-theme-color=accent]').value, '#aabbcc');
    assert.equal(d.querySelector('[data-pref=rulerColor]').value, '#ddeeff');
    assert.equal(d.querySelector('[data-line=sub4] [data-line-prop=color]').value, '#abcdef');
    await applyForm();
    assert.equal(p.customColors.accent, '#abc');
    assert.equal(p.customColors.panel, '#11223380');
    assert.equal(p.rulerColor, '#def');
    assert.equal(p.lineStyles.sub4.color, '#abcdef44');
    w.DCWebSettings.open();
    d.getElementById('exportWebSettings').click();
    await until(() => downloads.length === 1);
    const references = JSON.parse(downloads[0].text);
    assert.equal(references.mediaRefs.cursor.crc32, w.DCWebSettings.mediaRef(A).crc32);
    assert(!references.media);
    await w.DCWebSettings.previewCursor(B);
    assert.equal(await importConfig(references), null);
    assert(
      !p.cursorOverride,
      'missing referenced cursor falls back instead of silently using a different cached image',
    );
    assert(notices.some((x) => x.includes('未包含匹配的光标图片')));
    assert.equal(cache.get('web-cursor'), B);
    p.background.enabled = true;
    p.background.opacity = 30;
    p.background.source = 'url';
    p.background.url = 'https://wall.invalid/page/';
    p.background.type = 'page';
    w.DCWebSettings.apply();
    assert(d.querySelector('#webBackground iframe'));
    p.background.opacity = 0;
    w.DCWebSettings.apply();
    assert.equal(
      d.getElementById('webBackground').children.length,
      0,
      'zero-opacity background releases all image/video/frame work',
    );
    assert(d.getElementById('webBackground').hidden);
    p.background.opacity = 30;
    p.background.url = '';
    w.DCWebSettings.apply();
    assert.equal(
      d.getElementById('webBackground').children.length,
      0,
      'blank background never recursively embeds this editor',
    );
    const videoConfig = w.DCSettings.pack({
      ...p,
      background: { ...p.background, source: 'local', opacity: 30 },
    });
    videoConfig.media = { background: { name: 'fixture-video', mime: 'video/mp4', base64: 'AQID' } };
    assert.equal(await importConfig(videoConfig), null);
    assert(d.querySelector('#webBackground video'));
    p.background.opacity = 0;
    w.DCWebSettings.apply();
    assert.equal(videoPauses, 1);
    assert.equal(videoLoads, 1);
    assert.equal(d.getElementById('webBackground').children.length, 0);
    const beforeDefaults = plain(w.DCProject.DEFAULT_SETTINGS),
      presetJSON = w.DCSettings.pack({
        ...beforeDefaults,
        theme: 'custom',
        customColors: { ...beforeDefaults.customColors, accent: '#28ee88' },
        background: { ...beforeDefaults.background, enabled: true, source: 'local' },
        cursorOverride: true,
        cursorName: preset.name,
      });
    presetJSON.media = { background: inline(preset), cursor: inline(preset) };
    w.fetch = async () => new Response(JSON.stringify(presetJSON));
    assert(await w.DCWebSettings.loadDefaults());
    const existing = plain(p);
    await w.DCWebSettings.init(hooks);
    assert.deepEqual(plain(p), existing, 'loading published defaults preserves existing browser preferences');
    assert.equal(cache.get('web-cursor'), B);
    p = w.DCSettings.normalize(plain(w.DCProject.DEFAULT_SETTINGS));
    await w.DCWebSettings.init({ ...hooks, fresh: true });
    assert.equal(p.customColors.accent, '#28ee88');
    assert.equal(cache.get('web-background').name, preset.name);
    assert.equal(cache.get('web-cursor').name, preset.name);
    assert(d.querySelector('#webBackground img').src.startsWith('blob:'));
    assert.equal(w.DCWebSettings.cursor.naturalWidth, 12);
    await w.DCWebSettings.previewCursor(A);
    w.DCWebSettings.open();
    d.getElementById('restoreWebDefaults').click();
    assert(!d.getElementById('webResetConfirm').hidden);
    assert.equal(p.cursorName, A.name);
    d.getElementById('confirmWebDefaults').click();
    await until(() => !d.getElementById('modal').open);
    assert.equal(p.cursorName, preset.name);
    assert.equal(cache.get('web-cursor').name, preset.name);
    assert.equal(cache.get('web-background').name, preset.name);
    const validDefaults = plain(w.DCProject.DEFAULT_SETTINGS);
    w.console.warn = () => {};
    w.fetch = async () =>
      new Response(
        JSON.stringify({ ...presetJSON, media: { background: { mime: 'image/png', base64: 'AQID' } } }),
      );
    assert.equal(await w.DCWebSettings.loadDefaults(), false);
    assert.deepEqual(
      plain(w.DCProject.DEFAULT_SETTINGS),
      validDefaults,
      'malformed embedded defaults do not partially replace the last valid defaults',
    );
    const timeout = w.setTimeout.bind(w);
    w.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 6000 ? 15 : ms, ...args);
    imageHangs = true;
    p.cursorOverride = true;
    await w.DCWebSettings.init(hooks);
    assert(
      !p.cursorOverride,
      'a stalled cached image load returns to the built-in cursor instead of hanging startup',
    );
    imageHangs = false;
    w.setTimeout = timeout;
    p = w.DCSettings.normalize(validDefaults);
    await w.DCWebSettings.clearMedia();
    assert.equal(cache.get('web-background').name, preset.name);
    assert.equal(w.DCWebSettings.cursor.naturalWidth, 12);
    console.log(
      'PASS v3.8.1 settings migration: no partial state on missing/corrupt media, cache or UI commit failure; old cursor and Blob URLs survive; short/alpha hex roundtrip; checksum mismatch fallback; zero-opacity release; empty URL; embedded defaults on first run/reset without overriding existing users; stalled image timeout.',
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
