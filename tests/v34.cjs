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
  'account-profile',
  'account-resources',
  'show',
  'preview-shared',
  'show-preview',
])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const C = ctx.DCCore,
  A = ctx.DCAccountCore,
  S = ctx.DCShow,
  V = ctx.DCShowPreview,
  P = ctx.DCAccountProfile,
  R = ctx.DCAccountResources,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  encode = (s) => new TextEncoder().encode(s);
assert.equal(A.shopQueryPlan({ songId: '3768' }).params.musicId, 3768);
assert.equal(A.shopQueryPlan({ songName: '12345' }).kind, 'catalogue');
assert.equal(A.shopQueryPlan({ songName: 'Club Night 日本語' }).params.keyword, '');
assert.equal(A.shopQueryPlan({ songName: 'acht' }).params.keyword, 'acht');
assert.equal(A.shopQueryPlan({ creatorId: '441085' }).creatorId, 441085);
assert.equal(A.shopQueryPlan({}).params.orderby, '1');
assert.equal(A.shopQueryPlan({}).params.ordertype, '2');
assert.throws(() => A.shopQueryPlan({ creatorId: 'abc' }));
assert.throws(() => A.shopQueryPlan({ songId: '-2' }));
assert(
  A.shopMatches(
    { GoodsName: 'Club Night 日本語', OwnerID: 441085 },
    { songName: 'club night 日本語', creatorId: 441085 },
  ),
);
assert(!A.shopMatches({ MusicID: 441085, GoodsName: 'other', OwnerID: 7 }, { creatorId: 441085 }));
const snapshot = {
  UserID: 1,
  TeamID: 2,
  TeamName: 'Fixture',
  LvRatio: 123,
  WinTimes: 45,
  RankNation: 67,
  MusicScore: 890,
  ComboPercent: 1234,
  Level: 99,
  MusicSpeed: 8000,
};
const values = P.profileValues(
  snapshot,
  { Gold: 11, StarCoin: 12 },
  { QuanMinLevels: { Current: { LevelPoint: 13 } } },
);
assert.equal(values.length, 9);
assert(!values.some((x) => /等级|机台流速/.test(x.label)));
assert.equal(values.find((x) => x.label === '全连率').value, '12.34%');
assert.equal(values.find((x) => x.label.includes('排名')).value, '67');
assert.equal(P.badgeIndex(4, true), 5);
assert.equal(P.badgeIndex(4, false), 4);
assert.equal(P.historyPoints([{ LvRatio: 2 }, { LvRatio: '3' }, { LvRatio: 'bad' }]).length, 2);
assert.equal(P.settingPlan({}, 13, 8).params.value, 8000);
assert.equal(P.settingPlan({}, 'MusicSpeed', 8).method, 'PUT');
const legacy = {
  StrictMode: 0,
  JudgeTip: true,
  MirrorModeVal: 0,
  ResultPush: 1,
  ResultPushPic1: 0,
  ResultPushPic2: 1,
  ResultPushPic3: 0,
  OffsetAutoAdjust: false,
  PrivacyLevel: 2,
  Brightness: 3,
  TipsType: 0,
};
const legacyPlan = P.settingPlan(legacy, 'Brightness', 5);
assert.equal(legacyPlan.method, 'PUT');
assert.equal(legacyPlan.params.Brightness, 5);
assert.equal(legacyPlan.params.resultPushPic2, 1);
assert.throws(() => P.settingPlan({}, 'Brightness', 3));
for (const [type, group, label] of [
  [23, 'characters', '角色'],
  [13, 'props', '奖励歌曲'],
  [9, 'props', '隐藏歌曲'],
  [6, 'skins', '光标'],
  [8, 'personal', '头像框'],
  [12, 'personal', '称号'],
])
  assert.deepEqual(plain(R.classify({ ResourceType: type }, 'main')), { group, label });
