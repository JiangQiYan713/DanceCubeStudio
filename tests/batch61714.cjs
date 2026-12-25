// 6.17.14: 18727 fixes (锁手 through a ring of holds, 保护套 sweeps, 平行双押滑, short holds vs 保护套), the
// hands code split into config / patterns / search, and the 自动写谱实验室.
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const dist = path.join(__dirname, '../dist');
const ctx = { console, Math, Map, Set, Object, Array, Number, String, JSON };
vm.createContext(ctx);
ctx.globalThis = ctx;
for (const f of ['core', 'fenglv-hands', 'hands-config', 'hands-patterns', 'hands'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
const H = ctx.DCHands,
  play = (bpm, rows, a, b, o) =>
    H.analyze({ bpm, notes: rows.map(([lane, beat, end]) => ({ lane, beat, end })) }, o)
      .notes.filter((n) => n.beat >= a && n.beat <= b)
      .map((n) => n.beat + ':' + n.key + n.limb)
      .join(' ');
const cases = [
  // 锁手 through holds next to each other (18727 combo 1900–1906): left 2, right 1, left 4, right 5, left 6
  [
    200,
    [
      [4, 656, null],
      [5, 656, 656.5],
      [3, 656.5, null],
      [4, 656.75, null],
      [1, 657, 657.5],
      [5, 657, 657.5],
      [1, 658, null],
      [2, 658, null],
      [2, 658.5, null],
      [0, 658.5, null],
      [2, 659, null],
      [3, 659, null],
      [0, 659.5, null],
      [5, 659.5, null],
      [1, 660, 661],
      [4, 660, null],
      [0, 661, 662],
      [3, 662, 662.5],
      [4, 662.5, 663],
      [5, 663, 664],
      [2, 664, 665],
    ],
    660,
    663,
    '660:2L 660:5R 661:1R 662:4L 662.5:5R 663:6L',
  ],
  // 保护套 sweeps 0.225 s apart (18727 combo 2097–2106): each left 1 2 3, right 5 6 — no reverse slide
  [
    200,
    [
      [0, 727, 727.5],
      [3, 727, 727.5],
      [0, 728, 728.06],
      [4, 728.06, 728.12],
      [1, 728.12, 728.18],
      [5, 728.18, 728.25],
      [2, 728.25, 728.31],
      [0, 729, 729.06],
      [4, 729.06, 729.12],
      [1, 729.12, 729.18],
      [5, 729.18, 729.25],
      [2, 729.25, 729.31],
      [0, 730, 730.06],
    ],
    728,
    729.25,
    '728:1L 728.06:5R 728.12:2L 728.18:6R 728.25:3L 729:1L 729.06:5R 729.12:2L 729.18:6R 729.25:3L',
  ],
  // 平行双押滑 (18727 combo 2318): hands on their own sides, the right sliding 6 5 4 upwards
  [
    200,
    [
      [1, 785, 785.5],
      [2, 785.5, null],
      [3, 786, null],
      [4, 786, null],
      [0, 786.5, null],
      [0, 786.75, null],
      [1, 787, null],
      [1, 787.5, null],
      [2, 787.5, null],
      [0, 788, null],
      [1, 788, null],
      [2, 788.5, null],
      [3, 788.5, null],
      [1, 788.75, null],
      [4, 788.75, null],
      [5, 789, null],
      [0, 789, null],
      [1, 789.5, null],
      [4, 789.5, null],
      [2, 789.75, null],
      [3, 789.75, null],
      [0, 790, null],
      [5, 790, null],
      [3, 790.5, null],
      [2, 790.5, null],
      [1, 790.75, null],
      [4, 790.75, null],
      [0, 791, 791.25],
    ],
    788.5,
    789.75,
    '788.5:3L 788.5:4R 788.75:2L 788.75:5R 789:1L 789:6R 789.5:2L 789.5:5R 789.75:3LE 789.75:4R',
  ],
  // a 0.15 s hold can still be let go of at once (18727 combo 48: left 4 1 2 3 6, right 1, left 2)
  [
    200,
    [
      [2, 24, null],
      [5, 24, null],
      [2, 25, null],
      [5, 25, null],
      [1, 26, null],
      [5, 26, null],
      [4, 26.5, null],
      [2, 26.5, null],
      [3, 27, 27.06],
      [0, 27.25, 27.31],
      [1, 27.5, 27.56],
      [2, 27.75, 27.81],
      [0, 28, null],
      [5, 28, 28.5],
      [1, 28.5, 29],
      [3, 29, 29.5],
    ],
    27,
    28.5,
    '27:4L 27.25:1L 27.5:2L 27.75:3L 28:1R 28:6L 28.5:2L',
  ],
];
for (const [bpm, rows, a, b, want] of cases) {
  assert.equal(play(bpm, rows, a, b), want);
  assert.equal(play(bpm, rows, a, b, { engine: 'own' }), want, 'own engine');
}
// The modules: config (frozen defaults, weights per run) and one function per pattern.
const C = ctx.DCHandsConfig,
  P = ctx.DCHandsPatterns;
assert.ok(Object.isFrozen(C.W) && C.W.scatter === 6 && C.GUARD === 0.2 && C.GUARD_LOOK === 0.11);
assert.equal(C.weights({ scatter: 9 }).scatter, 9);
assert.equal(C.W.scatter, 6, 'defaults unchanged');
for (const f of ['mark', 'markArcs', 'markScatter', 'markOrient', 'markLock', 'markPairSlide', 'markRhythm'])
  assert.equal(typeof P[f], 'function', f);
assert.equal(H.config, C);
const worker = fs.readFileSync(distFile('hands-worker'), 'utf8');
assert.ok(worker.indexOf('hands-config.js') < worker.indexOf('hands-patterns.js'));
assert.ok(worker.indexOf('hands-patterns.js') < worker.indexOf("'hands.js"));
// 自动写谱 · 手序编排: lanes after the templates, played back by the 手序分析 without conflicts.
vm.runInContext(fs.readFileSync(distFile('hands-writer'), 'utf8'), ctx);
const Wr = ctx.DCHandsWriter,
  bpm = 180,
  chart = { bpm, notes: [], timings: [], offset: 0, audioBeat: 0 },
  STYLES = ['交互', '滑键', '锁手', '双押海', '纵连', '散点', '协调', '复合'],
  bars = STYLES.map((style, index) => ({ index, style })),
  groups = [];
for (let beat = 0; beat < 64; beat += 0.5) {
  const bar = bars[Math.floor(beat / 8) % bars.length],
    size = beat % 4 === 0 && bar.style !== '锁手' ? 2 : 1,
    length = bar.style === '锁手' && beat % 1 === 0 ? 0.75 : 0;
  groups.push({ slot: { beat, time: (beat * 60) / bpm }, bar, size, length });
}
groups.forEach((g, i) => (g.next = groups[i + 1]?.slot || null));
const write = (attempts) => {
  const notes = [];
  for (const { group, lanes, holds } of Wr.assign(chart, groups, { seed: 3, attempts }))
    lanes.forEach((lane, i) =>
      notes.push({ lane, beat: group.slot.beat, end: holds[i], bar: group.bar.index }),
    );
  return notes;
};
const written = write({}),
  report = H.analyze({ ...chart, notes: written });
assert.equal(report.stats.conflicts, 0, 'no note the hands cannot play');
assert.equal(report.stats.LE + report.stats.RE + report.stats.B + report.stats.H, 0, 'two hands only');
assert.ok(written.length >= groups.length, 'every group written (doubles as two notes)');
// No note on a key whose hold has not ended.
for (const n of written.filter((n) => n.end !== null))
  assert.ok(!written.some((m) => m !== n && m.lane === n.lane && m.beat > n.beat && m.beat < n.end));
// 滑键 bars: runs of ring neighbours; 锁手 bars: the holds go by turns.
const sides = report.notes.filter((n, i) => written[i].bar === 2 && n.endBeat !== null).map((n) => n.limb);
assert.ok(sides.length >= 2 && sides.every((l, i) => !i || l !== sides[i - 1]), sides.join(''));
// Bars to write again change, the rest stay.
const again = write({ 1: 1 });
assert.deepEqual(
  again.filter((n) => n.bar === 0).map((n) => n.lane),
  written.filter((n) => n.bar === 0).map((n) => n.lane),
);
assert.notDeepEqual(
  again.filter((n) => n.bar === 1).map((n) => n.lane),
  written.filter((n) => n.bar === 1).map((n) => n.lane),
);
const review = Wr.review(report, (n) => written[n.inputIndex]?.bar);
assert.equal(review.bars.size, STYLES.length);
// The generator offers it, and the optional part carries it.
const generator = fs.readFileSync(path.join(dist, 'app/generator.js'), 'utf8'),
  optional = fs.readFileSync(path.join(dist, 'app/optional.js'), 'utf8'),
  manifest = JSON.parse(fs.readFileSync(path.join(dist, 'files.json'), 'utf8'));
assert.ok(generator.includes('id="genWriter"') && generator.includes('async function reviewPlan'));
assert.ok(optional.includes("'optional/autochart/hands-writer.js'"));
assert.ok(manifest.files.find((f) => f.path === 'optional/autochart/hands-writer.js')?.optional);
console.log('6.17.14 batch: 18727 fixes, hands modules, 手序编排');
