// 6.18.0: 反手 that gets harder the longer it lasts and is put right where the notes thin out; the 3D 演出's
// two-coloured legs, 表情 badge, arms making way for each other (让位), hands running on after a big move
// (惯性) and legs carrying the body (托举).
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const ctx = { console, Math, Map, Set, Object, Array, Number, String, JSON };
vm.createContext(ctx);
ctx.globalThis = ctx;
for (const f of ['core', 'fenglv-hands', 'hands-config', 'hands-patterns', 'hands'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
const H = ctx.DCHands,
  W = ctx.DCHandsConfig?.WEIGHTS || H.weights || {};
const tap = (lane, beat) => ({ lane, beat, end: null });

// 反手 weights: the crossed price grows, swapping back in a dense run costs extra.
const src = fs.readFileSync(distFile('hands'), 'utf8');
assert.match(src, /W\.crossed \* \(1 \+ long\)/);
assert.match(src, /W\.uncross \* \(1 - gap \/ 0\.3\)/);
assert.match(src, /'密集处回位'/);
assert.match(fs.readFileSync(distFile('hands-config'), 'utf8'), /uncross: \d/);

// The 3D stage.
const sctx = { console, Math, Map, Set, Object, Array, Number, String, JSON, Date, Promise, setTimeout };
vm.createContext(sctx);
sctx.globalThis = sctx;
const stageSrc = fs.readFileSync(distFile('hands-stage'), 'utf8');
vm.runInContext(stageSrc, sctx);
const S = sctx.DCHandsStage;
// Legs in the arms' colours; the face badge drawn with the rest of the HUD.
assert.match(stageSrc, /COLORS\[side < 0 \? 'L' : 'R'\]/);
assert.doesNotMatch(stageSrc, /segment\(leg\.top, leg\.knee, 0\.075, 'rgba/);
assert.match(stageSrc, /face\(t\);/);
const calls = [];
const ctx2d = new Proxy(
  {},
  {
    get: (o, k) =>
      /^create.*Gradient$/.test(k)
        ? () => ({ addColorStop() {} })
        : (...a) => (k === 'fillText' && calls.push(a[0]), undefined),
    set: () => true,
  },
);
// 锁手 (17099 level 19, combo 662): the hands take turns across each other on 4 while the other holds.
const lock = [
  [3, 0],
  [1, 0.5, 1.5],
  [0, 1],
  [4, 1.5, 2.5],
  [3, 2],
  [5, 2.5, 3.5],
  [3, 3],
  [2, 3.5, 4.5],
  [3, 4],
  [1, 4.5, 5.5],
  [3, 5],
  [4, 5.5, 6.5],
  [0, 6],
];
const crossing = H.analyze({
  bpm: 115,
  notes: lock.map(([lane, beat, end]) => ({ lane, beat, end: end ?? null })),
});
const view = S.create({ getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 }, { report: crossing });
const L = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// Bones keep their length and the elbows never jump while making way.
let before = null;
let yielded = 0;
for (let t = 0; t < 3.6; t += 1 / 120) {
  const { arms } = view.pose(t);
  if (arms.yielded) yielded++;
  for (const side of ['L', 'R']) {
    assert.ok(Math.abs(L(arms[side].elbow, arms[side].wrist) - S.FORE) < 1e-9);
    if (before) assert.ok(L(before[side].elbow, arms[side].elbow) < 0.12, 'elbow jump at ' + t + ' ' + side);
  }
  before = arms;
}
assert.ok(yielded > 0, 'the arms make way for each other');
// 惯性: after a quick slide 1 2 3 the hand runs on past 3 a little before coming back.
const slide = H.analyze({ bpm: 180, notes: [tap(0, 0), tap(1, 0.25), tap(2, 0.5), tap(5, 6)] });
const sv = S.create({ getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 }, { report: slide });
const third = slide.notes.find((n) => n.lane === 2),
  side = third.limb,
  at = (t) => sv.pose(t).limbs[side].hand.pos;
const press = at(third.t + 0.01),
  later = at(third.t + 0.3),
  much = at(third.t + 2.5);
assert.ok(later[0] < press[0] - 0.005 || L(later, press) > 0.01, 'the hand runs on after the slide');
assert.ok(L(much, press) < L(later, press) + 0.3);
// 表情: four moods by the power curve, once the effort is worked out; the badge shows the mood's name.
assert.equal(typeof view.mood, 'function');
view.effort().then(() => {
  const moods = new Set();
  for (let t = 0; t < 3.6; t += 0.1) moods.add(view.mood(t).name);
  for (const m of moods) assert.ok(['轻松', '认真', '紧绷', '拼命'].includes(m), m);
  // 6.18.2: the face follows tiredness (a small reserve that drains above what can be sustained and
  // recovers below it), so it is the reserve that sets it — a fresh player is not all out.
  for (let t = 0; t < 3.6; t += 0.1) {
    const m = view.mood(t);
    assert.ok(m.reserve >= 0 && m.reserve <= 1);
    if (m.reserve > 0.9) assert.notEqual(m.name, '拼命');
  }
  calls.length = 0;
  view.seek?.(2);
  view.draw?.();
  assert.ok(
    calls.some((x) => ['轻松', '认真', '紧绷', '拼命'].includes(x)),
    'face drawn: ' + calls.slice(0, 20).join(','),
  );
  console.log('batch6180 ok');
});
// 6.18.1: the library sheet's difficulty buttons drop the song's title from the name, and wrap.
{
  const pages = fs.readFileSync(require('node:path').join(__dirname, '../dist/app/pages.js'), 'utf8'),
    src = pages.slice(
      pages.indexOf('function chartLabel'),
      pages.indexOf('\n  }', pages.indexOf('function chartLabel')) + 4,
    ),
    chartLabel = new Function(src + '; return chartLabel;')();
  const item = { song: { title: 'Minecraft Song' } };
  assert.equal(chartLabel({ name: 'Minecraft Song' }, item), '');
  assert.equal(chartLabel({ name: 'minecraft song AUTO' }, item), 'AUTO');
  assert.equal(chartLabel({ name: 'Minecraft Song (Expert)' }, item), 'Expert');
  assert.equal(chartLabel({ name: 'Dance Cube' }, item), 'Dance Cube');
  assert.doesNotMatch(pages, /<span>\$\{esc\(c\.name\)\}/);
  const css = fs.readFileSync(require('node:path').join(__dirname, '../dist/css/pages.css'), 'utf8');
  assert.match(
    css.slice(css.indexOf('.lib-charts span {')),
    /^[^}]*overflow-wrap: anywhere;[^}]*white-space: normal;/,
  );
}
// 6.18.2: the reserve drains on a long hard stretch and comes back in a rest (TAPE ERROR-like busy run).
{
  const rows = [];
  for (let b = 0; b < 400; b += 0.25) rows.push({ lane: [0, 5, 2, 3][(b * 4) % 4], beat: b, end: null });
  rows.push({ lane: 0, beat: 600, end: null });
  const busy = H.analyze({ bpm: 200, notes: rows });
  const v = S.create({ getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 }, { report: busy });
  v.effort(1 / 30).then(() => {
    const end = (400 * 60) / 200,
      start = v.mood(0.05).reserve,
      tired = v.mood(end).reserve,
      rested = v.mood((600 * 60) / 200 - 1).reserve;
    assert.ok(
      start > 0.9 && tired < start - 0.3,
      'fresh at the start, tired at the end: ' + start + ' ' + tired,
    );
    assert.ok(rested > tired, 'recovers in the rest: ' + tired + ' → ' + rested);
  });
}
// 6.18.4 拆手: pairs of single notes on one key changing key (11 44 55 66) are hard-held pair by pair, hands
// taking turns; a mixed run with doubled keys inside (1336 1336 3664 3664) is still split as 交互.
{
  const seq = (s, bpm) => {
    const notes = [{ lane: 1, beat: 0, end: null }];
    s.split('').forEach((k, i) => notes.push({ lane: +k - 1, beat: 4 + i * 0.25, end: null }));
    notes.push({ lane: 4, beat: 4 + s.length * 0.25 + 2, end: null });
    return H.analyze({ bpm, notes })
      .notes.filter((n) => n.beat >= 4 && n.beat < 4 + s.length * 0.25)
      .map((n) => n.key + n.limb)
      .join(' ');
  };
  for (const bpm of [120, 200, 250]) {
    assert.equal(seq('11445566', bpm), '1L 1L 4R 4R 5L 5L 6R 6R', 'pairs at ' + bpm);
    assert.equal(
      seq('1336133636643664', bpm),
      '1L 3R 3L 6R 1L 3R 3L 6R 3L 6R 6L 4R 3L 6R 6L 4R',
      '交互 at ' + bpm,
    );
  }
  // 6.18.4: a chart for two hands with fast doubles other than 14 / 36 hard-holds them (no elbows); a
  // 多押 chart keeps the split.
  // (かたぎりは電気狐の夢を見るか？ 18172 level 20, its first 12.5 beats at 250 BPM: 16 56 34 23 16 …)
  const opening =
    '14-0 5-1 6-1.25 5-1.5 3-1.75 6-2 2-2.25 3-2.5 2-2.75 4-3 5-3.5 16-4 5-4.5 4-4.75 5-5 5-5.5 4-5.75 5-6 4-6.5 16-7 56-7.5 34-8 23-8.5 16-9 45-10 34-11 34-11.5 12-12 4-12.5';
  const open18172 = H.analyze({ bpm: 250, notes: H.fromTXT(opening) });
  assert.equal(open18172.notes.filter((n) => n.limb === 'LE' || n.limb === 'RE').length, 0, 'no elbows');
  const src = fs.readFileSync(distFile('hands'), 'utf8');
  assert.match(src, /SPLIT_PAIRS = new Set\(\['14', '36'\]\)/);
}
// 6.18.5 引导: 双押海 25 34 16 … keeps each hand on its side (打法 a) at every speed; a short slide that guides
// nothing is not forced (18727 combo 821 / 905 are cases in hands-cases/).
{
  const sea = (s, bpm, step) => {
    const r = H.analyze({
      bpm,
      notes: s
        .split(' ')
        .flatMap((p, i) => p.split('').map((k) => ({ lane: +k - 1, beat: 4 + i * step, end: null }))),
    });
    const by = {};
    for (const n of r.notes) (by[n.beat] ||= []).push(n.limb + n.key);
    return Object.keys(by)
      .sort((a, b) => a - b)
      .map((k) => by[k].sort().join(''))
      .join(' ');
  };
  for (const [bpm, step] of [
    [120, 1],
    [160, 0.5],
    [200, 0.5],
    [200, 0.25],
    [250, 0.25],
  ])
    assert.equal(
      sea('25 34 16 25 34 16', bpm, step),
      'L2R5 L3R4 L1R6 L2R5 L3R4 L1R6',
      'sea at ' + bpm + '/' + step,
    );
  const pat = fs.readFileSync(distFile('hands-patterns'), 'utf8');
  assert.match(pat, /arcWeak/);
  // 平板: the 3D stage on the left, the figures on the right
  const view = fs.readFileSync(distFile('hands-view'), 'utf8'),
    css = fs.readFileSync(__dirname + '/../dist/css/pages.css', 'utf8');
  assert(
    view.includes('<div class="hands-layout"><div class="hands-stage">') &&
      view.includes('<div class="hands-side">'),
  );
  assert.match(css, /html\[data-device='tablet'\] \.hands-layout \{[^}]*grid-template-columns/);
}
