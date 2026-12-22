const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const ctx = {
  console,
  crypto: require('node:crypto').webcrypto,
  Blob,
  Response,
  DecompressionStream,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  Float64Array,
  DataView,
};
vm.createContext(ctx);
for (const name of ['core', 'project', 'formats', 'rhythm', 'charting'])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const C = ctx.DCCore,
  F = ctx.DCFormats,
  P = ctx.DCProject,
  R = ctx.DCRhythm,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  enc = (t) => new TextEncoder().encode(t);
const base = C.validateChart({
  id: 'test',
  name: 'Dance Cube Lv.13',
  level: 13,
  creator: 'test',
  bpm: 120,
  timings: [
    { beat: 8, bpm: 180 },
    { beat: 24, bpm: 90 },
  ],
  offset: 237,
  audioBeat: 1,
  audioName: 'song.wav',
  backgroundName: '',
  notes: [
    { id: 'tap', lane: 0, beat: 2, end: null },
    { id: 'fake1', lane: 3, beat: 2, end: 2 },
    { id: 'fake2', lane: 4, beat: 2, end: 2 },
    { id: 'hold1', lane: 1, beat: 12, end: 16 },
    { id: 'hold2', lane: 5, beat: 12, end: 16 },
    { id: 'last', lane: 0, beat: 30.375, end: null },
  ],
  effects: [
    { beat: [0, 0, 4], scroll: 1 },
    { beat: [4, 0, 4], scroll: 0 },
    { beat: [13, 0, 4], scroll: -0.5 },
    { beat: [20, 0, 4], scroll: 2 },
  ],
});
assert.equal(C.parseBeat('[128,3,8]'), 128.375);
assert.equal(C.parseBeat('110,0,4'), 110);
assert.deepEqual(plain(C.beatParts(110)), [110, 0, 4]);
assert.throws(() => C.parseBeat('[1,1,0]'));
assert.throws(() => C.parseBeat('[1,4,4]'));
assert.throws(() => C.parseBeat('alert(1)'));
assert.deepEqual([...C.chordHighlights(base.notes)].sort(), ['fake1', 'fake2', 'hold1', 'hold2']);
assert.equal(base.notes.filter(C.isFake).length, 2);
const back = C.fromMC(C.toMC(base, { title: '测试歌曲', artist: 'Test' }));
assert.equal(back.notes.filter(C.isFake).length, 2);
assert.deepEqual(
  plain(back.notes.map((n) => [n.beat, n.lane, n.end])),
  plain(base.notes.map((n) => [n.beat, n.lane, n.end])),
);
const old = P.normalize({
  format: 'dc-studio-2',
  song: { title: 'Old' },
  charts: [base],
  activeChartId: base.id,
  settings: { zoom: 200 },
  view: { position: 4 },
  savedAt: 10,
});
assert.equal(old.settings.zoom, 100);
assert.equal(old.songs.length, 1);
const second = {
  id: 'song2',
  song: { title: 'New' },
  charts: [C.validateChart({ ...plain(base), id: 'other' })],
  activeChartId: 'other',
  view: { position: 8 },
  assetPrefix: 'two/',
  expanded: false,
  chartExpanded: {},
};
old.songs.push(second);
old.song.title = 'Edited Old';
P.sync(old);
P.activate(old, 'song2');
assert.equal(old.song.title, 'New');
P.activate(old, old.songs[0].id);
assert.equal(old.song.title, 'Edited Old');
assert.equal(P.normalize(old).songs.length, 2);
assert.equal(P.timestamp(new Date('2026-10-30T09:02:23Z')), '20261030170223');
const pack = F.txtPack({ title: '测试歌曲', artist: 'Test' }, [base], { merge: true });
assert(pack.files.some((f) => f.name === '测试歌曲-13.txt'));
assert(pack.files.some((f) => f.name === '测试歌曲-13-sv.txt'));
const txt = F.toTXT(base);
assert(txt.normal.includes('54-0.00-0.00'), 'fakes merge independently of tap');
assert(txt.sv.startsWith('-'), 'SV before first note keeps negative relative position');
const read = F.readTXTpack(pack.files).charts[0];
for (let i = 0; i < base.notes.length; i++)
  assert(
    Math.abs(C.beatToTime(read, read.notes[i].beat) - C.beatToTime(base, base.notes[i].beat)) <=
      (0.005 * 60) / base.bpm + 1e-7,
    'TXT quantization bounded at half of .01 baseline beats',
  );
