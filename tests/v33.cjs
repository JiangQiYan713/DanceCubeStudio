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
  AbortController,
};
vm.createContext(ctx);
for (const name of ['core', 'project', 'formats', 'account-core', 'show'])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const A = ctx.DCAccountCore,
  S = ctx.DCShow,
  C = ctx.DCCore,
  plain = (x) => JSON.parse(JSON.stringify(x));
const levels = {
  LevelList: [
    { MusicLev: -1, MusicLevNew: 11, MusicLevel: -1 },
    { MusicLev: 1, MusicLevNew: 14, MusicLevel: 14 },
    { MusicLev: 2, MusicLevNew: 15, MusicLevel: 17 },
    { MusicLev: -1, MusicLevNew: 105, MusicLevel: 16 },
  ],
};
assert.deepEqual(plain(A.difficulties(levels).map((d) => d.text)), ['大师14', '传奇17', '传奇秀16']);
assert.deepEqual(plain(A.levels(levels)), [14, 17, 16]);
assert.equal(
  A.difficulties({ LevelList: [{ MusicLevNew: 15 }] })[0].level,
  null,
  'missing actual grade must not be replaced by a slot',
);
assert.equal(A.shopQueryPlan({ keyword: 'acht' }).params.hasShow, false);
assert.equal(A.shopQueryPlan({ keyword: 'acht', show: 'show' }).params.hasShow, true);
assert.equal(A.cursorSpeed(15), 1.5);
assert.equal(
  A.priceText({ PriceSale: 50, AccountItemTypeText: '金币', ExpireUnitTypeText: '1天' }),
  '50金币/天',
);
assert.equal(A.durationText({ __duration: 236 }), '3:56');
const preserved = A.mergeMetadata(
  { Score: 999, ExpireTime: '2027-01-01', Selected: true },
  { Score: 0, ExpireTime: null, Selected: false, LevelList: levels.LevelList },
);
assert.equal(preserved.Score, 999);
assert.equal(preserved.ExpireTime, '2027-01-01');
assert.equal(preserved.Selected, true);
const base = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/test/',
  info = {
    MusicID: 1,
    GoodsName: 'fixture',
    BPM: 150,
    BeginSeconds: 1.19,
    ...levels,
    ListFile: [
      { MusicLev: 15, FileType: 1, Url: base + 'classic.txt' },
      { MusicLev: 105, FileType: 1, Url: base + 'show.txt' },
      { MusicLev: 105, FileType: 3, Url: base + 'cover.jpg' },
      { MusicLev: 105, FileType: 4, Url: base + 'title.png' },
    ],
  };
assert.equal(A.mediaInfo({ ...info, PicPath: base + 'thumb.jpg' }).cover, base + 'cover.jpg');
assert.equal(A.mediaInfo(info).title, base + 'title.png');
assert.equal(A.packageSupport(info).classic.length, 1);
assert.equal(
  A.packageSupport({ ...info, ListFile: info.ListFile.slice(1) }).reason.includes('统一加载'),
  true,
);
const raw =
  '4R0-1-3\r\n0R60-3.75\r\n0L60-4.5\r\nCB-25\r\nCD-47-48\r\n12-50-51\r\nF-53-53\r\nfuture-extension:keep\r\n';
const show = S.parseTXT(raw, { bpm: 150, beginSeconds: 1.19, slot: 105, level: 16 });
assert.equal(show.rawTXT, raw);
assert.deepEqual(plain(S.parseTXT('A-0.1234').events[0].beat), [0, 617, 5000]);
assert.equal(show.events[1].chainId, show.events[0].id);
assert.deepEqual(plain(show.events[1].beat), [3, 0, 1]);
assert.equal(show.events[2].rotationBefore, 60);
assert.equal(show.events[2].direction, 'L');
assert.equal(show.events[3].positions.join(''), 'CB');
assert.equal(S.stats(show).inner, 5);
assert.equal(S.stats(show).unknown, 1);
const projection = S.classicProjection(show);
assert.equal(projection.chart.notes.length, 2);
assert.equal(projection.chart.offset, -1190);
assert.equal(projection.omitted, 7);
assert(projection.chart.rawMC.extra.dc_show_v2.originalTXT === raw);
assert.equal(S.parseTXT('0R30-1').events[0].kind, 'unknown');
const shifted = S.classicProjection({ ...show, effects: [{ beat: [-2, 0, 1], scroll: 0.5 }] });
assert.equal(C.beatToTime(shifted.chart, shifted.chart.notes[0].beat), 1.19 + (50 * 60) / 150);
assert.equal(C.beatValue(shifted.chart.effects[0].beat), 0);

