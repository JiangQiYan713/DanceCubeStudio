'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  ctx = { console, TextEncoder, TextDecoder };
ctx.window = ctx;
vm.createContext(ctx);
for (const file of [
  'core',
  'units',
  'settings-core',
  'project',
  'rhythm',
  'account-core',
  'show',
  'show-editor',
  'preview-shared',
  'show-preview',
])
  vm.runInContext(fs.readFileSync(distFile(file), 'utf8'), ctx);
const C = ctx.DCCore,
  U = ctx.DCUnits,
  S = ctx.DCShow,
  E = ctx.DCShowEdit,
  V = ctx.DCShowPreview,
  plain = (v) => JSON.parse(JSON.stringify(v)),
  near = (a, b) => assert(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
function brute(chart, time, p = {}) {
  const policy = U.options(p),
    shift = C.beatToTime(chart, 0),
    step = (policy.model === 'grid' ? policy.gridFrames : policy.holdFrames) / 60,
    phase = shift + policy.phaseFrames / 60;
  let out = 0n;
  for (const n of U.records(chart)) {
    const start = C.beatToTime(chart, n.beat),
      end = n.end === null ? null : C.beatToTime(chart, n.end);
    if (time < start - 1e-9) continue;
    out += n.weight;
    if (end === null) continue;
    const until = Math.min(time, end);
    if (policy.model === 'duration') {
      for (let i = 1; start + i * step <= until + 1e-9; i++) out += n.weight;
    } else {
      const first = Math.floor((start - phase) / step + 1e-9) + 1;
      for (let i = first; phase + i * step <= until + 1e-9; i++) out += n.weight;
    }
  }
  return out <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(out) : out.toString();
}
const song = JSON.parse(fs.readFileSync(path.join(__dirname, '../dist/assets/default-charts.json'))),
  reference = C.fromMC(song.find((x) => x.mc.meta.version.includes('17')).mc, 'reference.mc'),
  before = JSON.stringify(reference);
assert.equal(U.records(reference).length, 1606);
assert.equal(U.total(reference, { holdTickFrames: 12 }), 1900);
assert.equal(U.total(reference), 1900);
assert.equal(U.total(reference, { unitModel: 'grid' }), 1900);
assert.equal(JSON.stringify(reference), before, 'calibration never changes short notes or chart data');
const index = U.index(reference, { unitModel: 'grid' });
assert.equal(index.at(Infinity), 1900);
assert.equal(index.at(-Infinity), 0);
for (const time of [-1, 0, 1, 20, 55, 90, 120, 200])
  assert.equal(index.at(time), brute(reference, time, { unitModel: 'grid' }));
index.at(1);
index.at(200);
assert.equal(index.at(100), brute(reference, 100, { unitModel: 'grid' }));
const variable = C.validateChart({
  bpm: 60,
  timings: [{ beat: 4, bpm: 120 }],
  offset: 201,
  audioBeat: 2,
  notes: [
    { lane: 0, beat: 0, end: null },
    { lane: 1, beat: 1, end: 1 },
    { lane: 2, beat: 2, end: 6 },
    { lane: 3, beat: 4, end: 8 },
  ],
});
for (const prefs of [{}, { unitModel: 'grid' }, { holdTickFrames: 12 }]) {
  const i = U.index(variable, prefs);
  for (let time = -2.5; time < 4.1; time += 0.017) assert.equal(i.at(time), brute(variable, time, prefs));
  const shifted = { ...variable, offset: -633, audioBeat: 1 },
    j = U.index(shifted, prefs),
    delta = U.clock(shifted).shift - U.clock(variable).shift;
  assert.equal(j.total, i.total);
  for (const time of [0, 0.3, 1.1, 2.5, 4]) assert.equal(j.at(time - delta), i.at(time));
  assert.equal(U.total({ ...variable, effects: [{ beat: [0, 0, 4], scroll: -2 }] }, prefs), i.total);
  assert.equal(U.total(variable, { ...prefs, rate: 2, noteSpeed: 12, targetFps: 144 }), i.total);
}
let show = S.rawChart(S.parseTXT('1-0\nA-0\nB-1-2\n4L120-0-1\n0R60-2\n5-1-1\n', { bpm: 60, slot: 105 }));
show.shownotes.find((n) => n.kind === 'slide').stack = 3;
for (const prefs of [{}, { unitModel: 'grid' }]) {
  const i = U.index(show, prefs),
    source = S.previewSource(show),
    engine = V.create(source, 8, prefs);
  assert.equal(U.total(source, prefs), i.total, 'complete slide chains count once and retain stacks');
  for (const time of [-1, 0, 0.1, 0.5, 1, 1.3, 2, 3]) {
    assert.equal(i.at(time), brute(show, time, prefs));
    assert.equal(engine.hitCount(time), i.at(time));
  }
}
const large = plain(show);
large.shownotes.find((n) => n.kind === 'slide').stack = '1000000000000000000000000';
assert.equal(typeof U.total(large), 'string');
assert.equal(U.index(large).at(Infinity), U.total(large));
assert.equal(U.total(C.validateChart({ bpm: 60, notes: [{ lane: 0, beat: 0, end: 0.01 }] })), 1);
const slide = { position: '4', beat: [0, 0, 4], segments: [{ direction: 'L', angle: 180, end: [3, 0, 4] }] },
  snapshot = JSON.stringify(slide),
  segments = E.slideSegments(slide),
  bridge = segments.find((s) => s.bridge);
assert.equal(JSON.stringify(slide), snapshot);
assert.deepEqual(plain(bridge), { from: { x: 6, beat: 0.5 }, to: { x: 0, beat: 0.5 }, bridge: true });
for (const s of segments.filter((s) => !s.bridge)) near((s.to.x - s.from.x) / (s.to.beat - s.from.beat), 1);
for (const s of E.slideSegments({
  ...slide,
  position: '1',
  segments: [{ direction: 'R', angle: 180, end: [3, 0, 4] }],
}).filter((s) => !s.bridge))
  near((s.to.x - s.from.x) / (s.to.beat - s.from.beat), -1);
const turns = E.slideSegments({ ...slide, segments: [{ direction: 'L', angle: 720, end: [12, 0, 4] }] });
assert.equal(turns.filter((s) => s.bridge).length, 2);
assert(
  turns.every((s) => s.from.x >= -1e-8 && s.to.x <= 6 + 1e-8 && s.to.x >= -1e-8 && s.from.x <= 6 + 1e-8),
);
const ch = C.validateChart(S.upgrade(C.validateChart({ bpm: 60, notes: [] }))),
  added = E.add(ch, 'slide', '4', 0, 3, { direction: 'L', angle: 180 }).chart,
  g = E.geometry({ w: 600, h: 400, left: 60, right: 12, px: 100 }, false),
  hooks = { chart: () => added, separate: () => false, bottom: () => 0 };
assert.equal(E.hit({ x: g.left + 5.75 * g.lw, y: 375, g }, hooks).type, 'slide');
assert.equal(E.hit({ x: g.left + 0.25 * g.lw, y: 325, g }, hooks).type, 'slide');
assert.equal(E.hit({ x: g.left + 3 * g.lw, y: 350, g }, hooks), null);
assert(
  !segments.some(
    (s) =>
      !s.bridge &&
      E.touchesBox(
        g.left + s.from.x * g.lw,
        400 - s.from.beat * 100,
        g.left + s.to.x * g.lw,
        400 - s.to.beat * 100,
        g.left + 3 * g.lw - 2,
        348,
        g.left + 3 * g.lw + 2,
        352,
      ),
  ),
);
console.log(
  'PASS v3.8.2 unit timeline: fixed reference1900, short holds, variable BPM and offset/SV/rate invariance, seek-safe holds, slide-chain stacks and BigInt; mirrored slopes, horizontal seam and matching hit geometry.',
);
