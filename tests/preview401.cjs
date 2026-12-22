'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { createCanvas, loadImage } = require(
    require.resolve('@napi-rs/canvas', {
      paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
    }),
  );
const dom = new JSDOM(''),
  root = path.join(__dirname, '../dist'),
  ctx = {
    console,
    TextEncoder,
    TextDecoder,
    Blob,
    Response,
    DecompressionStream,
    setTimeout,
    clearTimeout,
    crypto: crypto.webcrypto,
    DOMParser: dom.window.DOMParser,
    document: {
      createElement() {
        return createCanvas(1, 1);
      },
    },
    createImageBitmap: async (b) => loadImage(Buffer.from(await b.arrayBuffer())),
  };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of [
  'core',
  'units',
  'settings-core',
  'project',
  'formats',
  'rhythm',
  'mui',
  'skin',
  'preview-assets',
  'hold-effects',
  'preview-shared',
  'preview-calibration',
  'account-core',
  'show',
  'editor-skin',
  'show-preview',
])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
const near = (a, b, t = 1e-6) => assert(Math.abs(a - b) < t, `${a} != ${b}`),
  plain = (x) => JSON.parse(JSON.stringify(x));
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
      skin = await ctx.DCSkin.create(files),
      P = ctx.DCPreview,
      A = ctx.DCPreviewAssets,
      S = ctx.DCSettings,
      V = ctx.DCShowPreview;
    assert.equal(S.normalize({}).playfieldOpacity, 100);
    assert.equal(S.normalize({ playfieldOpacity: 0 }).playfieldOpacity, 0);
    assert.equal(S.normalize({ playfieldOpacity: 500 }).playfieldOpacity, 100);
    assert.equal(
      S.unpack(S.pack({ ...ctx.DCProject.DEFAULT_SETTINGS, playfieldOpacity: 42 })).playfieldOpacity,
      42,
    );
    const bgSize = P.pair(skin.config('_bg').size, [654.5, 709.1]);
    for (const [w, h] of [
      [340, 500],
      [828, 808],
      [1600, 900],
      [900, 1600],
    ]) {
      const l = P.layout(w, h, skin),
        shift = P.layout(w, h, skin, { previewOffsets: { outer: 17, inner: -9, spawn: 6, holdFx: 3 } }),
        p = l.picture;
      near(p.w / p.h, 700 / 808);
      near((l.frameWidth * l.scale) / p.w, 0.9);
      near(p.x + p.w / 2, w / 2);
      near(p.y + p.h / 2, h / 2);
      assert(p.x >= -1e-8 && p.y >= -1e-8 && p.x + p.w <= w + 1e-8 && p.y + p.h <= h + 1e-8);
      for (let lane = 0; lane < 6; lane++) {
        near(
          Math.hypot(shift.points[lane][0] - l.points[lane][0], shift.points[lane][1] - l.points[lane][1]) *
            l.scale,
          17 * p.scale,
        );
        near(
          Math.hypot(
            shift.innerEnd[lane][0] - l.innerEnd[lane][0],
            shift.innerEnd[lane][1] - l.innerEnd[lane][1],
          ) * l.scale,
          9 * p.scale,
        );
        near(
          Math.hypot(shift.starts[lane][0] - l.starts[lane][0], shift.starts[lane][1] - l.starts[lane][1]) *
            l.scale,
          6 * p.scale,
        );
        for (const inner of [false, true])
          for (const multi of [false, true])
            for (const mode of [{}, { hex: true }, { cursor: true }])
              assert.deepEqual(
                plain(P.noteEnd(l, lane, inner, multi, [70, 36], mode)),
                plain((inner ? l.innerBoundary : l.boundary)[lane]),
              );
      }
      for (const b of P.spectrumBars(w, h, new Uint8Array(128).fill(255))) {
        near(b.left + b.width + b.right, w);
        assert(b.left >= -1e-8 && b.right + b.width <= w + 1e-8);
        assert(b.left + b.width <= p.x - 8 * p.scale + 1e-8);
        assert(b.right >= p.x + p.w + 8 * p.scale - 1e-8);
        near(w - b.left - b.width, b.right);
      }
    }
    const l = P.layout(828, 808, skin),
      innerCanvas = createCanvas(828, 808),
      ic = innerCanvas.getContext('2d');
    P.drawFrame(ic, skin, l, { inner: true });
    const pixels = ic.getImageData(0, 0, 828, 808).data;
    for (let i = 0; i < 6; i++) {
      const p = l.innerBoundary[i],
        n = l.innerNormals[i],
        x = l.cx + p[0] * l.scale,
        y = l.cy + p[1] * l.scale;
      let max = 0,
        best = 0;
      const samples = [];
      for (let t = -8; t <= 8; t += 0.1) {
        const xx = Math.round(x + n[0] * t),
          yy = Math.round(y + n[1] * t),
          k = (yy * 828 + xx) * 4,
          v = ((pixels[k] + pixels[k + 1] + pixels[k + 2]) * pixels[k + 3]) / 255;
        samples.push([t, v]);
        if (v > max) {
          max = v;
          best = t;
        }
      }
      const top = samples.filter(([, v]) => v >= max * 0.98);
      best = top.reduce((sum, [t, v]) => sum + t * v, 0) / top.reduce((sum, [, v]) => sum + v, 0);
      assert(max > 50, 'actual inner judgement edge exists at lane ' + i);
      assert(Math.abs(best) < 1.8, 'actual inner texture edge and note center agree: ' + best);
    }
    const imageNames = new Map();
    for (const folder of ['holds', 'hit'])
      for (const f of JSON.parse(fs.readFileSync(path.join(root, 'assets/show', folder, 'manifest.json')))
        .files) {
        const bytes = fs.readFileSync(path.join(root, 'assets/show', folder, f.filename));
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), f.sha256);
        const img = await loadImage(bytes);
        A.sprites.set(f.filename, img);
        imageNames.set(img, f.filename);
      }
    for (const f of JSON.parse(fs.readFileSync(path.join(root, 'assets/show/manifest.json'))).files) {
      const img = await loadImage(fs.readFileSync(path.join(root, 'assets/show', f.filename)));
      V.sprites.set(f.filename, img);
      imageNames.set(img, f.filename);
    }
    const output = createCanvas(828, 808),
      base = output.getContext('2d'),
      draws = [],
      c = new Proxy(base, {
        get(t, k) {
          if (k === 'drawImage')
            return (img, ...args) => {
              draws.push({ name: imageNames.get(img), matrix: t.getTransform(), args });
              return t.drawImage(img, ...args);
            };
          const v = t[k];
          return typeof v === 'function' ? v.bind(t) : v;
        },
        set(t, k, v) {
          t[k] = v;
          return true;
        },
      });
    for (let i = 0; i < 6; i++) {
      const d = P.effectDescriptor(skin, l, 'ABCDEF'[i]),
        interval = Number(d.cfg.interval || 18) / 1000;
      for (let f = 0; f < 7; f++) {
        draws.length = 0;
        P.drawEffects(c, skin, l, d, { time: 1, end: null, n: { end: null } }, 1 + (f + 0.1) * interval, {
          playing: true,
        });
        assert.equal(draws.length, 1);
        assert.equal(draws[0].name, 10050 + f + '.png');
        const m = draws[0].matrix,
          n = l.innerNormals[i];
        near(m.a * n[0] + m.b * n[1], 0, 1e-5);
        near(m.e, l.cx + d.point[0] * l.scale, 1e-4);
        near(m.f, l.cy + d.point[1] * l.scale, 1e-4);
      }
    }
    draws.length = 0;
    P.drawEffects(c, skin, l, P.effectDescriptor(skin, l, 'A'), { time: 1, end: null, n: { end: null } }, 2, {
      playing: true,
    });
    assert.equal(draws.length, 0, 'seven-frame sequence does not freeze on its last frame');
    const called = [],
      original = skin.draw;
    skin.draw = function (c, name, ...args) {
      called.push(name);
      return original.call(this, c, name, ...args);
    };
    ctx.DCEditorSkin.draw(
      c,
      skin,
      { type: 'outer', position: '1', beat: 0, end: null, multi: false },
      100,
      300,
      300,
      22,
    );
    assert(called.includes('guangbiaoa.png'));
    called.length = 0;
    ctx.DCEditorSkin.draw(
      c,
      skin,
      { type: 'outer', position: '1', beat: 0, end: null, multi: true },
      100,
      300,
      300,
      22,
    );
    assert(called.includes('guangbiaob.png'));
    draws.length = 0;
    ctx.DCEditorSkin.draw(
      c,
      skin,
      { type: 'inner', position: 'A', beat: 0, end: null, multi: false },
      100,
      300,
      300,
      22,
    );
    assert(draws.some((d) => d.name === 'cursor3.png'));
    draws.length = 0;
    ctx.DCEditorSkin.draw(
      c,
      skin,
      { type: 'inner', position: 'A', beat: 0, end: 4, multi: true },
      100,
      300,
      100,
      22,
    );
    assert.equal(draws.filter((d) => d.name === '10069.png').length, 2);
    skin.draw = original;
    const html = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8')).window.document;
    for (const id of ['stageTitle', 'stageLevel', 'stageStatus', 'fpsCounter'])
      assert(!html.querySelector('.stage-canvas-box').contains(html.getElementById(id)));
    assert(html.querySelector('.stage-foot #fpsCounter'));
    assert(html.querySelector('.stage-canvas-box #spectrumCanvas'));
    const css = fs.readFileSync(path.join(root, 'css/shell.css'), 'utf8').replace(/\s+/g, '');
    assert(css.includes('#previewCanvas{opacity:var(--playfield-opacity,1);}'));
    assert(!/\.preview-panel\{[^}]*;opacity:/.test(css), 'panel opacity never dims the playfield');
    if (process.env.DC_QA_IMAGE) {
      const bg = await loadImage(path.join(root, 'assets/Crush BETA(VIP).jpg')),
        chart = ctx.DCShow.parseTXT('1-4\nA-4\n2-5-8\nCD-6-9\n4R120-7-10\n', { bpm: 120, slot: 105 }),
        engine = V.create(chart, 5);
      const qa = createCanvas(828 * 3, 860),
        q = qa.getContext('2d');
      q.fillStyle = '#15111f';
      q.fillRect(0, 0, qa.width, qa.height);
      for (const [i, time] of [0.7, 2.02, 3.7].entries()) {
        q.save();
        q.translate(i * 828, 40);
        const p = P.scene(828, 808);
        q.save();
        q.beginPath();
        q.rect(p.x, p.y, p.w, p.h);
        q.clip();
        q.drawImage(bg, p.x, p.y, p.w, p.h);
        q.fillStyle = '#000b';
        q.fillRect(p.x, p.y, p.w, p.h);
        V.draw(q, 828, 808, engine, time, { skin, playing: true, prefs: ctx.DCProject.DEFAULT_SETTINGS });
        q.restore();
        q.fillStyle = '#bb95ee';
        for (const b of P.spectrumBars(828, 808, new Uint8Array(128).fill(130))) {
          q.fillRect(b.left, b.y, b.width, b.height);
          q.fillRect(b.right, b.y, b.width, b.height);
        }
        q.fillStyle = '#ddd';
        q.font = '16px sans-serif';
        q.fillText('SHOW  /  ' + time.toFixed(2) + 's', 72, -14);
        q.restore();
      }
      fs.writeFileSync(process.env.DC_QA_IMAGE, qa.toBuffer('image/png'));
    }
    console.log(
      'PASS 700:808 scene / 0.9 frame ratio, scaled reference-pixel offsets, center-on-line ordinary/hex/cursor targets, actual inner-edge alignment, symmetric safe spectrum, original 10050–10056 order / six parallel tangents, skin editor glyphs and independent opacity/HUD placement.',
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
