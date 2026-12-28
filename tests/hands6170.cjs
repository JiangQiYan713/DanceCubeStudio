// 6.17.0 手序分析: DCHands (forearms, body and head, fakes, chart errors) with 大枫树·枫律 V26.
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict');
const dist = path.join(__dirname, '../dist');
const load = (withV26) => {
  const ctx = { console, Math, Map, Set, Object, Array, Number, String, JSON };
  vm.createContext(ctx);
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(distFile('core'), 'utf8'), ctx);
  if (withV26) vm.runInContext(fs.readFileSync(distFile('fenglv-hands'), 'utf8'), ctx);
  for (const f of ['hands-config', 'hands-patterns', 'hands'])
    vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
  return ctx;
};
const ctx = load(true),
  H = ctx.DCHands,
  F = ctx.FenglvHands;
assert.equal(F.version, '26.0.0');
// V26 is shipped unchanged (the hash of the file 梅普露 handed over).
assert.equal(
  crypto
    .createHash('sha256')
    .update(fs.readFileSync(distFile('fenglv-hands')))
    .digest('hex'),
  '532f6ddb7c906b3bc34d8256831ea66f02b61a063c2afa30817e68f28f1418ec',
);
const tap = (lane, beat) => ({ lane, beat, end: null }),
  hold = (lane, beat, end) => ({ lane, beat, end }),
  run = (notes, o) => H.analyze({ bpm: 150, notes }, o),
  limbs = (r) => r.notes.map((n) => n.beat + ':' + n.key + n.limb).join(' ');