assert.equal(R.classify({ PieceType: 2 }, 'pieces').label, '角色碎片');
assert.equal(R.classify({}, 'suits').group, 'suits');
assert.equal(R.extension(encode('GIF89a'), 'https://x.invalid/a.png'), 'gif');
const goods = { MusicID: 17, GoodsID: 3, GoodsName: 'Custom', OwnerID: 10, OwnerName: 'Creator' },
  score = { MusicID: 17, MusicName: 'Official', Score: 999 };
const conflict = A.recordMetadata(score, goods);
assert.equal(conflict.item.MusicName, 'Official');
assert.equal(conflict.item.Score, 999);
assert.notEqual(conflict.item.__source, 'custom');
assert.notEqual(A.recordMetadata({ ...score, MusicName: 'Custom' }, goods).item.__source, 'custom');
assert.equal(A.recordMetadata({ ...score, MusicName: 'Custom', OwnerID: 10 }, goods).item.__source, 'custom');
assert.notEqual(A.recordMetadata(score, null).item.__source, 'custom');
const raw = '1-0\nA-0\n2-1-2\nB-1-2\n3-3-3\n4R0-4-5\n0R60-6\n0L60-7\n';
const source = S.parseTXT(raw, { bpm: 120, beginSeconds: 2, slot: 105, level: 17 }),
  engine = V.create(source, 8),
  g = V.geometry(500);
assert(g.inner / g.R > 0.34 && g.inner / g.R < 0.38);
const outer = engine.events.find((x) => x.position === '1'),
  inner = engine.events.find((x) => x.position === 'A'),
  outerMid = engine.note(outer, outer.time - engine.flight / 2, g),
  innerMid = engine.note(inner, inner.time - engine.flight / 2, g);
assert(Math.abs(outerMid.radius - g.R / 2) < 1e-7);
assert(Math.abs(engine.note(inner, inner.time, g).radius - g.inner) < 1e-7);
assert(innerMid.radius > engine.note(inner, inner.time, g).radius);
assert.equal(outer.multi, true);
assert.equal(engine.heads.length, 4, 'fake excluded from hit count; slides never counted as official Combo');
assert.equal(engine.hitCount(2), 2);
const slide = engine.slides.find((s) => s.event.segmentIndex === 1),
  shape = V.slidePolygon(engine, slide, (slide.time + slide.end) / 2, g);
