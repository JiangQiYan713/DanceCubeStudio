'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  v = { console, TextEncoder, TextDecoder, Blob };
vm.createContext(v);
for (const f of ['core', 'units', 'play-core', 'play-results', 'preview-shared'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), v);
const C = v.DCCore,
  P = v.DCPlayCore,
  R = v.DCPlayResults,
  near = (a, b) => assert(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function engine(end = 2, extra = []) {
  return new P.Engine(
    P.prepare(
      C.validateChart({ bpm: 60, offset: 0, notes: [{ id: 'h', lane: 0, beat: 1, end }, ...extra] }),
      { duration: Math.max(20, end + 1) },
    ),
  );
}
for (const t of [0.9, 1, 1.099, 1.15, 1.249]) {
  const e = engine(1.15);
  e.setHeld(0, true, t);
  e.setHeld(0, false, t);
  assert.equal(e.rows[0].grade, 'perfect');
  near(e.rows[0].bonus, 0.2);
  near(e.rows[0].held, 0);
  near(e.rows[0].ratio, 0.2 / 0.15);
  e.finish();
  assert.equal(e.rows.length, 1);
}
let e = engine();
e.setHeld(0, true, 0.899);
e.advance(2.09);
e.setHeld(0, false, 2.09);
assert.equal(e.finish().rows[0].ratio, 0, 'invalid prehold has no bonus');
e = engine();
e.setHeld(0, true, 2.05);
e.setHeld(0, false, 2.05);
assert.equal(e.rows.length, 0);
near(e.finish().rows[0].ratio, 0.2, 'late-window activation receives exactly one bonus');
e = engine();
e.setHeld(0, true, 2.101);
assert.equal(e.finish().rows[0].bonus, 0, 'after deadline cannot activate');
e = engine();
for (const [a, b] of [
  [1, 1.1],
  [1.2, 1.3],
  [1.4, 1.5],
]) {
  e.setHeld(0, true, a);
  e.setHeld(0, false, b);
}
let r = e.finish().rows[0];
near(r.held, 0.3);
near(r.bonus, 0.2);
near(r.effectiveHeld, 0.5);
near(r.ratio, 0.5);
assert.equal(r.grade, 'good');
e = engine();
e.setHeld(0, true, 0.9);
e.advance(2.05);
assert(!e.rows.length, 'hold remains eligible beyond original tail');
e.advance(2.1);
r = e.rows[0];
near(r.held, 1.2);
near(r.ratio, 1.4);
assert.equal(e.activeHolds.size, 0);
e = engine(101);
e.setHeld(0, true, 1);
e.setHeld(0, false, 81);
r = e.finish().rows[0];
near(r.ratio, 0.802, '200ms barely affects a 100s hold');
assert.equal(r.grade, 'perfect');
e = engine(2, [{ id: 'h2', lane: 0, beat: 2.15, end: 3 }]);
e.setHeld(0, true, 1);
e.advance(3.2);
r = e.finish();
assert.equal(r.rows[1].ratio, 0, 'expanded window still cannot auto-activate next long');
const settings = (size = 2, distance = 0.9) => Array.from({ length: 6 }, () => ({ size, distance }));
assert.equal(P.overlappingPads(settings()).length, 0);
assert(P.overlappingPads(settings(3, 0.9)).length);
assert.equal(P.overlappingPads(settings(3, 2.3)).length, 0);
assert.equal(P.overlappingPads(settings(0.01, 0.01)).length, 0);
assert(P.overlappingPads(settings(10, 0.01)).length);
for (const p of P.pads(700, 400, settings(100, 100))) {
  assert(Number.isFinite(p.x) && Number.isFinite(p.r));
  assert(p.x - p.r >= 0 && p.x + p.r <= 700);
}
{
  // Overlapping tap zones: the nearest centre wins, whatever the sizes are.
  const list = settings(4);
  list[0].size = 6;
  const pads = P.pads(1000, 1000, list, 1);
  assert(P.overlappingPads(list).length);
  let shared = 0;
  for (let x = 0; x < 1000; x += 13)
    for (let y = 0; y < 1000; y += 13) {
      const inside = pads.filter((p) => P.hitPad(x, y, [p]) !== null),
        far = (p) => Math.hypot(p.x - x, p.y - y);
      if (inside.length > 1) shared++;
      const hit = P.hitPad(x, y, pads);
      if (!inside.length) assert.equal(hit, null);
      else near(far(pads[hit]), Math.min(...inside.map(far)));
    }
  assert(shared > 50);
  // Slide zones reach towards the centre without ever touching each other.
  for (const stretch of [0, 0.05, 0.5, 1]) {
    const slide = settings(1.6).map((p) => ({ ...p, stretch }));
    assert.equal(P.overlappingPads(slide).length, 0, 'stretch ' + stretch);
    for (const p of P.pads(1000, 1000, slide, 1)) {
      const at = (k) => P.hitPad(500 + (p.x - 500) * k, 500 + (p.y - 500) * k, [p]);
      assert.equal(at(1), p.lane);
      assert.equal(at(0.3), stretch >= 0.8 ? p.lane : null);
      assert.equal(at(0.5), stretch >= 0.5 ? p.lane : null);
      const corners = P.outline(p);
      if (!stretch) assert.equal(corners.length, 6);
      else assert(corners.includes(p.tip) && corners.length >= 5 && corners.length <= 7);
    }
  }
  assert(P.overlappingPads(settings(3).map((p) => ({ ...p, stretch: 1 }))).length);
  // At the largest offered stretch, a finger crossing the centre touches no other lane.
  const tap = P.pads(1000, 1000, settings(2), 1),
    long = P.pads(
      1000,
      1000,
      settings(1.6).map((p) => ({ ...p, stretch: 0.8 })),
      1,
    );
  for (const [from, to] of [
    [1, 4],
    [0, 5],
    [3, 2],
  ])
    for (const off of [-20, 0, 20]) {
      const [a, b] = [tap[from], tap[to]],
        path = P.traceInput(a.x + off, a.y + off, b.x + off, b.y + off, from, tap, long);
      assert.equal(path.map((s) => s.lane).join(), [null, to].join(), `${from} to ${to}, ${off}`);
    }
}
const result = (score, stats) => ({
  score,
  maxScore: 100000,
  stats: Object.fromEntries(['perfect', 'great', 'good', 'miss'].map((g) => [g, { notes: stats?.[g] || 0 }])),
});
for (const [score, rank] of [
  [0, 'D'],
  [59999, 'D'],
  [60000, 'C'],
  [69999, 'C'],
  [70000, 'B'],
  [79999, 'B'],
  [80000, 'A'],
  [89999, 'A'],
  [90000, 'S'],
  [94999, 'S'],
  [95000, 'SS'],
  [97999, 'SS'],
  [98000, 'SSS'],
  [100000, 'SSS'],
])
  assert.equal(R.assessment(result(score)).rank, rank);
assert.equal(R.assessment(result(0)).clear, null, 'no empty AP/FC');
assert.equal(R.assessment(result(1, { perfect: 1 })).clear, 'AP');
assert.equal(R.assessment(result(1, { great: 1 })).clear, 'FC');
assert.equal(R.assessment(result(1, { perfect: 1, miss: 1 })).clear, null);
assert(R.assessment(result(95000)).glow);
const bars = R.bars([
  { lane: 0, time: 1, end: null, grade: 'great', deltaMs: -70, points: 86, units: 1 },
  { lane: 1, time: 1, end: null, grade: 'good', deltaMs: 90, points: 50, units: 1 },
  { lane: 2, time: 2, end: null, grade: 'miss', deltaMs: 60, points: 0, units: 1 },
  { lane: 3, time: 3, end: 4, grade: 'great', points: 516, units: 6 },
]);
near(bars[0].value, 70);
assert.equal(bars[0].color, R.COLORS.early);
assert.equal(bars[1].color, R.COLORS.late);
assert.equal(bars[2].value, 100);
assert(R.describe(bars[2]).includes('100ms+'));
near(bars[3].value, 14);
assert.equal(bars[3].color, R.COLORS.hold);
assert.equal(R.viewport(3000, 0, 90).count, 3000);
const vp = R.viewport(3000, 100, 2999);
assert.equal(vp.count, 1);
assert.equal(vp.start, 2999);
const skin = { config: () => ({}), position: (n, f) => f, draw: () => true, drawHold() {} },
  layout = v.DCPreview.layout(600, 600, skin),
  item = { n: { lane: 0, beat: 1, end: 2 }, time: 1, end: 2, scroll: 1, endScroll: 2 },
  ctx = { globalAlpha: 1, save() {}, restore() {} };
assert(
  v.DCPreview.drawClassicNote(ctx, skin, layout, item, { time: 2.05, scrollNow: 2.05, speed: 5, late: true })
    .head.visible,
  'hold remains visible through late-tail grace',
);
assert(
  !v.DCPreview.drawClassicNote(ctx, skin, layout, item, { time: 2.05, scrollNow: 2.05, speed: 5 }).head
    .visible,
  'ordinary preview is unchanged',
);
console.log(
  'PASS ±100ms long window, activation-only one-time 200ms bonus, short/long holds, no carry-over, hex overlap/fit, rank boundaries, nonempty AP/FC, dual-axis colors/values and full-range zoom/pan.',
);
