'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  { createCanvas } = require(
    require.resolve('@napi-rs/canvas', { paths: [process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES] }),
  );
const x = {
  console,
  TextEncoder,
  TextDecoder,
  setTimeout,
  document: { createElement: () => createCanvas(1, 1) },
};
x.window = x;
vm.createContext(x);
for (const f of ['core', 'preview-assets', 'preview-shared', 'hold-effects'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
(async () => {
  const P = x.DCPreview,
    H = x.DCHoldEffects,
    l = P.layout(828, 808, null),
    base = createCanvas(828, 808).getContext('2d');
  let images = 0,
    strokes = 0;
  const c = new Proxy(base, {
    get(t, k) {
      if (k === 'stroke')
        return () => {
          strokes++;
          t.stroke();
        };
      if (k === 'drawImage')
        return (...a) => {
          images++;
          t.drawImage(...a);
        };
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
  await H.prepare({});
  assert.equal(H.cache.size, 24);
  for (let frame = 0; frame < 40; frame++)
    for (let lane = 0; lane < 6; lane++)
      P.drawInnerHold(
        c,
        l,
        { index: lane, noteSize: [52.8, 52.8], cfg: { interval: 70 }, webConfig: {} },
        { time: 0, multi: lane % 2 === 0 },
        frame / 120,
        { hitFx: 100, playing: true },
      );
  assert.equal(images, 240);
  assert.equal(strokes, 0, 'active inner holds issue no per-frame blurred arc strokes');
  assert.equal(H.cache.size, 24, 'canvas size and note count do not create duplicate raster frames');
  const a = H.cache.values().next().value.toBuffer('image/png');
  await H.prepare({ hue: 90 });
  const b = [...H.cache.values()][24].toBuffer('image/png');
  assert(!a.equals(b));
  for (const hue of [45, 100, 125, 150]) await H.prepare({ hue });
  assert(H.cache.size <= H.LIMIT);
  const before = images;
  P.drawInnerHold(
    c,
    l,
    { index: 0, noteSize: [52.8, 52.8], cfg: {}, webConfig: {} },
    { time: 0, multi: false },
    1,
    { hitFx: 100, playing: false },
  );
  assert.equal(images, before);
  for (let lane = 0; lane < 6; lane++) {
    const d = P.effectDescriptor(null, l, String(lane + 1));
    for (const f of ['frame', 'frame2', 'frame3'])
      assert.deepEqual(Array.from(d.fieldAnchors[f]), Array.from(l.points[lane]));
  }
  assert.equal(P.REFERENCE.frameRatio, 0.9);
  console.log(
    'PASS inner sustain cache: 240 image draws / 0 blurred live strokes, bounded style cache, hue variation and pause; all outer FX origins concentric, frame/background ratio 0.9.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