assert.equal(read.notes.filter(C.isFake).length, 2);
assert.equal(read.timings.length, 2);
const unmerged = F.toTXT(base, { merge: false });
assert(!unmerged.normal.includes('54-'));
const manual = F.fromTXT(unmerged.normal, unmerged.sv, {
  bpm: 120,
  startTime: 1,
  name: 'manual',
  merge: false,
});
assert.equal(manual.txtMerge, false);
assert.equal(C.fromMC(C.toMC(manual, { title: 'No media' })).txtMerge, false);
assert.equal(
  C.fromMC(C.toMC(manual, { title: 'No media' })).offset,
  -1000,
  'TXT Offset survives native ZIP with no audio',
);
assert.throws(() => F.fromTXT('1-0', '', {}));
assert.throws(() => F.parseTXT('11-0'));
assert.equal(F.parseSV('-1.00,-0.5')[0].scroll, -0.5);
// Compare generated TXT with the actual provided MC2TXT script for the real source charts.
const script = fs.readFileSync(path.join(__dirname, 'fixtures/mc2txt-reference.js'), 'utf8'),
  elements = new Map();
function element(id) {
  if (!elements.has(id))
    elements.set(id, {
      value: '',
      checked: true,
      files: [],
      handlers: {},
      addEventListener(type, fn) {
        this.handlers[type] = fn;
      },
    });
  return elements.get(id);
}
const oracle = {
  console,
  document: { getElementById: element },
  alert: () => {},
  FileReader: class {
    readAsText(f) {
      this.onload({ target: { result: JSON.stringify(f.mc) } });
    }
  },
  Blob,
  URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
};
vm.createContext(oracle);
vm.runInContext(script, oracle);
const sources = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../dist/assets/default-charts.json'), 'utf8'),
);
for (const source of sources) {
  element('fileInput').files = [{ name: source.filename, mc: source.mc }];
  element('convertBtn').handlers.click();
  const ours = F.toTXT(C.fromMC(source.mc, source.filename), { merge: true });
  assert.deepEqual(
    ours.normal.split('\n').sort(),
    element('output').value.split('\n').sort(),
    'TXT note output equals provided converter',
  );
  assert.deepEqual(
    ours.sv.split('\n').sort(),
    element('outputSV').value.split('\n').sort(),
    'TXT SV output equals provided converter',
  );
}
const items = base.notes.map((n) => ({
    n,
    time: C.beatToTime(base, n.beat),
    end: n.end === null ? null : C.beatToTime(base, n.end),
  })),
  nodes = C.scrollNodes(base);
