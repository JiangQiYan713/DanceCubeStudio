'use strict';
const distFile = require('./dist-file.cjs');
// Render test frames from the actual built-in skin. No network, screenshots or video assets.
const fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { createCanvas, loadImage } = require(
  process.env.DC_CANVAS ||
    require.resolve('@napi-rs/canvas', {
      paths: [__dirname, process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
    }),
);
const x = { console, TextEncoder, TextDecoder, URL };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'rec-core']) vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
(async () => {
  const root = path.join(__dirname, '../dist/assets/skin'),
    atlas = JSON.parse(fs.readFileSync(path.join(root, 'atlas.json'))),
    image = await loadImage(path.join(root, 'main.png')),
    R = x.DCRecCore,
    C = x.DCCore,
    frames = [];
  for (const name of ['guangbiaoa.png', 'guangbiaob.png', 'guangbiaoc.png', 'changtiao.png']) {
    const f = atlas.frames[name],
      num = (s) => s.match(/-?\d+/g).map(Number),
      [sx, sy, w, h] = num(f.textureRect),
      [sw, sh] = num(f.spriteSourceSize),
      [ox, oy] = num(f.spriteOffset),
      crop = createCanvas(w, h),
      cc = crop.getContext('2d');
    if (f.textureRotated) {
      cc.translate(0, h);
      cc.rotate(-Math.PI / 2);
      cc.drawImage(image, sx, sy, h, w, 0, 0, h, w);
    } else cc.drawImage(image, sx, sy, w, h, 0, 0, w, h);
    const cv = createCanvas(48, 48),
      ctx = cv.getContext('2d');
    ctx.drawImage(
      crop,
      ((-sw / 2 + (sw - w) / 2 + ox) * 48) / sw + 24,
      ((-sh / 2 + (sh - h) / 2 - oy) * 48) / sh + 24,
      (w * 48) / sw,
      (h * 48) / sh,
    );
    frames.push(cv);
  }
  const models = frames.map((cv, i) => R.template(cv.getContext('2d').getImageData(0, 0, 48, 48), i)),
    canvas = createCanvas(480, 480),
    c = canvas.getContext('2d'),
    geometry = R.defaultGeometry(480, 480);
  geometry.points = C.ANGLES.map((a) => [
    240 + Math.cos((a * Math.PI) / 180) * 175,
    240 + Math.sin((a * Math.PI) / 180) * 175,
  ]);
  geometry.size = 32;
  const tracker = new R.Tracker({ fps: 60, flight: 0.3125, threshold: 0.59 }),
    chart = [
      { lane: 0, time: 1 },
      { lane: 1, time: 2, multi: true },
      { lane: 4, time: 2, multi: true },
      { lane: 2, time: 3, end: 4 },
      { lane: 5, time: 4.75 },
    ];
  let sampled;
  for (let i = 0; i < 360; i++) {
    const t = i / 60;
    c.fillStyle = '#121419';
    c.fillRect(0, 0, 480, 480);
    const verts = R.boundary(geometry);
    c.strokeStyle = '#656a75';
    c.lineWidth = 2;
    c.beginPath();
    verts.forEach((p, j) => (j ? c.lineTo(...p) : c.moveTo(...p)));
    c.closePath();
    c.stroke();
    for (const n of chart) {
      const a = (C.ANGLES[n.lane] * Math.PI) / 180,
        nx = Math.cos(a),
        ny = Math.sin(a);
      let q = 1 - (n.time - t) / 0.3125;
      const tail = n.end ? 1 - (n.end - t) / 0.3125 : null;
      if (n.end && t >= n.time && t < n.end) q = 1;
      if (n.end && q > 0.1 && q <= 1.08 && tail < 1.08) {
        c.strokeStyle = '#60a5e1';
        c.lineWidth = 17;
        c.beginPath();
        c.moveTo(240 + nx * 175 * Math.min(1, q), 240 + ny * 175 * Math.min(1, q));
        c.lineTo(240 + nx * 175 * Math.max(0.1, tail), 240 + ny * 175 * Math.max(0.1, tail));
        c.stroke();
      }
      if (q > 0.12 && q <= 1.08 && t < (n.end || n.time))
        c.drawImage(frames[n.multi ? 1 : 0], 240 + nx * 175 * q - 16, 240 + ny * 175 * q - 16, 32, 32);
      if (n.end && tail > 0.12 && tail <= 1.08 && t < n.end)
        c.drawImage(frames[2], 240 + nx * 175 * tail - 16, 240 + ny * 175 * tail - 16, 32, 32);
    }
    const f = c.getImageData(0, 0, 480, 480);
    if (i === 48) sampled = f;
    tracker.push(t, R.scan(f, geometry, models, { threshold: 0.59 }));
  }
  const events = tracker.done();
  if (process.env.REC_DEBUG) console.log(JSON.stringify(events));
  assert.equal(events.filter((e) => e.type === 'head').length, 5);
  assert.equal(events.filter((e) => e.type === 'tail').length, 1);
  for (const n of chart)
    assert(
      events.some((e) => e.lane === n.lane && e.type === 'head' && Math.abs(e.time - n.time) < 1 / 60),
      'correct lane and hit time',
    );
  const fitted = R.autoGeometry(R.edges(sampled), 480, 480);
  assert(Math.hypot(fitted.center[0] - 240, fitted.center[1] - 240) < 15, 'hex center fit');
  assert(
    Math.abs(Math.hypot(fitted.points[0][0] - 240, fitted.points[0][1] - 240) - 175) < 15,
    'hex radius fit',
  );
  const adapted = R.adaptTemplate(frames[0].getContext('2d').getImageData(0, 0, 48, 48), models[0]);
  assert.equal(adapted.cells.length, models[0].cells.length);
  const converted = R.transcribe(events, { tempos: R.parseTempos('0,120'), firstAudio: 0.5, fps: 60 });
  assert.equal(converted.notes.filter((n) => n.end !== null).length, 1);
  console.log(
    'PASS actual-skin pixel matching, six-side hex fit, 5 heads / 1 tail, chord lanes, sub-frame arrival tolerance, learned template mask and long-note transcription. Synthetic fixed-camera frames only.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
