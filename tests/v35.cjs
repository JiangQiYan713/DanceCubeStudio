'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const ctx = {
  console,
  Blob,
  Response,
  DecompressionStream,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  DataView,
  URL,
  Intl,
  Date,
  crypto: require('node:crypto').webcrypto,
  setTimeout,
  clearTimeout,
};
vm.createContext(ctx);
for (const name of [
  'core',
  'project',
  'formats',
  'rhythm',
  'account-core',
  'show',
  'show-editor',
  'preview-shared',
  'show-preview',
  'account-people',
])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const C = ctx.DCCore,
  A = ctx.DCAccountCore,
  S = ctx.DCShow,
  E = ctx.DCShowEdit,
  V = ctx.DCShowPreview,
  P = ctx.DCAccountPeople,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  enc = (s) => new TextEncoder().encode(s),
  dec = (d) => new TextDecoder().decode(d);
const fixtures = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/zero-level-v35.json'), 'utf8'));
assert.deepEqual(plain(A.difficulties(fixtures[0]).map((d) => [d.slot, d.level])), [[13, 0]]);
assert.deepEqual(plain(A.difficulties(fixtures[1]).map((d) => [d.slot, d.level])), [
  [13, 14],
  [14, 0],
]);
assert.equal(A.availability(fixtures[2]), 'unlisted');
assert.equal(A.availability({ IsEnable: false, IsEnabled: true }), 'unlisted');
assert.equal(A.availability({ LevelList: [{ IsOnSale: false }] }), 'unknown');
assert.equal(
  A.mergeSelection([{ MusicID: 5085 }], [{ MusicID: 5085, Selected: false, IsEnable: false }])[0].IsEnable,
  false,
);
for (const value of [null, undefined, '', false, true, ' ']) assert.equal(C.levelValue(value), null);
assert.equal(C.levelValue('0'), 0);
for (const value of [null, undefined, '', false])
  assert.equal(A.difficulties({ LevelList: [{ MusicLevNew: 13, MusicLevel: value }] })[0].level, null);