(async () => {
  let now = 0,
    calls = 0;
  const started = [],
    waits = [];
  const queue = new A.DetailQueue(
    async (id) => {
      started.push(now);
      calls++;
      return { id };
    },
    {
      interval: 400,
      ttl: 1000,
      now: () => now,
      wait: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    },
  );
  const values = await Promise.all([queue.get(1), queue.get(1), queue.get(2)]);
  assert.equal(calls, 2);
  assert.deepEqual(started, [0, 400]);
  assert.equal(values[0], values[1]);
  await queue.get(1);
  assert.equal(calls, 2);
  now = 1500;
  await queue.get(1);
  assert.equal(calls, 3);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(queue.get(3, { signal: abort.signal }));
  assert.equal(calls, 3);
  queue.clear();
  await queue.get(1);
  assert.equal(calls, 4);
  let release;
  const dedup = new A.DetailQueue(() => new Promise((r) => (release = r)), { wait: async () => {} });
  const old = dedup.get(1);
  await new Promise((r) => setTimeout(r, 0));
  dedup.clear();
  release({ stale: true });
  await assert.rejects(old);
  assert.equal(dedup.cache.size, 0, 'late private data cannot return after logout');
  const result = await A.makePackage(
    { ...info, ListFile: [info.ListFile[0]] },
    async () => new Response('1-0\n2-1-2'),
  );
  assert.equal(result.charts[0].level, 17);
  assert.equal(result.charts[0].tier, 4);
  const classicFiles = await C.unzip(await result.blob.arrayBuffer()),
    mc = JSON.parse(new TextDecoder().decode(classicFiles.find((f) => /\.mc$/.test(f.name)).data));
  assert.equal(mc.extra.dc_online.slot, 15);
  assert.equal(mc.extra.dc_online.level, 17);
  const resources = new Map([
    ['show.txt', raw],
    ['cover.jpg', 'image'],
    ['title.png', 'png'],
  ]);
  const pack = await S.makePackage(
    { ...info, ListFile: info.ListFile.slice(1) },
    async (url) => new Response(resources.get(url.slice(base.length))),
  );
  assert.equal(pack.manifest.charts[0].rawTXT, raw);
  const files = await C.unzip(await pack.blob.arrayBuffer()),
    again = S.readPackage(files);
  assert.equal(S.eventsOf(again.charts[0]).filter((e) => e.kind !== 'unknown').length, 10);
  assert.equal(again.charts[0].originalTXT, raw);
  const txt = S.txtPack(again);
  assert.equal(S.carrier(S.readPackage(txt).charts[0]).showStats.inner, 5);
  assert(txt.some((f) => f.name === 'dc-show.json'));
  assert(!txt.some((f) => f.name.endsWith('.jpg')));
  const realPath = process.env.DC_SHOW_QA_FILE;
  if (realPath) {
    const real = S.parseTXT(fs.readFileSync(realPath, 'utf8'), {
        bpm: 150,
        beginSeconds: 1.19,
        slot: 105,
        level: 17,
      }),
      n = S.stats(real);
    assert.equal(n.unknown, 0);
    assert(n.slides > 10 && n.inner > 100);
    console.log('Real public show grammar:', n);
  }
  console.log(
    'PASS v3.3 actual level vs slot, show filter, media/price units, serial request dedup/TTL/cancellation, show chains/inner holds/raw retention, native/TXT roundtrip and explicit classic projection.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
