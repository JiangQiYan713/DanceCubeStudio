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
  vm.runInContext(fs.readFileSync(distFile('hands'), 'utf8'), ctx);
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
  assert.match(limbs(r), /^0:2LE 0:5RE 1:1L 1\.5:4R 2:3L 2\.5:6R/);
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
assert.ok(index.includes('id="handsBtn"') && index.includes('js/chart/hands-view.js'));
// 致谢: its own document, linked from the about page and the menu, with the attribution 梅普露 asked for.
const thanks = fs.readFileSync(path.join(dist, 'THANKS.md'), 'utf8'),
  legal = fs.readFileSync(path.join(dist, 'LEGAL.md'), 'utf8');
assert.ok(thanks.includes('手序分析基于大枫树·枫律 V26（梅普露），由 DanceCube Studio 团队适配与修改。'));
assert.ok(thanks.includes('## 灵感与参考作品') && thanks.includes('轩糖'));
assert.ok(!legal.includes('## 灵感与参考作品') && legal.includes('(THANKS.md)'));
assert.ok(index.includes('data-page-tool="thanks"') && index.includes('id="thanksBtn"'));
assert.ok(index.includes('指南、计划、法律声明、致谢'));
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
  const sctx = { console, Math, Map, Set, Object, Array, Number, String, JSON };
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
        assert.ok(Math.abs(L(body.S[side], limbs[side].down.elbow) - S.UPPER) < 0.005, t);
    if (limbs.head.pressing)
      assert.ok(Math.abs(L(body.head, lanes[0]) - S.HEAD_R) < 0.01, 'head on lane 0 at ' + t);
  }
  assert.ok(view.pose(3.9).limbs.head.pressing);
  // Phone dialogs are pop-ups (a margin all round); only the key test keeps the whole screen.
  const phone = fs.readFileSync(path.join(dist, 'css/phone.css'), 'utf8'),
    rule = phone.slice(phone.indexOf("html[data-device='phone'] dialog:not(.key-test) {")).split('}')[0];
  assert.match(rule, /margin: auto/);
  assert.doesNotMatch(rule, /height: 100dvh|border-radius: 0/);
  assert.ok(index.includes('js/chart/hands-stage.js'));
  assert.ok(
    index.includes('id="bpmListBtn"') && index.includes('id="timingBtn"') && !index.includes('id="bpmList"'),
  );
}