const classic = C.validateChart({
  name: 'Dance Cube Lv.0',
  level: 0,
  bpm: 120,
  notes: [
    { id: 'tap', lane: 0, beat: 0, end: null },
    { id: 'short', lane: 1, beat: 1, end: 1.02 },
    { id: 'long', lane: 2, beat: 2, end: 2.42 },
    { id: 'fake', lane: 3, beat: 4, end: 4 },
  ],
});
assert.equal(C.fromMC(C.toMC(classic, { title: '0 fixture', artist: '' })).level, 0);
assert.equal(ctx.DCFormats.fromTXT('1-0', '', { bpm: 120, startTime: 0, level: 0 }).level, 0);
assert.equal(S.totalUnits(classic), 4, '1 tap + 0.01 sec hold (1) + 0.21 sec hold (2), fake zero');
assert.deepEqual(plain(S.readBeat('[0,617,5000]')), [0, 617, 5000]);
assert.deepEqual(plain(S.readBeat('0.1234')), [0, 617, 5000]);
const raw = '12-0\nA-0\nBC-1-2\nF-3-3\n1 R 60-4-5\n0 L 120-6\n1R60-4-5\n0L120-6\n';
let show = S.carrier({
  ...S.parseTXT(raw, { bpm: 120, beginSeconds: 1.5, slot: 103, level: 0 }),
  name: '专家秀0',
});
assert.equal(show.readOnly, false);
assert.equal(show.notes.length, 2);
assert.equal(show.shownotes.length, 5);
let slide = show.shownotes.find((n) => n.kind === 'slide');
assert.equal(slide.stack, 2);
assert.equal(slide.segments.length, 2);
assert.equal(S.totalUnits(show), 21);
assert.equal(show.showStats.slideChains, 2);
assert.deepEqual(plain(E.columns().map((t) => t.position)), [...'123654ABCDEF']);
assert.deepEqual(plain(E.columns(true).map((t) => t.position)), [...'123654123654ABCDEF']);
assert.throws(() => E.add(show, 'slide', 'A', 1, 2));
assert.throws(() => E.add(show, 'slide', '1', 1, 2, { angle: 90 }));
const again = E.add(show, 'slide', '1', 4, 5, { direction: 'R', angle: 60 });
assert.equal(
  again.chart.shownotes.filter((n) => n.kind === 'slide').length,
  2,
  'different continuation is a different chain',
);
const precise = E.add(show, 'inner', 'F', [0, 617, 5000]);
assert.deepEqual(plain(precise.chart.shownotes.find((n) => n.id === precise.id).beat), [0, 617, 5000]);
const copied = E.paste(show, E.copy(show, new Set([slide.id])), 4);
slide = copied.chart.shownotes.find((n) => n.id === slide.id);
assert.equal(slide.stack, 4);
assert.equal(
  E.remove(copied.chart, new Set([slide.id]), { one: true }).shownotes.find((n) => n.id === slide.id).stack,
  3,
);
assert(!E.remove(copied.chart, new Set([slide.id])).shownotes.some((n) => n.id === slide.id));
assert.throws(() => E.transform(show, new Set([slide.id]), { deltaColumn: -1 }));
const shifted = E.transform(show, new Set([slide.id]), { deltaBeat: 1, mirror: 'horizontal' });
assert.equal(C.beatValue(shifted.shownotes.find((n) => n.id === slide.id).beat), 5);
assert.equal(shifted.shownotes.find((n) => n.id === slide.id).segments[0].direction, 'L');
const wrapped = E.slidePath({
  position: '1',
  beat: [0, 0, 1],
  segments: [{ direction: 'R', angle: 60, end: [1, 0, 1] }],
});
assert.deepEqual(plain(wrapped.map((x) => x.position)), ['1', '4']);
const equivalent = S.normalizeShownotes([
  slide,
  {
    ...slide,
    id: 'new',
    beat: [4, 0, 4],
    segments: slide.segments.map((n) => ({ ...n, end: [C.beatValue(n.end), 0, 4] })),
  },
]);
assert.equal(equivalent.length, 1);
assert.equal(equivalent[0].stack, 8);
const huge = { ...slide, id: 'huge', stack: '999999999999999999999999' };
assert.equal(typeof S.stats({ ...show, shownotes: [huge] }).units, 'string');
assert.throws(() => S.serializeTXT({ ...show, shownotes: [huge] }), /ZIP/);
show.effects = [{ beat: [0, 0, 1], scroll: 0.5 }];
show.timings = [{ beat: 5, bpm: 240 }];
show = C.validateChart(show);
const before = S.totalUnits(show);
assert(before < 21, 'BPM segments affect hold/slide duration');
const files = S.packageEntries({ title: 'Show', artist: 'Fixture' }, [show]),
  index = JSON.parse(dec(files.find((f) => f.name === 'dc-show.json').data)),
  data = JSON.parse(dec(files.find((f) => f.name === index.charts[0].filename).data));
assert.equal(index.format, 'dc-show-package-2');
assert.equal(data.notes.length, 2);
assert(Array.isArray(data.notes[0].beat));
assert.equal(data.shownotes.find((n) => n.kind === 'slide').stack, 2);
assert.deepEqual(data.effect, [{ beat: [0, 0, 1], scroll: 0.5 }]);
let back = S.carrier(S.readPackage(files).charts[0]);
assert.equal(S.totalUnits(back), before);
assert.equal(back.level, 0);
assert.equal(back.shownotes.length, show.shownotes.length);
assert(!S.txtPack(S.manifest({ title: 'Show' }, [show])).some((f) => /-sv\.txt$/.test(f.name)));
assert(
  S.txtPack(S.manifest({ title: 'Show' }, [show]), [], { includeSV: true }).some((f) =>
    /-sv\.txt$/.test(f.name),
  ),
);
const txt = S.serializeTXT(show),
  parsed = S.carrier(S.parseTXT(txt, { bpm: 120, slot: 103, level: 0 }));
