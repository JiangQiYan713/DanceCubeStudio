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
for (const file of ['core', 'units', 'settings-core', 'project', 'cursors', 'web-settings'])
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

const plain = (x) => JSON.parse(JSON.stringify(x));
(async () => {
  try {
    p = w.DCSettings.normalize({
      ...w.DCProject.DEFAULT_SETTINGS,
      lineStyles: undefined,
      gridOpacity: 45,
      gridWidth: 0.7,
      innerNoteOpacity: 50,
      innerNoteModel: undefined,
    });
    await w.DCWebSettings.init(hooks);
    assert.equal(p.innerNoteOpacity, 100);
    assert.equal(d.documentElement.style.getPropertyValue('--panel-opacity-preview'), '0.7');
    w.DCWebSettings.open();
    let form = d.getElementById('webSettingsForm');
    assert(form.noValidate);
    assert.equal(d.querySelector('[data-line=beat] [data-line-prop=opacity]').value, '33.75');
    assert(d.querySelector('[data-line=beat] [data-line-prop=opacity]').checkValidity());
    assert(d.querySelector('[data-line=bar] [data-line-prop=width]').checkValidity());
    d.querySelector('[data-pref=rulerSize]').value = '';
    d.querySelector('[data-pref="background.zoom"]').value = '';
    d.querySelector('[data-theme-hex=accent]').value = 'not-a-color';
    d.getElementById('exportWebSettings').click();
    await until(() => downloads.length === 1);
    let config = JSON.parse(downloads[0].text);
    assert.equal(config.settings.rulerSize, 10);
    assert.equal(config.settings.lineStyles.beat.opacity, 33.75);
    assert.equal(config.settings.customColors.accent, w.DCSettings.COLORS.accent);
    form.querySelector('button[type=submit]').click();
    await until(() => !d.getElementById('modal').open);
    assert.equal(p.lineStyles.bar.width, 1.1199999999999999);
    w.DCWebSettings.open();
    form = d.getElementById('webSettingsForm');
    d.querySelector('[data-pref="background.enabled"]').checked = false;
    d.querySelector('[data-pref="background.enabled"]').dispatchEvent(new w.Event('change'));
    d.getElementById('webBackgroundURL').value = 'javascript:bad';
    d.getElementById('webBackgroundSource').value = 'local';
    d.getElementById('webBackgroundSource').dispatchEvent(new w.Event('change'));
    d.getElementById('exportWebSettings').click();
    await until(() => downloads.length === 2);
    form.querySelector('button[type=submit]').click();
    await until(() => !d.getElementById('modal').open);
    assert(!p.background.enabled);
    const cv = createCanvas(8, 8);
    cv.getContext('2d').fillRect(0, 0, 8, 8);
    const bytes = cv.toBuffer('image/png');
    w.DCWebSettings.open();
    form = d.getElementById('webSettingsForm');
    d.querySelector('[data-pref="background.enabled"]').checked = true;
    d.querySelector('[data-pref="background.enabled"]').dispatchEvent(new w.Event('change'));
    d.getElementById('webBackgroundURL').value = 'invalid unused URL';
    const file = d.getElementById('webBackgroundFile');
    Object.defineProperty(file, 'files', {
      configurable: true,
      value: [new File([bytes], 'wall.png', { type: 'image/png' })],
    });
    file.dispatchEvent(new w.Event('change'));
    assert(d.getElementById('webBackgroundURL').disabled);
    form.querySelector('button[type=submit]').click();
    await until(() => !d.getElementById('modal').open);
    assert.equal(p.background.source, 'local');
    assert(cache.has('web-background'));
    w.DCWebSettings.open();
    form = d.getElementById('webSettingsForm');
    d.getElementById('webBackgroundSource').value = 'url';
    d.getElementById('webBackgroundSource').dispatchEvent(new w.Event('change'));
    d.getElementById('webBackgroundURL').value = 'javascript:bad';
    form.querySelector('button[type=submit]').click();
    await until(() => d.getElementById('webSettingsStatus').textContent.includes('HTTP'));
    assert(d.getElementById('modal').open);
    assert.equal(p.background.source, 'local');
    assert.equal(d.getElementById('webBackgroundURL').getAttribute('aria-invalid'), 'true');
    d.getElementById('webBackgroundURL').value = '';
    form.querySelector('button[type=submit]').click();
    await until(() => !d.getElementById('modal').open);
    assert.equal(p.background.url, '');
    w.DCWebSettings.open();
    form = d.getElementById('webSettingsForm');
    d.querySelector('[data-pref=theme]').value = 'custom';
    d.querySelector('[data-theme-hex=accent]').value = 'invalid';
    form.querySelector('button[type=submit]').click();
    await until(() => d.getElementById('webSettingsStatus').textContent.includes('色号无效'));
    assert(
      !d.getElementById('customThemeColors').closest('[data-settings-page]').hidden,
      'the page with the error is shown',
    );
    assert.equal(d.activeElement.dataset.themeHex, 'accent');
    d.querySelector('[data-theme-hex=accent]').value = '';
    for (const [key, v] of Object.entries({ sidebar: 42, topbar: 0, editor: 65, preview: 85 }))
      d.querySelector('[data-pref="panelOpacity.' + key + '"]').value = String(v);
    assert(!d.querySelector('[data-pref=unitModel]'));
    assert(!d.querySelector('[data-pref=holdTickFrames]'));
    form.querySelector('button[type=submit]').click();
    await until(() => !d.getElementById('modal').open);
    assert.equal(p.unitModel, 'duration');
    assert.equal(p.holdTickFrames, 12);
    assert.deepEqual(plain(p.panelOpacity), { sidebar: 42, topbar: 0, editor: 65, preview: 85 });
    assert.equal(d.documentElement.style.getPropertyValue('--panel-opacity-preview'), '0.85');
    assert(!d.getElementById('appearanceSettingsShortcut').hidden);
    d.getElementById('appearanceSettingsShortcut').click();
    d.getElementById('exportWebSettings').click();
    await until(() => downloads.length === 3);
    config = JSON.parse(downloads[2].text);
    assert.deepEqual(config.settings.panelOpacity, { sidebar: 42, topbar: 0, editor: 65, preview: 85 });
    assert.equal(config.settings.innerNoteOpacity, 100);
    const inactiveDefaults = w.DCSettings.pack({
      ...p,
      background: { ...p.background, enabled: false, source: 'url', url: 'javascript:unused' },
    });
    w.fetch = async () => new Response(JSON.stringify(inactiveDefaults));
    assert(await w.DCWebSettings.loadDefaults());
    inactiveDefaults.settings.background.source = 'local';
    w.fetch = async () => new Response(JSON.stringify(inactiveDefaults));
    assert(await w.DCWebSettings.loadDefaults());
    console.log(
      'PASS v3.8.2 real settings clicks: migrated fractions, optional blanks, inactive branches, active-field errors, section opacity, full inner alpha and JSON/defaults.',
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