for (const engine of ['v26', 'own']) {
  const o = { engine: engine === 'own' ? 'own' : undefined };
  // Elbows hold 2 and 5, the hands play above and below them: V26 alone cannot.
  const notes = [
    hold(1, 0, 8),
    hold(4, 0, 8),
    ...[0, 3, 2, 5, 0, 3, 2, 5].map((l, i) => tap(l, 1 + i * 0.5)),
  ];
  let r = run(notes, o);
  assert.equal(r.stats.conflictGroups, 0, engine);
  // 6.17.5: elbows on 2 and 5; the hands take 1 / 4 by turning the forearm. 6.17.15: and 3 / 6 as well — the
  // forearm turns round the resting elbow (苹果铃声 combo 1591: right elbow on the 5 hold, right hand on 6).
  assert.equal(limbs(r), '0:2LE 0:5RE 1:1L 1.5:4R 2:3L 2.5:6R 3:1L 3.5:4R 4:3L 4.5:6R');
  assert.ok(F.analyzeStudio({ bpm: 150, notes }).stats.conflictGroups > 0);
  // Six keys at once, held: elbows, hands beside them, body on 3 or 6 and head on 1 or 4.
  r = run(
    [0, 1, 2, 3, 4, 5].map((l) => hold(l, 0, 4)),
    o,
  );
  assert.equal(r.stats.conflictGroups, 0);
  assert.equal(r.stats.maxTogether, 6);
  assert.equal(r.stats.B + r.stats.H, 2, limbs(r));
  // TAPE ERROR - 41's ending: 4 and 2 held, then 3 5, then 1 → hands 2 / 4, elbows 3 / 5, head 1.
  r = run([hold(3, 0, 10), hold(1, 1, 10), hold(2, 6, 10), hold(4, 6, 10), hold(0, 9, 10)], o);
  assert.equal(limbs(r), '0:4R 1:2L 6:3LE 6:5RE 9:1H', engine);
  // 保护套: a hold shorter than 0.2 s (1 物量) is touched like a tap and does not keep the hand. 14384,
  // beats 393–398: both hands touch 2 and 5, then 3, 1, 2, 1 and 4 + 5 come in.
  r = run(
    [
      hold(1, 0, 0.25),
      hold(4, 0, 0.25),
      hold(2, 0.5, 3.5),
      hold(0, 1, 2.5),
      hold(1, 2, 5),
      hold(0, 3, 5),
      hold(3, 4, 19),
      hold(4, 4.5, 19),
    ],
    o,
  );
  assert.equal(r.stats.conflictGroups, 0, limbs(r));
  assert.equal(
    r.notes
      .filter((n) => n.guard)
      .map((n) => n.key)
      .join(),
    '2,5',
  );
  assert.match(r.notes.find((n) => n.guard).reason, /保护套/);
  assert.equal(run([hold(1, 0, 0.5)], o).notes[0].guard, false, 'a 0.2 s hold counts 2: not a 保护套');
  assert.equal(r.stats.K, 0, 'no knee where a hand reaching over does it (14384, beat 393)');
  // 6.17.3 arm pairs (hand → elbow: left 4-1 1-2 2-3 3-6, right 1-4 4-5 5-6 6-3). 14384 combo 61: left hand
  // holds 2, right hand holds 4, the right elbow takes the 保护套 on 5 (never right elbow 4 + right hand 5).
  r = run([hold(1, 0, 10), hold(3, 1, 10), hold(4, 2, 2.25)], o);
  assert.equal(limbs(r), '0:2L 1:4R 2:5RE', engine);
  // A 保护套 right after a note on its own key: the same hand touches again (TAPE ERROR - 41, beat 16.75 / 17).
  r = run([tap(3, 0), tap(0, 1), hold(0, 1.25, 1.4), tap(3, 2)], o);
  assert.equal(r.notes[1].limb, r.notes[2].limb, limbs(r));
  assert.match(r.notes[2].reason, /同一只手再点一下/);
  // Knee: 3 held long while both hands roam over 1 / 6 / 5 / 2 (5867 Burn, beats 64–72).
  r = run(
    [
      hold(0, 0, 3),
      hold(4, 1, 3),
      hold(2, 2, 8),
      ...[5, 0, 4, 1, 5, 0, 4, 1, 5, 0].map((l, i) => tap(l, 4 + i * 0.25)),
    ],
    o,
  );
  assert.equal(r.stats.conflictGroups, 0, limbs(r));
  assert.match(limbs(r), /2:3K/);
  // Six keys held one after another (6079): hands 1 / 4, elbows 2 / 5, the belly and one knee on 3 / 6.
  r = run([hold(0, 0, 9), hold(1, 1, 9), hold(4, 2, 9), hold(3, 3, 9), hold(5, 4, 9), hold(2, 5, 9)], o);
  assert.equal(r.stats.conflictGroups, 0, limbs(r));
  assert.equal(r.stats.B + r.stats.K, 2, limbs(r));
  assert.equal(r.stats.H, 0, limbs(r));
  // Hand and forearm are one arm: with the right elbow down, the right hand stays right.
  r = run([tap(0, 0), tap(1, 0), tap(3, 0), tap(4, 0)], o);
  for (const n of r.notes)
    if (n.limb === 'L' || n.limb === 'R') assert.equal(n.key <= 3 ? 'L' : 'R', n.limb, limbs(r));
  // Fakes are left out; a note in its own key's hold is a chart error.
  r = run([hold(0, 0, 0), tap(1, 1)], o);
  assert.equal(r.stats.fake, 1);
  assert.equal(r.notes.length, 1);
  r = run([hold(0, 0, 4), tap(0, 2)], o);
  assert.equal(r.stats.conflictGroups, 1);
  assert.ok(r.problems.some((p) => p.why.includes('长条')));
  // A forearm holding one key rolls onto its neighbour (elbow on 2, then 2+3), its hand lifted off.
  r = run([hold(1, 0, 9), hold(3, 0, 9), tap(0, 1), tap(2, 2), hold(2, 3, 9), tap(4, 4)], o);
  assert.equal(r.stats.conflictGroups, 0, limbs(r));
}
// Plain two-hand charts: the hands are V26's own answer.
const plain = [0, 3, 1, 4, 2, 5, 0, 5].map((l, i) => tap(l, i * 0.5)),
  ours = run(plain),
  v26 = F.analyzeStudio({ bpm: 150, notes: plain });
