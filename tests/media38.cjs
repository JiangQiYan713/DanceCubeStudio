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
  changes = 0;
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
    toast() {},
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
(async () => {
  try {
    await w.DCWebSettings.init(hooks);
    // 6.13.0: no default wallpaper; a page address the user gives is shown in a sandbox.
    assert(!d.querySelector('#webBackground iframe'), 'no wallpaper by default');
    assert.equal(p.background.enabled, false);
    p.background.enabled = true;
    p.background.url = 'https://wall.invalid/page/';
    p.background.type = 'page';
    w.DCWebSettings.apply();
    assert.equal(d.getElementById('webBackground').style.opacity, '0.3');
    assert.equal(
      d.querySelector('#webBackground iframe').getAttribute('sandbox'),
      'allow-scripts allow-same-origin',
    );
    assert(d.querySelector('#webBackground iframe').src.startsWith('https://wall.invalid/'));
    const cv = createCanvas(16, 8),
      c = cv.getContext('2d');
    c.fillStyle = '#55aaff';
    c.fillRect(0, 0, 16, 8);
    const bytes = new Uint8Array(cv.toBuffer('image/png'));
    w.DCWebSettings.open();
    const upload = d.getElementById('webBackgroundFile');
    Object.defineProperty(upload, 'files', {
      configurable: true,
      value: [new File([bytes], 'local-wall.png', { type: 'image/png' })],
    });
    upload.dispatchEvent(new w.Event('change'));
    d.getElementById('webSettingsForm').dispatchEvent(
      new w.Event('submit', { cancelable: true, bubbles: true }),
    );
    await until(() => !d.getElementById('modal').open);
    assert(cache.has('web-background'));
    assert.equal(p.background.source, 'local');
    assert(d.querySelector('#webBackground img').src.startsWith('blob:'));
    assert(!cache.has('assets'), 'website media is not added to song packages');
    p.background.enabled = false;
    w.DCWebSettings.apply();
    assert(d.getElementById('webBackground').hidden);
    p.background.enabled = true;
    p.background.mode = 'follow';
    w.DCWebSettings.apply();
    assert(d.querySelector('#webBackground img'));
    assert.equal(d.getElementById('webBackground').dataset.mode, 'follow');
    d.dispatchEvent(new w.MouseEvent('pointermove', { clientX: 100, clientY: 100 }));
    assert(d.getElementById('webBackground').style.getPropertyValue('--wall-x'));
    await w.DCWebSettings.previewCursor({
      name: 'Fixture cursor',
      data: bytes,
      mime: 'image/png',
      resourceId: 6,
    });
    assert.equal(changes, 1);
    assert(p.cursorOverride);
    assert(cache.has('web-cursor'));
    const draw = {
      globalAlpha: 1,
      save() {},
      restore() {},
      drawImage(image, ...args) {
        draws.push(args);
      },
    };
    assert(w.DCWebSettings.drawCursor(draw, 100, 100, 50, 50));
    assert.deepEqual(draws[0], [75, 87.5, 50, 25], 'non-square cursor preserves aspect ratio');
    assert(w.DCWebSettings.cursorSupport([50, 50], [1, 0]) > 20);
    assert(w.DCWebSettings.cursorSupport([50, 50], [0, 1]) < 13);
    w.DCWebSettings.open();
    d.getElementById('includeWebMedia').checked = true;
    d.getElementById('exportWebSettings').click();
    await until(() => downloads.length === 1);
    const exported = JSON.parse(downloads[0].text);
    assert(exported.media.background.base64);
    assert(exported.media.cursor.base64);
    assert.equal(exported.settings.cursorName, 'Fixture cursor');
    assert(!('resourceId' in exported.settings));
    p.theme = 'day';
    const imported = d.getElementById('importWebSettings');
    Object.defineProperty(imported, 'files', {
      configurable: true,
      value: [new File([JSON.stringify(exported)], 'settings.json', { type: 'application/json' })],
    });
    imported.dispatchEvent(new w.Event('change'));
    await until(() => !d.getElementById('modal').open);
    assert.equal(p.theme, 'neon');
    assert.equal(p.background.source, 'local');
    assert(p.cursorOverride);
    assert.equal(cache.size, 2);
    w.DCWebSettings.open();
    // 6.18.7: the cursor page is filled when it is first shown
    d.querySelector('[data-settings-tab="cursor"]').click();
    d.getElementById('clearWebCursor').click();
    d.getElementById('webSettingsForm').dispatchEvent(
      new w.Event('submit', { cancelable: true, bubbles: true }),
    );
    await until(() => !d.getElementById('modal').open);
    assert(!p.cursorOverride);
    assert(!w.DCWebSettings.drawCursor(draw, 0, 0, 50, 50));
    console.log(
      'PASS v3.8 local media UI: isolated default iframe, image cache and mode/opacity/toggle, portable background+cursor JSON, import application, aspect-preserving cursor and confirmed built-in fallback. No network or account writes.',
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