assert(shape.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
assert.equal(engine.frameAngle((slide.time + slide.end) / 2), 30);
assert.equal(engine.frameAngle(0), 0);
assert.equal(engine.frameAngle(999), 0);
const stop = V.create(
  {
    ...source,
    effects: [
      { beat: [0, 0, 1], scroll: 0 },
      { beat: [2, 0, 1], scroll: -1 },
      { beat: [4, 0, 1], scroll: 1 },
    ],
  },
  7,
);
for (const time of [0, 1, 2, 3, 4])
  for (const item of stop.events) {
    const n = stop.note(item, time, g);
    assert(Number.isFinite(n.x) && Number.isFinite(n.y));
  }
const carrier = S.carrier({ ...source, audioName: 'song.ogg', name: '传奇秀17' });
assert.equal(carrier.mode, 'show');
assert.equal(carrier.readOnly, false);
assert.equal(carrier.notes.length, 3);
assert.equal(carrier.originalTXT, raw);
assert.equal(S.fromCarrier(carrier).audioName, 'song.ogg');
assert.equal(
  S.fromCarrier(S.carrier({ ...source, level: null })).level,
  null,
  'unknown source grades must survive native roundtrip',
);
ctx.C = C;
const app = fs.readFileSync(path.join(__dirname, '../dist/app/transfer.js'), 'utf8');
for (const [start, end] of [
  ['function songEntries(', 'function exportModal('],
  ['async function bundleFromFiles(', 'async function handleImports('],
])
  vm.runInContext(app.slice(app.indexOf(start), app.indexOf(end)), ctx);
ctx.text = (d) => new TextDecoder().decode(d);
ctx.songAssets = (item) => item.testAssets || [];
(async () => {
  const plan = A.shopQueryPlan({ creatorId: '10' }),
    calls = [];
  const catalog = new A.CatalogueSearch(
    async (params) => {
      calls.push(params);
      return params.page === 1
        ? {
            List: [
              { MusicID: 1, OwnerID: 10 },
              { MusicID: 2, OwnerID: 20 },
            ],
            RecordCount: 3,
          }
        : { List: [{ MusicID: 3, OwnerID: 10 }], RecordCount: 3 };
    },
    { maxPages: 1 },
  );
  let result = await catalog.search(plan);
  assert.equal(result.complete, false);
  assert.equal(result.items.length, 1);
  result = await catalog.search(plan);
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 2);
  assert.deepEqual(
    calls.map((x) => x.page),
    [1, 2],
  );
  assert(calls.every((x) => x.keyword === ''));
  const base = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/fixture/',
    info = {
      MusicID: 1,
      GoodsID: 2,
      GoodsName: 'Native',
      OwnerName: 'Fixture',
      BPM: 120,
      BeginSeconds: 2,
      LevelList: [{ MusicLevNew: 13, MusicLevel: 15 }],
      ListFile: [
        { MusicLev: 13, FileType: 1, Url: base + 'chart.txt' },
        { MusicLev: 13, FileType: 2, Url: base + 'audio.ogg' },
        { MusicLev: 13, FileType: 3, Url: base + 'cover.jpg' },
      ],
    };
  const partial = await A.makePackage(info, async (url) => {
    if (url.endsWith('.txt')) return new Response('1-0\n2-1-2');
    throw TypeError('Failed to fetch');
  });
  assert.equal(partial.charts[0].notes.length, 2);
  assert.equal(partial.charts[0].audioName, '');
  assert.equal(partial.warnings.length, 2);
  await assert.rejects(
    () =>
      A.makePackage(info, async () => {
        throw TypeError('Failed to fetch');
      }),
    /TXT.*网络/,
  );
  const packedReader = await A.remoteFile({ Url: base + 'x' }, async () => ({ data: encode('abc') }));
  assert.equal(packedReader.data.length, 3);
  const classic = C.validateChart({
      id: 'classic',
      name: 'Classic',
      filename: 'classic.mc',
      bpm: 120,
      notes: [{ id: 'one', beat: 0, lane: 0, end: null }],
    }),
    item = {
      song: { title: 'Native', artist: 'Fixture', extra: 'kept' },
      charts: [classic, carrier],
      testAssets: [['song.ogg', { data: encode('audio') }]],
    };
  const nativeFiles = ctx.songEntries(item),
    bundles = await ctx.bundleFromFiles(nativeFiles, 'Native');
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].charts.length, 2);
  assert(bundles[0].charts.some((c) => c.mode === 'show'));
  const txtFiles = [
    ...ctx.DCFormats.txtPack(item.song, [classic]).files,
    ...S.txtPack(S.manifest(item.song, [carrier]), nativeFiles),
  ];
  const txtBack = await ctx.bundleFromFiles(txtFiles, 'Native');
  assert.equal(txtBack.length, 1);
  assert.equal(txtBack[0].charts.length, 2);
  const projected = ctx.songEntries(item, item.charts, '', 'mcz');
  assert(!projected.some((f) => f.name === 'dc-show.json'));
  assert.equal(projected.filter((f) => f.name.endsWith('.mc')).length, 2);
  const mc = JSON.parse(new TextDecoder().decode(projected.filter((f) => f.name.endsWith('.mc'))[1].data));
  assert(mc.extra.dc_show_v2);
  const onlyShow = { ...item, charts: [carrier] },
    library = [
      ...ctx.songEntries(onlyShow, onlyShow.charts, 'a/'),
      {
        name: 'dc-library.json',
        data: encode(JSON.stringify({ format: 'dc-library-1', songs: [{ folder: 'a/', song: item.song }] })),
      },
    ];
  assert.equal((await ctx.bundleFromFiles(library, 'Library'))[0].charts[0].mode, 'show');
  console.log(
    'PASS v3.4 official profile/settings fields, explicit searches/partial catalogue, shared-ID conservatism, classified original images, resource failure isolation, show geometry/SV/rotation/editable state and mixed ZIP/TXT/MCZ/library roundtrip.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