assert.equal(ours.notes.map((n) => n.hand).join(''), v26.notes.map((n) => n.hand).join(''));
assert.match(ours.engine, /枫律 V26/);
// Without V26 our own search answers.
assert.match(load(false).DCHands.analyze({ bpm: 150, notes: plain }).engine, /自有/);
// TXT reading keeps fakes as end = beat.
assert.deepEqual(JSON.parse(JSON.stringify(H.fromTXT('12-4-4\n3-5\n').map((n) => [n.lane, n.beat, n.end]))), [
  [0, 4, 4],
  [1, 4, 4],
  [2, 5, null],
]);
// The worker and the window load what they need.
const worker = fs.readFileSync(path.join(dist, 'js/chart/hands-worker.js'), 'utf8');
for (const f of ['core/core.js', 'fenglv-hands.js', 'hands.js']) assert.ok(worker.includes(f), f);
const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
assert.ok(index.includes('id="handsBtn"'));
// 6.18.7: an optional component (app/optional.js, part hands), not loaded by index.html
{
  const optional = fs.readFileSync(path.join(dist, 'app/optional.js'), 'utf8'),
    files = JSON.parse(fs.readFileSync(path.join(dist, 'files.json'), 'utf8')).files;
  for (const f of ['hands-stage', 'hands-view', 'hands', 'hands-worker', 'fenglv-hands']) {
    assert.ok(optional.includes(`'js/chart/${f}.js'`), f);
    assert.ok(files.find((x) => x.path === `js/chart/${f}.js`)?.optional, f);
  }
  assert.ok(!index.includes('js/chart/hands-view.js'));
}
// 致谢: its own document, linked from the about page and the menu, with the attribution 梅普露 asked for.
const thanks = fs.readFileSync(path.join(dist, 'THANKS.md'), 'utf8'),
  legal = fs.readFileSync(path.join(dist, 'LEGAL.md'), 'utf8');
