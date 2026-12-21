const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const sandbox = {
  console,
  crypto: require('node:crypto').webcrypto,
  Blob,
  Response,
  DecompressionStream,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  DataView,
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/core.js'), 'utf8'), sandbox);
for (const name of ['rhythm', 'charting'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/' + name + '.js'), 'utf8'), sandbox);
const C = sandbox.DCCore;
const sources = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../dist/assets/default-charts.json'), 'utf8'),
  ),
  charts = sources.map((f) => C.fromMC(f.mc, f.filename));
function plain(v) {
  return JSON.parse(JSON.stringify(v));
}
for (let i = 0; i < charts.length; i++) {
  const ch = charts[i],
    mc = sources[i].mc,
    out = C.toMC(ch, mc.meta.song),
    back = C.fromMC(out);
  assert.equal(ch.notes.length, mc.note.filter((n) => n.column !== undefined).length);
  assert.equal(ch.offset, mc.note.find((n) => n.sound).offset);
  assert.equal(ch.offset, back.offset);
  assert.deepEqual(plain(out.effect), mc.effect, 'effects preserved');
  assert.deepEqual(
    plain(back.notes.map((n) => [n.beat, n.lane, n.end])),
    plain(ch.notes.map((n) => [n.beat, n.lane, n.end])),
    'all note columns, fractions and holds roundtrip',
  );
  assert.equal(out.meta.background, mc.meta.background);
  for (let b = 0; b < 880; b += 0.125) assert(Math.abs(C.timeToBeat(ch, C.beatToTime(ch, b)) - b) < 1e-8);
  assert.equal(out.note.at(-1).offset, ch.offset);
  assert.equal(C.beatToTime(ch, 0), -ch.offset / 1000);
}
const ch = C.validateChart({
  ...charts[0],
  bpm: 120,
  timings: [
    { beat: 4, bpm: 180 },
    { beat: 17, bpm: 90 },
  ],
  audioBeat: 2,
  offset: 250,
});
for (let b = -1; b < 60; b += 0.0625)
  assert(Math.abs(C.timeToBeat(ch, C.beatToTime(ch, b)) - b) < 1e-8, 'BPM and nonzero sound beat inverse');
assert.deepEqual(plain(C.LAYOUTS.dancecube), [0, 1, 2, 5, 4, 3]);
assert.deepEqual(plain(C.MIRRORS.horizontal), [3, 4, 5, 0, 1, 2]);
assert.deepEqual(plain(C.MIRRORS.vertical), [2, 1, 0, 5, 4, 3]);
assert.deepEqual(
  [3, 4, 5, 2, 1, 0].map((i) => C.ANGLES[i]),
  [-60, 0, 60, 120, 180, -120],
);
const ns = [
    { id: 'a', lane: 0, beat: 1, end: null },
    { id: 'b', lane: 5, beat: 2, end: 3 },
  ],
  ids = new Set(['a', 'b']);
assert.equal(C.transformNotes(ns, ids, { deltaColumn: 3 }).ok, false, 'out of bounds move is atomic');
assert.equal(C.transformNotes(ns, ids, { deltaBeat: -2 }).ok, false);
const mirrored = C.transformNotes(ns, ids, { mirror: 'horizontal' });
assert(mirrored.ok);
assert.deepEqual(plain(mirrored.notes.map((n) => n.lane)), [3, 2]);
const overlap = C.transformNotes([...ns, { id: 'c', lane: 0, beat: 5, end: null }], new Set(['a']), {
  deltaBeat: 4,
});
assert.equal(overlap.ok, false, 'collisions rejected');
const nodes = [
  { time: -1e9, scroll: 1 },
  { time: 2, scroll: 0.5 },
  { time: 4, scroll: 0 },
  { time: 5, scroll: -0.3 },
  { time: 7, scroll: 5 },
];
assert.equal(C.scrollIntegral(nodes, 0, 4), 3);
assert(Math.abs(C.scrollIntegral(nodes, 4, 7) + 0.6) < 1e-10);
assert.equal(C.scrollIntegral(nodes, 4, 5), 0);
assert.equal(C.scrollIntegral(nodes, 8, 7), -5);
for (let speed = 1; speed <= 20; speed += 0.5)
  assert(
    Math.abs(speed * C.scrollIntegral([{ time: -1e9, scroll: 1 }], 0, 1 / speed) - 1) < 1e-9,
    'preview duration 1/base',
  );
assert.throws(() => C.fromMC({ ...sources[0].mc, meta: { ...sources[0].mc.meta, mode_ext: { column: 4 } } }));
assert.throws(() => C.validateChart({ ...ch, notes: [{ beat: 0, lane: 6 }] }));
const profiles = C.learn(charts);
assert.equal(profiles.length, 2);
assert(profiles.every((p) => p.blocks.length > 40));
const frames = Array.from({ length: 12000 }, (_, i) => ({
    rms: 0.15,
    db: -16,
    onset: i % 6 === 0 ? 0.9 : 0.3,
    bands: Array(24).fill(0.1),
  })),
  analysis = {
    duration: 120,
    hop: 0.01,
    rmsMean: 0.15,
    frames,
    sections: [
      { start: 0, end: 60, kind: 'verse' },
      { start: 60, end: 120, kind: 'chorus' },
    ],
  };
let counts = [];
for (const level of [3, 13, 17]) {
  const options = {
      level,
      seed: 42,
      useEffects: true,
      weights: { 双押海: 40, 交互: 40, 纵连: 20, 滑键: 35, 散点: 50, 锁手: 15, 跳拍: 20, 复合: 35, 协调: 30 },
    },
    plan = C.generatePlan(charts[0], analysis, profiles, options);
  C.validateChart({ ...charts[0], notes: plan.notes });
  assert(plan.notes.length > 0);
  assert(plan.notes.every((n) => C.beatToTime(charts[0], n.beat) < analysis.duration));
  for (let i = 0; i < plan.notes.length; i++) {
    for (let j = i + 1; j < Math.min(i + 25, plan.notes.length); j++)
      assert(!C.overlaps(plan.notes[i], plan.notes[j]), 'no same-lane overlap');
  }
  assert.deepEqual(plain(plan.effects.filter((e) => C.beatValue(e.beat) > 0)), plain(charts[0].effects));
  counts.push(plan.notes.length);
}
assert(
  counts.every((n) => n > 0),
  'all levels have playable notes',
);
assert.throws(() => C.generatePlan(charts[0], analysis, profiles, { level: 13, weights: { 散点: 0 } }));
(async () => {
  const archive = fs.readFileSync(path.join(__dirname, '../dist/assets/default.mcz')),
    files = await C.unzip(archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength));
  assert.equal(files.filter((f) => f.name.endsWith('.mc')).length, 2);
  assert(files.some((f) => f.name.endsWith('.ogg')));
  const blob = C.zipStore(files),
    back = await C.unzip(await blob.arrayBuffer());
  assert.equal(back.length, files.length);
  for (let i = 0; i < back.length; i++) assert.equal(C.crc32(back[i].data), C.crc32(files[i].data));
  console.log(
    'PASS real dual-chart MCZ roundtrip, all columns/holds/effects/offset, variable BPM and audio start, physical mirrors, atomic selection edits, scroll integration, 39 speed values, learned generator. Generated counts Lv3/13/17:',
    counts.join('/'),
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