assert.equal(parsed.showStats.slideChains, 2);
assert.equal(parsed.shownotes.find((n) => n.kind === 'slide').segments.length, 2);
assert.equal(parsed.unknown.length, 0);
assert(
  txt.match(/1R60-[\d.]+-[\d.]+\n0L120-[\d.]+\n1R60-/),
  'each stacked chain has uninterrupted continuation lines',
);
const unmerged = S.serializeTXT(show, { merge: false });
assert(!unmerged.includes('12-0'));
assert(S.serializeTXT(show).includes('12A-0'));
const txtBack = S.readPackage(S.txtPack(S.manifest({ title: 'Show' }, [show]))).charts[0];
assert.equal(S.totalUnits(txtBack), before, 'TXTpack JSON retains BPM/effect and compact stack');
const down = S.downgrade(show);
assert.equal(down.mode, 'classic');
assert.equal(down.notes.length, 2);
assert(!down.shownotes);
assert.equal(S.upgrade(down).shownotes.length, show.shownotes.length);
const mcDown = C.fromMC(C.toMC(down, { title: 'Show', artist: '' }));
assert.equal(S.upgrade(mcDown).shownotes.length, show.shownotes.length);
assert.equal(S.classicProjection(S.fromCarrier(show)).chart.notes.length, 2);
const multi = C.validateChart({
  bpm: 120,
  level: 12,
  notes: [0, 1, 2].map((lane) => ({ lane, beat: 0, end: null })),
});
assert(S.hasMultiPress(multi));
assert(!S.hasMultiPress({ ...multi, notes: multi.notes.map((n) => ({ ...n, end: 0 })) }));
const engine = V.create(S.previewSource(show), 8),
  g = V.geometry(500),
  tap = engine.events.find((n) => n.position === '1');
assert(
  engine.note(tap, tap.time - engine.flight + 0.0001, g).size > 0 &&
    engine.note(tap, tap.time - engine.flight + 0.0001, g).size < g.w,
  'appearance starts small',
);
assert(
  engine.note(tap, tap.time - engine.flight + 0.02, g).size >
    engine.note(tap, tap.time - engine.flight + 0.0001, g).size,
  'appearance grows at its stationary start',
);
for (const delta of [0.15, 0.01]) assert.equal(engine.note(tap, tap.time - delta, g).size, g.w);
assert.equal(engine.note(tap, tap.time - engine.flight - 0.01, g).size, 0);
assert.equal(V.angles.A, 270);
assert.equal(V.angles.B, 210);
assert.equal(V.angles.F, -30);
assert(engine.slides.length === 2, 'render compact stacks once at identical location');
assert.deepEqual(
  plain(P.searchPlan({ query: '  Club Night 日本語  ', type: 'player', mode: 'name', page: 2 }).params),
  { keyword: 'Club Night 日本語', type: 1, page: 2, pagesize: 20 },
);
assert.equal(P.searchPlan({ query: '123', mode: 'name' }).direct, false);
assert.equal(P.searchPlan({ query: '123', mode: 'id' }).params.userId, 123);
assert.equal(P.searchPlan({ query: '123', mode: 'id', type: 'team' }).params.teamId, 123);
assert(P.privateProfile({ IsPrivate: true }));
assert(!P.privateProfile({ IsPrivate: false }));
assert(!P.publicValues({}).some(([label]) => /金币|手机|机台/.test(label)));
(async () => {
  const info = {
    ...fixtures[0],
    BPM: 120,
    BeginSeconds: 1,
    ListFile: [
      { MusicLev: 13, FileType: 1, Url: 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/zero.txt' },
    ],
  };
  const pack = await A.makePackage(info, async () => new Response('1-0\n2-1-2'));
  assert.equal(pack.charts[0].level, 0);
  const packed = await C.unzip(await pack.blob.arrayBuffer());
  assert.equal(C.fromMC(JSON.parse(dec(packed.find((f) => f.name.endsWith('.mc')).data))).level, 0);
  console.log(
    'PASS v3.5: zero-level fixtures/native+MC+TXT, availability, editable show lanes/overlap/decrement/selection/transform, rational chain grouping, unbounded compact stacks, duration/BPM units, per-difficulty JSON+shownotes+effect, contiguous TXT and SV opt-in, downgrade backup, growing heads, name/ID public search.',
  );
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