assert.ok(thanks.includes('手序分析基于大枫树·枫律 V26（梅普露），由 DanceCube Studio 团队适配与修改。'));
assert.ok(thanks.includes('## 灵感与参考作品') && thanks.includes('轩糖'));
assert.ok(!legal.includes('## 灵感与参考作品') && legal.includes('(THANKS.md)'));
assert.ok(index.includes('data-page-tool="thanks"') && index.includes('id="thanksBtn"'));
assert.ok(index.includes('指南、制谱须知、法律声明、致谢'));
const hands = fs.readFileSync(path.join(dist, 'HANDS.md'), 'utf8');
assert.ok(hands.includes('V26') && hands.includes('梅普露'));
// 全连率: the official rate counts official charts only.
const rctx = { console, Math, Number, String, Object, Array, Map, Set, JSON };
vm.createContext(rctx);
rctx.globalThis = rctx;
rctx.DCAccount = {};
vm.runInContext(fs.readFileSync(distFile('account-records'), 'utf8'), rctx);
const rec = (OwnerType, miss) => ({
  OwnerType,
  PlayerMiss: miss,
  ComboCount: 100,
  PlayerScore: 9000,
  PlayerPercent: 9000,
  MusicLev: 13,
});
const st = rctx.DCAccountRecords.bestStats([rec(1, 0), rec(1, 2), rec(2, 0), rec(2, 3), rec(2, 4)]);
assert.equal(st.full, 2);
assert.equal(st.charts, 5);
assert.deepEqual(
  JSON.parse(JSON.stringify([st.official.full, st.official.charts, st.custom.full, st.custom.charts])),
  [1, 2, 1, 3],
);
console.log('hands6170 ok');
// 6.17.0 3D 演出: the limbs' events, one per limb and moment; the editor's BPMList and 变速 are two buttons.
{
  const sctx = { console, Math, Map, Set, Object, Array, Number, String, JSON, Date, Promise, setTimeout };
  vm.createContext(sctx);
  sctx.globalThis = sctx;
  vm.runInContext(fs.readFileSync(distFile('hands-stage'), 'utf8'), sctx);
  const report = H.analyze({ bpm: 150, notes: [hold(1, 0, 8), hold(4, 0, 8), tap(0, 1), tap(3, 1.5)] });
  const tr = sctx.DCHandsStage.tracks(report);
  assert.equal(tr.LE.length, 1);
  assert.equal(tr.RE.length, 1);
  assert.equal(tr.L.length + tr.R.length, 2);
  assert.ok(tr.LE[0].end > 3, 'a held key keeps the forearm down');
  // 6.17.2: report notes carry `lane` (0–5); bones keep their length; the head reaches its lane by bending
  // the body (the neck never stretches).
  assert.equal(report.notes[0].lane, report.notes[0].key - 1);
  const ctx2d = new Proxy(
      {},
      { get: (o, k) => (/^create.*Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}) },
    ),
    te41 = H.analyze({
      bpm: 150,
      notes: [hold(3, 0, 10), hold(1, 1, 10), hold(2, 6, 10), hold(4, 6, 10), hold(0, 9, 10)],
    }),
    S = sctx.DCHandsStage,
    view = S.create({ getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 }, { report: te41 }),
    L = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let t = 0; t < 4.2; t += 0.05) {
    const { limbs, body, lanes } = view.pose(t);
    assert.ok(Math.abs(L(body.head, body.neck) - S.NECK - S.HEAD_R) < 1e-9);
    for (const side of ['L', 'R'])
      if (limbs[side].arm.on === 1)
        assert.ok(Math.abs(L(body.S[side], limbs[side].down.elbow) - S.UPPER) < 0.06, t + ' ' + side); // smoothed body, head lean: the drawn elbow lifts a little
    if (limbs.head.pressing)
      assert.ok(Math.abs(L(body.head, lanes[0]) - S.HEAD_R) < 0.01, 'head on lane 0 at ' + t);
  }
  assert.ok(view.pose(3.9).limbs.head.pressing);
  // 6.17.5: a 保护套 is judged at its head. TAPE ERROR - 41 combo 101: guards on 2 / 5, then 3 (hold) and 6 a
  // 1/16 beat later — not a four-key chord: left hand 2 → 3 (and keeps holding 3), right hand 5 → 6.
  const slide = H.analyze({
    bpm: 170,
    notes: [
      tap(0, 50),
      tap(3, 51),
      hold(1, 52.75, 52.8125),
      hold(4, 52.75, 52.8125),
      hold(2, 52.8125, 59.75),
      hold(5, 52.8125, 52.875),
    ],
  });
  assert.equal(
    slide.notes
      .slice(2)
      .map((n) => n.lane + 1 + n.limb)
      .join(' '),
    '2L 5R 3L 6R',
  );
  // 6.17.7: split by time, not note value. Two fast presses a hand forces (23896 combos 407–411: 1+4, then
  // 3+6 twice 79 ms apart: hands only); a fast run of chords uses the elbows (5867 Burn's tail at 200 BPM,
  // 75 ms apart: 45 14 45 14 45 → right elbow 5, left elbow 1, the hands alternate on 4); a stream with the
  // hands alternating every 57 ms (261 BPM) needs no elbow.
  const pair = (a, b, beat) => [tap(a - 1, beat), tap(b - 1, beat)],
    force = H.analyze({ bpm: 189, notes: [...pair(1, 4, 158), ...pair(3, 6, 158.75), ...pair(3, 6, 159)] });
  assert.equal(force.notes.map((n) => n.lane + 1 + n.limb).join(' '), '1L 4R 3L 6R 3L 6R');
  const tail = H.analyze(
    {
      bpm: 200,
      notes: [
        [4, 5],
        [1, 4],
        [4, 5],
        [1, 4],
        [4, 5],
        [1, 2],
        [4, 5],
        [1, 2],
      ].flatMap(([a, b], i) => pair(a, b, 453 + i * 0.25)),
    },
    // (6.18.4: cut out of Burn, a 多押 chart — a chart for two hands would hard-hold these)
    { multi: true },
  );
  assert.equal(
    tail.notes
      .slice(0, 10)
      .map((n) => n.lane + 1 + n.limb)
      .join(' '),
    '4R 5RE 1LE 4L 4R 5RE 1LE 4L 4R 5RE',
  );
  assert.equal(tail.stats.conflictGroups, 0);
  // 14384 combo 1130: left hand holds 1, right hand holds 3, then 2+6 holds: left elbow 2, right elbow 6 (never
  // the right elbow on 3 with its hand on 6 — the arm would look broken).
  const lie = H.analyze({
    bpm: 250,
    notes: [
      hold(0, 524, 533),
      hold(2, 526, 533),
      hold(1, 528, 529),
      hold(5, 528, 529),
      hold(1, 530, 531),
      hold(5, 530, 531),
    ],
  });
  assert.equal(lie.notes.map((n) => n.lane + 1 + n.limb).join(' '), '1L 3R 2LE 6RE 2LE 6RE');
  // 6.17.8: 3 / 6 every 39 ms (5809 combo 67, 190 BPM 1/32 with a little swing): faster than the Perfect
  // window, hard-held by the hands — left hand 3, right hand 6 — with no elbow and no chords merged.
  const blur = H.analyze({
    bpm: 190,
    notes: Array.from({ length: 14 }, (_, i) => tap(i % 2 ? 5 : 2, 26 + i * 0.125)),
  });
  assert.equal(new Set(blur.notes.map((n) => n.lane + 1 + n.limb)).size, 2);
  assert.ok(blur.notes.every((n) => n.limb === (n.lane === 2 ? 'L' : 'R')));
  // 6.17.9: 苹果铃声 1:43 (combo 1263): 1+2+4, 1+2, 1+2+4, 1+2+5 … — the left arm keeps hand 1 / elbow 2 on
  // every chord, the 1+2 doubles between included; never right elbow 4 with right hand 1.
  const shape = H.analyze({
    bpm: 140,
    notes: [
      [240, [0, 1, 3]],
      [240.5, [0, 1]],
      [241, [0, 1, 3]],
      [241.5, [0, 1, 4]],
      [242, [0, 1, 3]],
      [242.5, [0, 1]],
      [243, [0, 1, 4]],
    ].flatMap(([beat, lanes]) => lanes.map((l) => tap(l, beat))),
  });
  for (const n of shape.notes)
    if (n.lane < 2)
      assert.equal(n.limb, n.lane === 0 ? 'L' : 'LE', 'beat ' + n.beat + ' lane ' + (n.lane + 1));
  // 6.17.9: a double sea with one key fixed and the other wandering (21 13 16 15 14 15 16 13 21): the left hand
  // stays on 1, the right hand does the finding; mirrored for 4.
  const seaOf = (seq) =>
    H.analyze({
      bpm: 140,
      notes: seq.split(' ').flatMap((p, i) => [...p].map((k) => tap(+k - 1, 10 + i * 0.5))),
    }).notes;
  for (const n of seaOf('21 13 16 15 14 15 16 13 21')) assert.equal(n.limb, n.lane === 0 ? 'L' : 'R');
  for (const n of seaOf('45 46 43 42 41 42 43 46 45')) assert.equal(n.limb, n.lane === 3 ? 'R' : 'L');
  // 6.17.10: 苹果铃声 combo 1551: right knee holds 6, then 32 41 32 41 … every 107 ms: left elbow 3 + left hand
  // 2, right elbow 4 + right hand 1.
  const inter = H.analyze({
    bpm: 140,
    notes: [
      hold(5, 282, 288),
      ...Array.from({ length: 8 }, (_, i) =>
        (i % 2 ? [0, 3] : [2, 1]).map((l) => tap(l, 286 + i * 0.25)),
      ).flat(),
    ],
  });
  const shapeOf = (r) =>
    r.notes
      .filter((n) => n.beat >= 286.5)
      .map((n) => n.lane + 1 + n.limb)
      .join(' ');
  assert.equal(inter.notes.find((n) => n.lane === 5).limb, 'K');
  assert.ok(/^(2L 3LE 1R 4RE ?)+$/.test(shapeOf(inter)), shapeOf(inter));
  // 保护套 in a fast jack (18727 combo 351–353: 6, 6 保护套, 6 every 75 ms) and in a fast 1 4 1 4 run (苹果铃声
  // combo 1916, every 107 ms): taps of an interaction, split between the hands.
  const g = (lane, beat) => ({ lane, beat, end: beat + 1 / 16 });
  const jack = H.analyze({
    bpm: 200,
    notes: [tap(5, 132.25), g(5, 132.5), tap(5, 132.75), g(3, 133), tap(2, 133.25)],
  });
  const six = jack.notes.filter((n) => n.lane === 5).map((n) => n.limb);
  assert.notEqual(six[0], six[1]);
  assert.notEqual(six[1], six[2]);
  const run = H.analyze({
    bpm: 140,
    notes: [tap(0, 370.5), tap(2, 370.5), g(0, 371), g(3, 371.25), g(0, 371.5), g(3, 371.75)],
  });
  assert.equal(
    run.notes
      .filter((n) => n.beat >= 371)
      .map((n) => n.lane + 1 + n.limb)
      .join(' '),
    '1L 4R 1L 4R',
  );
  const stream = H.analyze({
    bpm: 261,
    notes: Array.from({ length: 64 }, (_, i) => tap([0, 5, 1, 4, 2, 3, 1, 4][i % 8], 100 + i * 0.25)),
  });
  assert.equal(stream.stats.LE + stream.stats.RE, 0);
  // 6.17.6: a four-key hold built up one key at a time, then four taps on the same keys (5867 Burn's opening):
  // right hand 5, left hand on the 6 tap (the right hand is holding), right elbow 6, left elbow 3 (never the
  // elbow above the hand), left hand 2; the taps go to the same four limbs.
  const burn = H.analyze({
    bpm: 200,
    notes: [
      hold(4, 0, 27),
      tap(5, 4),
      hold(5, 8, 27),
      tap(2, 12),
      hold(2, 16, 27),
      tap(1, 20),
      hold(1, 24, 27),
      tap(1, 28),
      tap(5, 28),
      tap(4, 28),
      tap(2, 28),
    ],
  });
  assert.equal(burn.notes.map((n) => n.lane + 1 + n.limb).join(' '), '5R 6L 6RE 3L 3LE 2L 2L 2L 3LE 5R 6RE');
  // 6.17.4: 6079 beats 208–221 — right hand 3, right elbow 6, then the forearm turns so the hand plays 5;
  // the belly takes 3 again, the head 4 last (3–6 is a hand–elbow pair both ways).
  const apple = H.analyze({
    bpm: 140,
    notes: [
      hold(0, 208, 223),
      hold(2, 210, 215),
      hold(1, 211, 223),
      hold(5, 212, 223),
      hold(4, 216, 223),
      hold(2, 218, 223),
      hold(3, 220, 223),
    ],
  });
  assert.equal(apple.notes.map((n) => n.lane + 1 + n.limb).join(' '), '1L 3R 2LE 6RE 5R 3B 4H');
  assert.equal(apple.stats.conflictGroups, 0);
  // 6.17.3: a knee on 3 keeps thigh and shin at their length, and the knee on its lane.
  const kneeReport = H.analyze({
      bpm: 150,
      notes: [
        hold(0, 0, 3),
        hold(4, 1, 3),
        hold(2, 2, 8),
        ...[5, 0, 4, 1, 5, 0, 4, 1, 5, 0].map((l, i) => tap(l, 4 + i * 0.25)),
      ],
    }),
    kneeView = S.create(
      { getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 },
      { report: kneeReport },
    );
  let kneeSeen = false;
  for (let t = 0; t < 3.4; t += 0.05) {
    const { limbs, body, lanes } = kneeView.pose(t);
    for (const side of [-1, 1]) {
      const leg = body.legs[side];
      assert.ok(
        Math.abs(L(leg.top, leg.knee) - S.THIGH) < 1e-9 && Math.abs(L(leg.knee, leg.foot) - S.SHIN) < 1e-9,
      );
    }
    if (limbs.knee.pressing) {
      kneeSeen = true;
      assert.ok(L(body.legs[-1].knee, lanes[2]) < 0.09, 'left knee on lane 2 at ' + t);
    }
  }
  assert.ok(kneeSeen);
  // 6.17.4: minimum-jerk easing (no speed or acceleration at either end); the forearm keeps its length and
  // turns smoothly with the hand while the elbow stays down.
  const E = S.ease,
    dE = (k) => (E(k + 1e-4) - E(k - 1e-4)) / 2e-4;
  assert.ok(Math.abs(E(0.5) - 0.5) < 1e-12 && Math.abs(dE(1e-4)) < 1e-6 && Math.abs(dE(1 - 1e-4)) < 1e-6);
  assert.ok(Math.abs((dE(2e-4) - dE(1e-4)) / 1e-4) < 0.01);
  for (const v of [view, kneeView]) {
    let before = null;
    for (let t = 0; t < 4.2; t += 1 / 60) {
      const { arms, limbs } = v.pose(t);
      for (const side of ['L', 'R']) {
        const { elbow, wrist } = arms[side];
        assert.ok(Math.abs(L(elbow, wrist) - S.FORE) < 1e-9);
        if (before && limbs[side].arm.on === 1 && before.limbs[side].arm.on === 1)
          assert.ok(L(before.arms[side].wrist, wrist) < 0.12, 'forearm jump at ' + t + ' ' + side);
      }
      before = { arms, limbs };
    }
  }
  // 6.17.6: with the forearm down, a pressing hand lands on its lane (within 3 cm along the panel).
  const N = [0, Math.sin((25 * Math.PI) / 180), -Math.cos((25 * Math.PI) / 180)];
  for (const v of [view, kneeView])
    for (let t = 0; t < 4.2; t += 1 / 30) {
      const { arms, limbs, lanes } = v.pose(t);
      for (const side of ['L', 'R']) {
        const l = limbs[side];
        if (!l.hand.press || !(l.arm.on > 0.99) || l.arm.mix) continue;
        const d = arms[side].wrist.map((x, i) => x - lanes[l.hand.press[0]][i]),
          n = d[0] * N[0] + d[1] * N[1] + d[2] * N[2];
        assert.ok(
          Math.hypot(...d.map((x, i) => x - n * N[i])) < 0.05, // (3.5 cm aside where the hands share a lane)
          'hand off its lane at ' + t + ' ' + side,
        );
      }
    }
  // 6.17.7: a lane both hands take turns on: each strikes its own side of it (让位).
  const jackView = S.create(
    { getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 },
    {
      report: H.analyze({
        bpm: 170,
        notes: [tap(3, 0), tap(3, 0.25), tap(4, 0.5), tap(0, 2), tap(3, 4), tap(3, 4.25), tap(4, 4.5)],
      }),
    },
  );
  // 6.17.11: right hand on 4 with the right elbow striking 5 beside it: the hand touches 4 a little towards
  // the elbow's side (right), and lifts higher between strikes.
  const pairReport = H.analyze(
      {
        bpm: 200,
        notes: [
          [4, 5],
          [1, 4],
          [4, 5],
          [1, 4],
          [4, 5],
          [1, 4],
        ].flatMap(([a, b], i) => [tap(a - 1, 10 + i * 0.25), tap(b - 1, 10 + i * 0.25)]),
      },
      { multi: true }, // (6.18.4: as in a 多押 chart)
    ),
    pairView = S.create(
      { getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 },
      { report: pairReport },
    ),
    r4 = pairReport.notes.find((n) => n.limb === 'R' && n.lane === 3);
  assert.ok(r4, 'right hand on 4');
  assert.ok(
    pairReport.notes.some((n) => n.limb === 'RE' && n.lane === 4),
    'right elbow on 5',
  );
  const pressAt = pairView.pose(r4.t + 0.005).limbs.R.hand,
    lane4 = pairView.pose(r4.t + 0.005).lanes[3];
  assert.equal(pressAt.press?.[0], 3);
  assert.ok(pressAt.pos[0] > lane4[0] + 0.02, 'shifted right: ' + (pressAt.pos[0] - lane4[0]).toFixed(3));
  // An elbow never reaches to the far bottom key while it can be helped (6.17.11: the upper arm is too short).
  for (const r of [pairReport, inter, shape])
    assert.ok(!r.notes.some((n) => (n.limb === 'RE' && n.lane === 2) || (n.limb === 'LE' && n.lane === 5)));
  // 6.17.12 滑键 / 散点 / 规律 / 保护套平行滑 (18727, TAPE ERROR - 41, 5867 Burn).
  const lanesOf = (r) => r.notes.map((n) => n.lane + 1 + n.limb).join(' ');
  // combo 48: 3+5, then 4 1 2 3 and 1+6 (6 a short hold): the left hand slides 4 1 2 3 6 round, the right takes 1.
  const round = H.analyze({
    bpm: 200,
    notes: [
      tap(2, 26.5),
      tap(4, 26.5),
      tap(3, 27),
      tap(0, 27.25),
      tap(1, 27.5),
      tap(2, 27.75),
      tap(0, 28),
      hold(5, 28, 28.5),
      tap(1, 28.5),
    ],
  });
  assert.equal(lanesOf(round), '3L 5R 4L 1L 2L 3L 1R 6L 2L');
  assert.ok(round.notes.filter((n) => n.reason.includes('滑键')).length >= 4);
  // combo 113: 散点 every 75 ms are 交互 (the hands take turns), not slides.
  const scatter = H.analyze({
    bpm: 200,
    notes: [5, 6, 4, 1, 3, 2, 5, 6].map((k, i) => tap(k - 1, 52 + i * 0.25)),
  });
  assert.equal(lanesOf(scatter), '5R 6L 4R 1L 3R 2L 5R 6L');
  // combo 459: 1+4, 1+4, 2+5, 3+6 quickly: both hands slide (left 1 2 3, right 4 5 6), no elbows.
  const parallel = H.analyze({
    bpm: 200,
    notes: [
      [1, 4, 174],
      [1, 4, 174.5],
      [2, 5, 174.75],
      [3, 6, 175],
    ].flatMap(([a, b, beat]) => [tap(a - 1, beat), tap(b - 1, beat)]),
  });
  assert.equal(lanesOf(parallel), '1L 4R 1L 4R 2L 5R 3L 6R');
  // TAPE ERROR - 41 combo 841: 保护套 in pairs on one key, 0.25 s apart: left two, right two — even reaching over.
  const blocks = H.analyze({
    bpm: 120,
    notes: [2, 3, 6, 5, 2, 1, 4, 5].flatMap((k, i) => [
      hold(k - 1, i, i + 0.03),
      hold(k - 1, i + 0.5, i + 0.53),
    ]),
  });
  const seq = blocks.notes.map((n) => n.limb).join('');
  assert.ok(/^(LLRR){4}$|^(RRLL){4}$/.test(seq), seq);
  assert.equal(blocks.notes.find((n) => n.lane === 5).limb, blocks.notes.find((n) => n.lane === 1).limb, seq);
  // 5867 Burn, beat 460: six 保护套 at once, then 4+5: a parallel slide 14 25 36, then off 6 up to 45.
  const sweep = H.analyze({
    bpm: 200,
    notes: [...[0, 1, 2, 3, 4, 5].map((l) => hold(l, 460, 460.25)), tap(3, 460.5), tap(4, 460.5)],
  });
  assert.ok(!sweep.notes.some((n) => n.limb === 'B' || n.limb === 'H'), lanesOf(sweep));
  assert.equal(lanesOf(sweep).split(' ').slice(0, 6).sort().join(' '), '1L 2L 3L 4R 5R 6R');
  // 3D stage: the hand stays on the panel while it slides (no lift between 4 and 1 of the round above).
  const slideView = S.create(
      { getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 },
      { report: round },
    ),
    l4 = round.notes.find((n) => n.lane === 3 && n.limb === 'L'),
    l1 = round.notes.find((n) => n.lane === 0 && n.limb === 'L' && n.t > l4.t);
  const y0 = slideView.pose(l4.t + 0.005).limbs.L.hand.pos,
    mid = slideView.pose((l4.t + l1.t) / 2).limbs.L.hand.pos,
    gap = (p) => Math.abs(p[1] - y0[1]) + Math.abs(p[2] - y0[2]) * 0; // only up/down
  // (a strike in between lifts 6 cm or more; a slide keeps within a couple of centimetres of the panel)
  assert.ok(gap(mid) < 0.15, 'still on the panel half way: ' + gap(mid).toFixed(3));
  const xs = { L: [], R: [] };
  for (let t = 0; t < 2; t += 1 / 120) {
    const { limbs } = jackView.pose(t);
    for (const side of ['L', 'R'])
      if (limbs[side].hand.press?.[0] === 3) xs[side].push(limbs[side].hand.pos[0]);
  }
  assert.ok(xs.L.length && xs.R.length, 'both hands on lane 4');
  assert.ok(Math.max(...xs.L) < Math.min(...xs.R) - 0.05, 'left hand left of the right one');
  // Simulated effort: legs count when a knee goes up, and the busier chart costs more.
  const calm = S.create(
    { getContext: () => ctx2d, clientWidth: 640, clientHeight: 360 },
    { report: H.analyze({ bpm: 120, notes: [tap(0, 0), tap(3, 2)] }) },
  );
  Promise.all([kneeView.effort(), calm.effort()]).then(([busy, quiet]) => {
    assert.ok(busy.total > 0 && busy.by.legs > 0 && busy.by.arms > 0);
    assert.ok(busy.power > quiet.power * 2, busy.power + ' ' + quiet.power);
  });
  // Phone dialogs are pop-ups (a margin all round); only the key test keeps the whole screen.
  const phone = fs.readFileSync(path.join(dist, 'css/phone.css'), 'utf8'),
    rule = phone.slice(phone.indexOf("html[data-device='phone'] dialog:not(.key-test) {")).split('}')[0];
  assert.match(rule, /margin: auto/);
  assert.doesNotMatch(rule, /height: 100dvh|border-radius: 0/);
  assert.ok(!index.includes('js/chart/hands-stage.js'));
  assert.ok(
    index.includes('id="bpmListBtn"') && index.includes('id="timingBtn"') && !index.includes('id="bpmList"'),
  );
}
