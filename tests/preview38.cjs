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
    createImageBitmap: async (blob) => loadImage(Buffer.from(await blob.arrayBuffer())),
  };
ctx.window = ctx;
vm.createContext(ctx);
for (const file of [
  'core',
  'settings-core',
  'project',
  'formats',
  'rhythm',
  'mui',
  'skin',
  'preview-assets',
  'preview-shared',
  'preview-calibration',
  'account-core',
  'show',
  'show-preview',
])
  vm.runInContext(fs.readFileSync(distFile(file), 'utf8'), ctx);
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
        data: new Uint8Array(fs.readFileSync(path.join(__dirname, '../dist/assets/skin', name))),
      })),
      skin = await ctx.DCSkin.create(files),
      P = ctx.DCPreview;
    const frame = skin.sprites.get('bg-0.png'),
      w = frame.sw,
      h = frame.sh,
      cv = createCanvas(w, h),
      cc = cv.getContext('2d');
    skin.draw(cc, 'bg-0.png', w / 2, h / 2, w, h);
    const before = cc.getImageData(0, 0, w, h).data;
    cc.clearRect(0, 0, w, h);
    skin.draw(cc, 'bg-0.png', w / 2, h / 2, w, h, 0, 1, { maskRect: [52, 43, 495, 137] });
    const after = cc.getImageData(0, 0, w, h).data;
    let removed = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (x >= 52 && x < 495 && y >= 43 && y < 137) {
          assert.equal(after[i + 3], 0);
          if (before[i + 3]) removed++;
        } else
          for (let k = 0; k < 4; k++)
            assert.equal(
              after[i + k],
              before[i + k],
              'mask does not change pixels outside the old text rectangle',
            );
      }
    assert(removed > 200);
    for (const record of JSON.parse(
      fs.readFileSync(path.join(__dirname, '../dist/assets/show/holds/manifest.json')),
    ).files) {
      const b = fs.readFileSync(path.join(__dirname, '../dist/assets/show/holds', record.filename));
      assert.equal(crypto.createHash('sha256').update(b).digest('hex'), record.sha256);
      ctx.DCPreviewAssets.sprites.set(record.filename, await loadImage(b));
    }
    for (const side of [360, 600]) {
      const g = P.layout(side, side, skin);
      for (let lane = 0; lane < 6; lane++)
        for (const inner of [false, true])
          for (const multi of [false, true])
            for (const size of [
              [52.8, 52.8],
              [70, 36],
            ]) {
              const point = inner ? g.innerBoundary[lane] : g.boundary[lane],
                end = P.noteEnd(g, lane, inner, multi, size, { hex: true });
              assert.deepEqual(Array.from(end), Array.from(point), 'hex glyph center equals judgement plane');
              const image = createCanvas(side, side),
                ic = image.getContext('2d');
              assert(
                ctx.DCPreviewAssets.draw(
                  ic,
                  ctx.DCPreviewAssets.name(inner, multi),
                  g.cx + end[0] * g.scale,
                  g.cy + end[1] * g.scale,
                  size[0] * g.scale,
                  size[1] * g.scale,
                  skin,
                ),
              );
            }
    }
    const l = P.layout(600, 600, skin, { previewOffsets: {}, innerNoteOpacity: 50 }),
      rings = [],
      mock = {
        save() {},
        restore() {},
        beginPath() {},
        arc(...a) {
          rings.push({ args: a, width: this.lineWidth, alpha: this.globalAlpha });
        },
        stroke() {},
      };
    for (const progress of [0.1, 0.6, 0.999999]) P.approachRing(mock, l, l.innerEnd[0], 20, progress);
    assert(rings[0].args[2] > rings[1].args[2]);
    assert(Math.abs(rings[2].args[2] - 20) < 0.001);
    assert(rings.every((r) => r.width === 1 && r.alpha === 0.3));
    function laser(time, multi = true) {
      const out = createCanvas(600, 600),
        c = out.getContext('2d'),
        d = P.effectDescriptor(skin, l, 'A');
      P.drawInnerHold(c, l, d, { time: 1, multi }, time, { playing: true, hitFx: 100 });
      return out.toBuffer('image/png');
    }
    assert(laser(1.145).equals(laser(1.155)), 'laser advances at the skin outer-hold frame interval');
    assert(!laser(1.145).equals(laser(1.215)));
    assert(!laser(1.145, true).equals(laser(1.145, false)));
    const source = ctx.DCShow.parseTXT('A-4\nBC-6-10\n4R120-8-12\n', { bpm: 120, slot: 105 }),
      engine = ctx.DCShowPreview.create(source, 8),
      out = createCanvas(600, 600),
      c = out.getContext('2d');
    for (const item of JSON.parse(fs.readFileSync(path.join(__dirname, '../dist/assets/show/manifest.json')))
      .files)
      ctx.DCShowPreview.sprites.set(
        item.filename,
        await loadImage(fs.readFileSync(path.join(__dirname, '../dist/assets/show', item.filename))),
      );
    const rotations = [],
      original = P.drawFrame;
    P.drawFrame = (canvas, s, l, o) => {
      rotations.push(o);
      return original(canvas, s, l, o);
    };
    ctx.DCShowPreview.draw(c, 600, 600, engine, 4.5, {
      skin,
      playing: true,
      labels: false,
      prefs: ctx.DCProject.DEFAULT_SETTINGS,
    });
    assert(Math.abs(engine.frameAngle(4.5)) > 0, 'fixture contains an active rotating slide');
    assert.equal(rotations.length, 2);
    assert.equal(rotations[0].rotation, engine.frameAngle(4.5), 'outer show frame follows the active slide');
    assert(!rotations[1].rotation, 'inner frame remains stationary');
    console.log(
      'PASS v3.8 actual PNG/Canvas: precise transparent text mask with unchanged surrounding pixels, original hex texture hashes, shrinking 1px/30% approach ring, same-cadence green/magenta sustain laser and outer frame rotation with stationary inner frame.',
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
