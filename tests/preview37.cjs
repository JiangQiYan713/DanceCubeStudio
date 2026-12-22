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
      createElement(name) {
        assert.equal(name, 'canvas');
        return createCanvas(1, 1);
      },
    },
    createImageBitmap: async (blob) => loadImage(Buffer.from(await blob.arrayBuffer())),
  };
ctx.window = ctx;
vm.createContext(ctx);
for (const file of [
  'core',
  'project',
  'formats',
  'rhythm',
  'mui',
  'skin',
  'preview-shared',
  'preview-calibration',
  'account-core',
  'show',
  'show-preview',
])
  vm.runInContext(fs.readFileSync(distFile(file), 'utf8'), ctx);
const C = ctx.DCCore,
  P = ctx.DCPreview,
  V = ctx.DCShowPreview,
  S = ctx.DCShow,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  near = (a, b, t = 1e-8) => assert(Math.abs(a - b) <= t, `${a} != ${b} within ${t}`);
function light(data, w, x, y) {
  const xx = Math.round(x),
    yy = Math.round(y),
    p = (yy * w + xx) * 4;
  return (((data[p] + data[p + 1] + data[p + 2]) / 3) * data[p + 3]) / 255;
}
function ridge(data, w, point, normal) {
  let max = 0,
    samples = [];
  for (let t = -4; t <= 4; t += 0.04) {
    const value = light(data, w, point[0] + normal[0] * t, point[1] + normal[1] * t);
    samples.push([t, value]);
    max = Math.max(max, value);
  }
  const top = samples.filter(([, v]) => v >= max * 0.98);
  return top.reduce((a, [t, v]) => a + t * v, 0) / top.reduce((a, [, v]) => a + v, 0);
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
        data: new Uint8Array(fs.readFileSync(path.join(__dirname, '../dist/assets/skin', name))),
      })),
      skin = await ctx.DCSkin.create(files);
    assert(skin.previewAlignment, 'the actual default atlas is calibrated');
    assert.equal(skin.previewAlignment.boundary.length, 6);
    near(skin.previewAlignment.boundary[1][0], -285.4, 0.3);
    assert(
      skin.previewAlignment.effectRidges['LightFX-0.png'] < -0.04,
      'intrinsic FX edge is not at its sprite center',
    );
    assert(skin.previewAlignment.noteInsets.every((n) => n.normal > 25 && n.normal < 28));
    for (const side of [360, 600, 960]) {
      const l = P.layout(side, side, skin);
      for (let lane = 1; lane <= 6; lane++) {
        const d = P.effectDescriptor(skin, l, String(lane));
        for (const field of ['frame', 'frame2', 'frame3'])
          assert.deepEqual(
            Array.from(d.fieldAnchors[field]),
            Array.from(l.boundary[lane - 1]),
            'FX ring origin is concentric with the note',
          );
        assert.deepEqual(Array.from(l.points[lane - 1]), Array.from(l.boundary[lane - 1]));
      }
    }

    const classic = C.validateChart({ bpm: 120, notes: [{ lane: 1, beat: 2, end: null }] });
    for (const speed of [1, 2.5, 8, 12]) {
      const flight = 3 / speed,
        show = V.create(S.previewSource(S.upgrade(classic)), speed);
      near(P.flight(speed), flight);
      near(show.flight, flight);
      near(show.index.speed, P.motionRate(speed));
      const rate = P.motionRate(speed),
        item = { time: 3, end: null, scroll: 3, endScroll: null, n: { beat: 6, end: null } },
        before = P.ordinary(item, 3 - flight - 0.001, 3 - flight - 0.001, rate, [0, 0], [100, 0], 0.2),
        born = P.ordinary(item, 3 - flight + 0.001, 3 - flight + 0.001, rate, [0, 0], [100, 0], 0.2),
        hit = P.ordinary(item, 3, 3, rate, [0, 0], [100, 0], 0.2);
      assert(!before.head.visible);
      assert(born.head.visible && born.head.size > 0);
      assert(!hit.head.visible, 'tap disappears exactly when playback crosses its chart time');
    }
    const l = P.layout(600, 600, skin),
      outerDistance =
        l.points.reduce((sum, p, i) => sum + Math.hypot(p[0] - l.starts[i][0], p[1] - l.starts[i][1]), 0) / 6,
      innerDistance = Math.hypot(
        l.innerStart[0][0] - l.innerEnd[0][0],
        l.innerStart[0][1] - l.innerEnd[0][1],
      );
    near(outerDistance, innerDistance, 0.6);
    const session = (chart, settings) =>
      ctx.DCProject.normalize({
        format: 'dc-studio-3',
        song: { title: 'Fixture', artist: '' },
        charts: [chart],
        activeChartId: chart.id,
        settings,
      });
    assert.equal(session(classic, { noteSpeed: 20 }).settings.noteSpeed, 12);
    assert.equal(session(classic, { noteSpeed: 3 }).settings.noteSpeed, 7.5);
    assert.equal(session(S.upgrade(classic), { noteSpeed: 3, showSpeed: 7 }).settings.noteSpeed, 7.8);
    assert.equal(
      session(classic, { noteSpeed: 2, showSpeed: 9, previewSpeedModel: 'flight-2.5' }).settings.noteSpeed,
      2,
    );
    assert(!('showSpeed' in session(classic, { noteSpeed: 2 }).settings));
    const html = fs.readFileSync(path.join(__dirname, '../dist/index.html'), 'utf8'),
      ui = new JSDOM(html).window.document;
    for (const id of ['rate', 'noteSpeed', 'brightness'])
      assert(ui.getElementById(id).closest('.preview-side'));
    const slider = ui.getElementById('noteSpeed');
    assert.equal(slider.type, 'number', 'exact numbers are typed');
    assert.equal(slider.min, '1');
    assert.equal(slider.max, '12');
    assert(ui.querySelector('#liveSurface #stage'));
    assert.equal(ui.querySelectorAll('#hitFx').length, 0);
    assert.equal(ui.querySelectorAll('#noteSpeed').length, 1);
    const archive = fs.readFileSync(
        path.join(__dirname, '../reference-assets/classic-preview/machine-classic-preview-original.zip'),
      ),
      audit = JSON.parse(
        fs.readFileSync(path.join(__dirname, '../reference-assets/classic-preview/asset-audit.json')),
      );
    assert.equal(crypto.createHash('sha256').update(archive).digest('hex'), audit.archive_sha256);
    assert.equal(audit.files.filter((f) => f.name.endsWith('.png')).length, 69);
    assert.equal(audit.files.filter((f) => f.name.endsWith('.ico')).length, 1);
    console.log(
      'PASS v3.7 actual-atlas calibration: concentric FX origins across 6 lanes × 3 canvas sizes; glyph-center alignment, exact hit disappearance, shared 3/v flight + inner travel ratio, settings migration, right-side unified slider, original ZIP audit/hash.',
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
