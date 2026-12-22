'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { console };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'rec-core', 'rec-robust', 'rec-continuity'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
const R = x.DCRecCore;
const e = (time, id, extra = {}) => ({
  time,
  trackId: id,
  lane: 0,
  type: 'head',
  hold: true,
  confidence: 90,
  reasons: [],
  samples: 10,
  speed: 2,
  ...extra,
});
const timeline = Array.from({ length: 100 }, (_, i) => [i / 30, i / 30 >= 1 && i / 30 < 1.97 ? 1 : 0]);
const long = R.resolveHolds([e(1, 1), e(1.4, 2), e(2, 3)], { bodyTimeline: timeline, fps: 30 });
assert.equal(long.events[1].type, 'body');
assert.equal(long.events[2].type, 'tail');
assert.equal(long.events[0].holdValidated, true);
const chart = R.transcribe(long.events, { tempos: [{ time: 0, bpm: 120 }], strictHolds: true });
assert.equal(chart.notes.length, 1);
assert(chart.notes[0].end > 0);
assert(chart.notes[0].rec.confidence < 60);
const missingTail = R.resolveHolds([e(1, 10), e(2.5, 11)], { bodyTimeline: timeline, fps: 30 });
assert(missingTail.events.some((e) => e.endpointEstimated));
const draft = R.transcribe(missingTail.events, { tempos: [{ time: 0, bpm: 120 }], strictHolds: true });
assert(draft.notes[0].end !== null);
assert(draft.notes[0].rec.tailEstimated);
assert(draft.notes[0].rec.confidence <= 35);
assert(
  draft.notes.some((n) => n.rec.trackId === 11),
  'next jack is not swallowed after actual body end',
);
const jacks = R.resolveHolds([e(1, 1), e(1.3, 2), e(1.6, 3)], {
  bodyTimeline: timeline.map(([t]) => [t, Math.floor(t * 30) % 6 === 0 ? 1 : 0]),
  fps: 30,
});
assert(jacks.events.every((n) => n.type === 'head'));
assert(jacks.events.every((n) => !n.holdValidated));
assert.equal(
  R.resolveHolds([e(1, 1), e(2, 2)]).inferred,
  0,
  'no next-head swallowing without real connector timeline',
);
const isolated = R.transcribe([e(1, 1, { hold: false }), e(2, 2, { type: 'tail' })], {
  tempos: [{ time: 0, bpm: 120 }],
  strictHolds: true,
});
assert.equal(isolated.notes[0].end, null);
const t = new R.Tracker({ fps: 30, flight: 0.5, sparse: true }),
  obs = (q) => ({ lane: 0, q, type: 0, score: 0.95, body: 0, size: 12, x: 100 + 90 * q, y: 100 });
let id;
for (let i = 0; i < 3; i++) {
  const a = obs(0.4 + i / 15);
  t.push(i / 30, [a]);
  id = a.trackId;
}
t.push(0.2, []);
const count = t.tracks[0].samples.length,
  g = { center: [100, 100], points: [[190, 100]], size: 12 },
  pred = R.predictedDetections(t, 0.2, g);
assert.equal(pred.length, 1);
assert.equal(pred[0].trackId, id);
assert(pred[0].synthetic);
assert.equal(t.tracks[0].samples.length, count, 'prediction cannot add evidence');
const seen = obs(0.4 + 0.2666666667 * 2);
t.push(0.2666666667, [seen]);
assert.equal(seen.trackId, id, 'recover after >150ms near-line loss');
const frame = () => ({ width: 220, height: 200, data: new Uint8ClampedArray(220 * 200 * 4) }),
  rail = frame(),
  jack = frame(),
  pixel = (f, x, y) => f.data.set([20, 190, 255, 255], (y * 220 + x) * 4);
for (let xx = 130; xx < 190; xx++) {
  pixel(rail, xx, 96);
  pixel(rail, xx, 104);
}
for (let xx = 120; xx < 195; xx++)
  for (let yy = 90; yy < 110; yy++)
    if ([151, 176].some((cx) => Math.abs(Math.hypot(xx - cx, yy - 100) - 6) < 1)) pixel(jack, xx, yy);
assert(R.holdRails(rail, g, 0, 0.98) > 0.8);
assert(R.holdRails(jack, g, 0, 0.98) < 0.8);
console.log(
  'PASS connector-vs-jacks pixels, continuous hold endpoint and fragment pairing, no unsupported hold invention, near-line recovery and non-evidential predicted frames.',
);
