'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { createCanvas, loadImage } = require(
    require.resolve('@napi-rs/canvas', { paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES] }),
  );
const root = path.join(__dirname, '../dist'),
  dom = new JSDOM(
    '<dialog id="modal"><div id="modalBody"></div></dialog><input id="skinFile" type="file"><input id="skinReplaceFile" type="file">',
    { url: 'https://fixture.invalid/', runScripts: 'outside-only' },
  ),
  w = dom.window,
  d = w.document,
  map = new WeakMap(),
  downloads = [],
  notices = [];
Object.assign(w, { TextEncoder, TextDecoder, Blob, File, Response, DecompressionStream });
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new w.Event('close'));
};
w.HTMLElement.prototype.getBoundingClientRect = function () {
  const width = 500,
    height = this.tagName === 'CANVAS' ? (this.height * width) / this.width : 500;
  return { left: 0, top: 0, width, height };
};
w.createImageBitmap = async (blob) => loadImage(Buffer.from(await blob.arrayBuffer()));
w.HTMLCanvasElement.prototype.getContext = function () {
  let cv = map.get(this);
  if (!cv) {
    cv = createCanvas(this.width || 1, this.height || 1);
    map.set(this, cv);
  }
  if (cv.width !== this.width) cv.width = this.width;
  if (cv.height !== this.height) cv.height = this.height;
  const c = cv.getContext('2d');
  return new Proxy(c, {
    get(t, k) {
      if (k === 'drawImage') return (img, ...args) => t.drawImage(map.get(img) || img, ...args);
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
};
for (const f of ['core', 'mui', 'skin-format', 'skin']) w.eval(fs.readFileSync(distFile(f), 'utf8'));
const $ = (id) => d.getElementById(id),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, msg) {
  for (let i = 0; i < 300; i++) {
    if (fn()) return;
    await sleep(20);
  }
  throw Error('Timeout ' + msg + ': ' + notices.at(-1));
}
(async () => {
  try {
    const files = [
        'example.jpg',
        'main.plist',
        'main.png',
        'Mask.png',
        'preview.json',
        'script-key-6K.mui',
      ].map((name) => ({
        name,
        data: new Uint8Array(fs.readFileSync(path.join(root, 'assets/skin', name))),
      })),
      current = await w.DCSkin.create(files),
      F = w.DCSkinFormat,
      C = w.DCCore,
      web = F.webFiles(current),
      manifest = F.decode(web).manifest;
    assert.equal(manifest.format, 'dc-web-skin-1');
    assert(Array.isArray(manifest.configuration.nodes.find((n) => n.name === 'note-[1-6]').props.size));
    assert.equal(
      typeof manifest.configuration.nodes.find((n) => n.name === 'note-[1-6]').props.type,
      'number',
    );
    const nativeOnly = web.filter((f) => !(/\.(mui|plist)$/i.test(f.name) || f.name === 'preview.json')),
      nativeSkin = await w.DCSkin.create(nativeOnly);
    assert.equal(nativeSkin.title, current.title);
    assert.equal(F.manifest(nativeSkin).metadata.desc, manifest.metadata.desc);
    const next = await w.DCSkin.create(web);
    assert.deepEqual(
      Array.from(next.position('note-1', [0, 0], 'pos2')),
      Array.from(current.position('note-1', [0, 0], 'pos2')),
    );
    assert.equal(Object.keys(next.atlas.frames).length, Object.keys(current.atlas.frames).length);
    assert.equal(F.boxes(next.atlas).length, Object.keys(next.atlas.frames).length);
    assert.throws(() =>
      F.docOf({ ...manifest, configuration: { ...manifest.configuration, comments: ['not a comment'] } }),
    );
    assert.throws(() => F.docOf({ ...manifest, webConfig: { hue: 'url(https://example.invalid)' } }));
    let applied, saved;
    await w.DCSkin.openTool(current, {
      openModal: (html) => {
        $('modalBody').innerHTML = html;
        $('modal').showModal();
      },
      toast: (s) => notices.push(s),
      download: (blob, name) => downloads.push({ blob, name }),
      saveSkin: async (files) => (saved = files),
      onApplied: async (skin) => (applied = skin),
    });
    assert($('skinEditor').textContent.includes('网页组件配置'));
    assert($('skinMalodyExport'));
    assert(!d.querySelector('.skin-compat-dialog'));
    $('webOpacity').value = '75';
    $('webSaveConfig').click();
    await until(() => notices.some((n) => n.includes('JSON 草稿')), 'web parameter save');
    $('skinExportBtn').click();
    await until(() => downloads.length === 1, 'web export');
    assert.equal(downloads[0].name, 'DanceCube_Web_Skin.zip');
    const packed = await C.unzip(await downloads[0].blob.arrayBuffer()),
      config = F.decode(packed).manifest;
    assert.equal(config.webConfig.opacity, 75);
    assert(
      packed
        .find((f) => f.name === 'main.png')
        .data.every((b, i) => b === files.find((f) => f.name === 'main.png').data[i]),
    );
    $('skinAtlasBtn').click();
    await until(() => $('skinAssetCanvas')?.onpointermove, 'atlas overlay');
    const boxes = F.boxes(next.atlas),
      // Repeated animation frames share one rectangle; use a frame that is alone at its centre.
      alone = (a) => {
        const x = a.x + a.w / 2,
          y = a.y + a.h / 2;
        return boxes.filter((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h).length === 1;
      },
      box = boxes.find(alone),
      cv = $('skinAssetCanvas');
    // jsdom has no onpointermove property handler, so call it directly.
    cv.onpointermove(
      new w.MouseEvent('pointermove', {
        clientX: ((box.x + box.w / 2) / cv.width) * 500,
        clientY: ((box.y + box.h / 2) / cv.width) * 500,
        bubbles: true,
      }),
    );
    assert($('atlasHoverInfo').textContent.includes(box.name));
    assert($('atlasHoverInfo').textContent.includes('#' + box.index));
    assert($('atlasHoverInfo').textContent.includes('定位点'));
    if (process.env.DC_SKIN_QA_IMAGE)
      fs.writeFileSync(process.env.DC_SKIN_QA_IMAGE, map.get(cv).toBuffer('image/png'));
    $('skinMalodyExport').click();
    const dialog = d.querySelector('.skin-compat-dialog');
    assert(dialog?.open);
    dialog.querySelector('#compatEncoding').value = 'bom';
    dialog.querySelector('#compatEol').value = 'crlf';
    dialog.querySelector('#compatWeb').checked = true;
    dialog.querySelector('form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => downloads.length === 2, 'Malody export');
    assert.equal(downloads[1].name, 'DanceCube_Malody_Skin.msz');
    assert(!d.querySelector('.skin-compat-dialog'));
    const legacy = await C.unzip(await downloads[1].blob.arrayBuffer());
    assert(!legacy.some((f) => f.name === 'dc-skin.json'));
    for (const name of ['main.plist', 'preview.json', 'script-key-6K.mui'])
      assert.deepEqual(Array.from(legacy.find((f) => f.name === name).data.slice(0, 3)), [239, 187, 191]);
    const muiText = new TextDecoder().decode(legacy.find((f) => f.name.endsWith('.mui')).data);
    assert(muiText.includes('\r\n'));
    const rebuilt = await w.DCSkin.create(legacy);
    assert.equal(rebuilt.webConfig.opacity, 75);
    assert.deepEqual(
      Array.from(rebuilt.position('note-6', [0, 0], 'pos2')),
      Array.from(current.position('note-6', [0, 0], 'pos2')),
    );
    assert.equal(
      rebuilt.atlas.frames['PressFX-0.png'].textureRect,
      current.atlas.frames['PressFX-0.png'].textureRect,
    );
    $('skinApplyBtn').click();
    await until(() => applied && saved, 'apply');
    assert(applied.webManifest);
    assert.equal(applied.webConfig.opacity, 75);
    assert(saved.some((f) => f.name === 'dc-skin.json'));
    console.log(
      'PASS real skin workshop DOM: authoritative typed JSON ZIP, unchanged PNGs, atlas bounds/pivot hover, deferred Malody dialog, UTF-8 BOM/CRLF and UIS+PLIST roundtrip, web-only settings and application.',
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