for (const i of items) {
  i.scroll = C.scrollIntegral(nodes, 0, i.time);
  i.endScroll = i.end === null ? null : C.scrollIntegral(nodes, 0, i.end);
}
const index = new R.PreviewIndex(items, nodes, 3);
assert.equal(index.summary(100).count, 4, 'fake notes excluded from Combo');
(async () => {
  await index.preload(
    0,
    25,
    async () => {},
    () => {},
  );
  for (let t = 0; t < 25; t += 0.03) {
    const scroll = C.scrollIntegral(nodes, 0, t),
      expected = items.filter((i) => {
        const active = i.end !== null && !C.isFake(i.n) && t >= i.time && t <= i.end,
          p = 1 - 3 * (i.scroll - scroll);
        return !(i.time - t < -0.17 && !active) && !(p < 0 || (p > 1.18 && !active));
      }),
      got = new Set(index.query(t).map((i) => i.n.id));
    for (const i of expected)
      assert(got.has(i.n.id), 'preload preserves notes across negative/zero scroll and long holds');
  }
  const ch = C.validateChart({
      ...plain(base),
      bpm: 120,
      offset: 0,
      audioBeat: 0,
      timings: [],
      effects: [],
      notes: [],
    }),
    duration = 30,
    hop = 0.01,
    frames = Array.from({ length: duration / hop }, (_, i) => ({
      db: -12,
      rms: 0.2,
      flux: i % 25 === 0 ? 1 : 0,
      onset: i % 25 === 0 ? 1 : 0,
      bands: Array(24).fill(0.1),
    })),
    onsetTimes = Array.from({ length: duration * 4 }, (_, i) => ({ time: i * 0.25, strength: 0.9 })),
    analysis = {
      duration,
      hop,
      sampleRate: 44100,
      windowSize: 0,
      bandCenters: Array.from({ length: 24 }, (_, i) => 30 * 1.3 ** i),
      frames,
      onsetTimes,
      sections: [{ start: 0, end: 30, kind: 'chorus' }],
      rmsMean: 0.2,
    };
  analysis.gridOnsets = R.gridOnsets(ch, analysis, { sensitivity: 60 });
  assert(analysis.gridOnsets.length > 50);
  assert(analysis.gridOnsets.every((e) => [1, 2, 4, 8, 16, 32].includes(e.division)));
  const profiles = C.learn(sources.map((x) => C.fromMC(x.mc)));
  for (const level of [3, 13, 17, 100]) {
    const plan = C.generatePlan(ch, analysis, profiles, {
      level,
      seed: 42,
      useEffects: false,
      weights: { 双押海: 50, 交互: 30, 纵连: 30, 锁手: 20, 滑键: 25 },
    });
    assert(plan.notes.length > 0);
    C.validateChart({ ...plain(ch), level, notes: plan.notes });
    for (let t = 0; t < duration; t += 0.025) {
      const active = plan.notes.filter(
        // A hold may end in the moment the next note starts.
        (n) =>
          C.beatToTime(ch, n.beat) <= t &&
          (n.end === null ? C.beatToTime(ch, n.beat) >= t : C.beatToTime(ch, n.end) > t + 1e-6),
      );
      assert(active.length <= 2, 'at most two active lanes unless multi is explicit');
      if (level < 100)
        assert(
          plan.notes.filter((n) => C.beatToTime(ch, n.beat) > t - 1 && C.beatToTime(ch, n.beat) <= t)
            .length <= plan.policy.maxPerSecond,
          'sliding density budget',
        );
    }
  }
  const zip = C.zipStore(pack.files),
    unzipped = await C.unzip(await zip.arrayBuffer());
  assert.equal(unzipped.length, pack.files.length);
  console.log(
    'PASS v3: rational beats; fake grouping/Combo/MC; multi-song migration; real MC2TXT equivalence; TXTpack fake/BPM/Offset roundtrip; preloaded reversed scroll; frequency/grid candidates; two-hand and density limits.',
  );
  // Small browser fixtures; same media name with different bytes tests song isolation.
  const wav = (hz) => {
    const sr = 8000,
      count = sr * 4,
      a = new Uint8Array(44 + count * 2),
      v = new DataView(a.buffer),
      str = (o, s) => [...s].forEach((c, i) => (a[o + i] = c.charCodeAt(0)));
    str(0, 'RIFF');
    v.setUint32(4, a.length - 8, true);
    str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    str(36, 'data');
    v.setUint32(40, count * 2, true);
    for (let i = 0; i < count; i++)
      v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * hz * i) / sr) * 7000, true);
    return a;
  };
  for (const [title, hz] of [
    ['V3 测试曲 A', 220],
    ['V3 测试曲 B', 440],
  ]) {
    const fixture = C.validateChart({
      ...plain(ch),
      level: 13,
      notes: plain(base.notes),
      audioName: 'song.wav',
      offset: -200,
      timings: [{ beat: 8, bpm: 180 }],
    });
    const files = [
      { name: 'chart.mc', data: enc(JSON.stringify(C.toMC(fixture, { title, artist: 'QA' }))) },
      { name: 'song.wav', data: wav(hz) },
    ];
    fs.writeFileSync(
      require('node:path').join(process.env.DC_TEST_OUTPUT || require('node:os').tmpdir(), '') +
        '/' +
        (hz === 220 ? 'dc-v3-test-a.zip' : 'dc-v3-test-b.mcz'),
      Buffer.from(await C.zipStore(files).arrayBuffer()),
    );
  }
  fs.writeFileSync(
    require('node:path').join(
      process.env.DC_TEST_OUTPUT || require('node:os').tmpdir(),
      'dc-v3-test-txtpack.zip',
    ),
    Buffer.from(await zip.arrayBuffer()),
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
