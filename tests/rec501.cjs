'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { console, URL, Blob, DOMException, TextEncoder, TextDecoder };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'rec-core', 'rec-robust', 'rec-video-meta'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
const R = x.DCRecCore,
  M = x.DCRecVideoMeta;
const box = (name, bytes) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + bytes.length);
    head.write(name, 4);
    return Buffer.concat([head, bytes]);
  },
  full = (name, payload) => box(name, Buffer.concat([Buffer.alloc(4), payload]));
(async () => {
  const md = Buffer.alloc(20);
  md.writeUInt32BE(90000, 8);
  md.writeUInt32BE(9000000, 12);
  const handler = Buffer.alloc(12);
  handler.write('vide', 4);
  const stts = Buffer.alloc(12);
  stts.writeUInt32BE(1);
  stts.writeUInt32BE(3000, 4);
  stts.writeUInt32BE(3000, 8);
  const moov = box(
    'moov',
    box(
      'trak',
      box(
        'mdia',
        Buffer.concat([
          full('mdhd', md),
          full('hdlr', handler),
          box('minf', box('stbl', full('stts', stts))),
        ]),
      ),
    ),
  );
  const metadata = await M.read(
    new Blob([box('ftyp', Buffer.from('isom0000')), box('mdat', Buffer.alloc(32)), moov]),
  );
  assert.equal(metadata.fps, 30);
  assert.equal(metadata.frames, 3000);
  assert.equal(metadata.variable, false);
  assert.equal(M.parseMoov(new Uint8Array([0, 1, 2])), null);
  assert(
    Math.abs(
      M.fromPresentation(Array.from({ length: 20 }, (_, i) => ({ time: i / 30, frames: i }))).fps - 30,
    ) < 1e-6,
  );
  const sample = Array.from({ length: 14 }, (_, i) => ({
    type: 'head',
    time: i * 0.2,
    lane: i % 6,
    samples: 3,
    speed: i === 2 ? 10 : 2 + (i % 2) * 0.02,
    residual: 0.01,
    confidence: 85,
  }));
  const speed = R.speedEstimate(sample);
  assert.equal(speed.count, 10);
  assert(speed.reliable);
  assert(Math.abs(speed.flight - 0.4975) < 0.01);
  assert(speed.notes.every((n) => n.rate < 3));
  assert.equal(R.speedEstimate(sample.slice(0, 3)).reliable, false);
  assert.equal(R.snapBeat(0.486, { bpm: 197, fps: 30, confidence: 70 }).beat, 0.5);
  assert.equal(R.snapBeat(0.249, { bpm: 197, fps: 30, confidence: 70 }).beat, 0.25);
  assert.equal(R.snapBeat(1 / 3, { bpm: 197, fps: 30, confidence: 98 }).div, 3);
  const chart = x.DCCore.validateChart({
      bpm: 197,
      notes: [
        { lane: 0, beat: 0, end: null, rec: { confidence: 90, reasons: [], videoTime: 1 } },
        { lane: 1, beat: 0.486, end: null, rec: { confidence: 70, reasons: [], videoTime: 1.15 } },
        { lane: 1, beat: 0.49, end: null, rec: { confidence: 60, reasons: [], videoTime: 1.16 } },
      ],
      rec: { fps: 30, status: 'pending' },
    }),
    aligned = R.applyRhythm(chart);
  assert.equal(aligned.notes.length, 2);
  assert.equal(aligned.rec.mergedGhosts, 1);
  assert.equal(aligned.notes[1].rec.rawBeat, 0.486);
  assert.equal(aligned.notes[1].beat, 0.5);
  assert.equal(chart.notes.length, 3);
  const holds = R.resolveHolds([
    { type: 'head', lane: 0, time: 1, hold: true, reasons: [], confidence: 80 },
    { type: 'head', lane: 0, time: 2, hold: false, reasons: [], confidence: 82 },
    { type: 'head', lane: 0, time: 3, hold: false, reasons: [], confidence: 85 },
  ]);
  assert.equal(holds.inferred, 1);
  assert.equal(holds.events[1].type, 'tail');
  assert.equal(holds.events[2].type, 'head');
  assert(holds.events[0].confidence < 60);
  const tracker = new R.Tracker({ fps: 30, flight: 0.5, sparse: true, adaptive: true });
  tracker.push(0, [{ lane: 0, q: 0.81, type: 1, score: 0.9, body: 0 }]);
  tracker.push(1 / 30, [{ lane: 0, q: 0.9, type: 1, score: 0.9, body: 0 }]);
  for (let i = 2; i < 15; i++) tracker.push(i / 30, []);
  const events = tracker.done();
  assert.equal(events.length, 1);
  assert(events[0].multi);
  const W = 220,
    H = 220,
    frame = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) },
    background = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) },
    g = {
      center: [110, 110],
      points: [
        [65, 32],
        [20, 110],
        [65, 188],
        [155, 32],
        [200, 110],
        [155, 188],
      ],
      size: 18,
    };
  function diamond(image, cx, cy, size, color) {
    for (let yy = 0; yy < image.height; yy++)
      for (let xx = 0; xx < image.width; xx++)
        if (Math.abs(xx - cx) + Math.abs(yy - cy) < size / 2)
          image.data.set([...color, 255], (yy * image.width + xx) * 4);
  }
  const models = [];
  for (let type = 0; type < 3; type++) {
    const image = { width: 48, height: 48, data: new Uint8ClampedArray(48 * 48 * 4) };
    diamond(image, 24, 24, 46, type === 0 ? [20, 210, 255] : type === 1 ? [255, 180, 30] : [180, 180, 180]);
    models.push(R.template(image, type));
  }
  for (const [lane, type] of [
    [1, 0],
    [4, 1],
  ]) {
    const dx = g.points[lane][0] - 110,
      dy = g.points[lane][1] - 110,
      color = type ? [255, 180, 30] : [20, 210, 255];
    diamond(frame, 110 + dx * 0.62, 110 + dy * 0.62, 18, color);
    diamond(
      frame,
      110 + dx * 0.58,
      110 + dy * 0.58,
      18,
      color.map((v) => Math.round(v * 0.65)),
    );
  }
  const detections = R.scanGhost(frame, g, models, { threshold: 0.58, background });
  assert(detections.some((d) => d.lane === 1 && d.type === 0));
  assert(detections.some((d) => d.lane === 4 && d.type === 1));
  assert.equal(R.scanGhost(frame, g, models, { threshold: 0.58, background: frame }).length, 0);
  const patch = R.snapshot(
      frame,
      detections.find((d) => d.type === 1),
    ),
    before = Buffer.from(patch.data);
  frame.data.fill(0);
  assert.deepEqual(Buffer.from(patch.data), before);
  console.log(
    'PASS MP4 FPS, ten-note mean, grid priors, raw-time preservation, ghost merge, sparse tracking, blue/warm afterimages, static rejection and recognition-frame snapshot.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
