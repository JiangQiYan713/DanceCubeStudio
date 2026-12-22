'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const context = { console, TextEncoder, TextDecoder, Blob, crypto: require('node:crypto').webcrypto };
vm.createContext(context);
for (const f of ['core', 'units', 'play-core'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), context);
const C = context.DCCore,
  P = context.DCPlayCore,
  chart = (notes) => C.validateChart({ bpm: 120, timings: [], effects: [], offset: 0, audioBeat: 0, notes }),
  tap = (lane, beat) => ({ id: `${lane}:${beat}`, lane, beat, end: null }),
  hold = (lane, beat, end) => ({ id: `${lane}:${beat}-${end}`, lane, beat, end });
const normal = P.windows(),
  pro = P.windows('professional');
for (const sign of [-1, 1])
  for (const [ms, grade, tier] of [
    [0, 'perfect', 1],
    [39.999, 'perfect', 1],
    [40, 'perfect', 2],
    [59.999, 'perfect', 2],
    [60, 'great', null],
    [79.999, 'great', null],
    [80, 'good', null],
    [99.999, 'good', null],
    [100, 'miss', null],
  ]) {
    const r = P.tapGrade((ms * sign) / 1000, normal);
    assert.equal(r.grade, grade, `${sign * ms} ms`);
    assert.equal(r.tier, tier);
  }
for (const [ms, grade] of [
  [19.999, 'perfect'],
  [20, 'great'],
  [39.999, 'great'],
  [40, 'good'],
  [59.999, 'good'],
  [60, 'miss'],
])
  assert.equal(P.tapGrade(ms / 1000, pro).grade, grade);
assert.throws(() => P.windows('custom', [40, 40, 80, 99]), /递增/);
assert.throws(() => P.windows('custom', [0, 40, 80, 99]));
assert.throws(() => P.windows('custom', [1, 2, 3, 100]));
assert.equal(P.tapGrade(0.003, P.windows('custom', [1, 2, 3, 4])).grade, 'good');
const m = P.prepare(chart([tap(0, 2), hold(1, 2, 6), { ...tap(2, 4), end: 4 }]), { duration: 5 });
assert.equal(m.total, 12);
assert.equal(m.total, Number(context.DCUnits.total(m.chart)));
assert.equal(m.maxScore, 1200);
let e = new P.Engine(m);
assert.equal(e.hit(0, 0.899), null, 'earlier than 100ms leaves note');
assert.equal(e.hit(0, 0.9).grade, 'miss', 'exact -100ms consumes as Miss');
assert.equal(e.hit(0, 1), null, 'no double scoring');
e.finish();
assert.equal(e.score, 0);
assert.equal(e.rows.length, 2, 'fake has no result');
e = new P.Engine(P.prepare(chart([tap(0, 2)]), { duration: 2 }), { mode: 'professional' });
assert.equal(e.hit(0, 0.94).grade, 'miss', 'pro 60ms misses before fixed visual expiry');
for (const [ratio, grade] of [
  [0.04999, 'miss'],
  [0.05, 'good'],
  [0.59999, 'good'],
  [0.6, 'great'],
  [0.8, 'great'],
  [0.80001, 'perfect'],
  [1.1, 'perfect'],
])
  assert.equal(P.holdGrade(ratio), grade);
const hm = P.prepare(chart([hold(0, 2, 4)]), { duration: 3 });
e = new P.Engine(hm);
let now = 0.9;
const input = new P.Inputs(e, () => now);
input.move('finger1', 0);
now = 1.1;
input.move('finger2', 0);
now = 1.5;
input.move('finger1', null);
assert(e.pressed[0], 'other finger still holds');
now = 2;
input.move('finger2', null);
let result = e.finish();
assert(Math.abs(result.rows[0].ratio - 1.3) < 1e-8, 'early window and overlapping owners are a union');
assert.equal(result.score, 600);
assert.equal(result.completion, 1);
e = new P.Engine(hm);
now = 1;
const split = new P.Inputs(e, () => now);
split.move('key', 0);
now = 1.4;
split.move('key', null);
now = 1.8;
split.move('key', 0);
now = 2;
split.move('key', null);
result = e.finish();
assert.equal(result.rows[0].grade, 'great');
assert(Math.abs(result.rows[0].held - 0.6) < 1e-8);
assert.equal(result.score, 516);
assert.equal(result.maxCombo, 6);
const bpmChart = chart([hold(0, 0, 4)]);
bpmChart.timings = [{ beat: 2, bpm: 60 }];
assert.equal(P.prepare(bpmChart).total, 16, 'BPM-integrated seconds determine hold units');
const before = JSON.stringify(bpmChart);
const clip = P.prepare(bpmChart, { duration: 6, start: 1, end: 2 });
assert.equal(clip.total, 6);
assert.equal(clip.items[0].time, 1);
assert.equal(clip.items[0].end, 2);
assert.equal(clip.items[0].window, 1);
assert(clip.items[0].clipped);
assert.equal(JSON.stringify(bpmChart), before, 'preparation is read-only');
assert.throws(() => P.prepare({ ...bpmChart, mode: 'show' }), /秀谱|模块|经典/);
assert.throws(() => P.prepare(chart([tap(0, 2)]), { duration: 4, start: 2, end: 3 }), /没有/);
assert.throws(() => P.prepare(chart([tap(0, 2)]), { start: 2, end: 1 }));
const prefs = Array.from({ length: 6 }, (_, i) => ({ distance: 1.15, size: 1, key: 'Digit' + (i + 1) })),
  pads = P.pads(1000, 800, prefs);
for (const pad of pads) assert.equal(P.hitPad(pad.x, pad.y, pads), pad.lane);
assert.equal(P.hitPad(500, 400, pads), null);
const pad = pads[1],
  trace = P.tracePads(pad.x - pad.r * 2, pad.y, pad.x + pad.r * 2, pad.y, pads);
assert(
  trace.some((p) => p.lane === 1),
  'fast swipe crosses and enters a pad',
);
assert.equal(trace.at(-1).lane, null);
prefs[0].distance = 1.8;
prefs[0].size = 2;
for (const p of P.pads(400, 800, prefs)) {
  assert(p.x - p.r > -1 && p.x + p.r < 401, 'fitted pads stay on screen');
}
/* Every result consumes exactly its weighted units, and multiple frames do not rescore. */
e = new P.Engine(m);
e.setHeld(1, true, 0.9);
e.hit(0, 1);
e.advance(3);
e.advance(3);
result = e.finish();
assert.equal(result.score, result.maxScore);
assert.equal(
  Object.values(result.stats).reduce((n, s) => n + s.units, 0),
  m.total,
);
assert.equal(new Set(result.rows.map((r) => r.id)).size, result.rows.length);
console.log(
  'PASS playtest timing boundaries, standard/pro/custom, fixed expiry, fake exclusion, BPM/clip units, hold coverage/retakes, multi-owner union, fast swipe geometry and score conservation.',
);
