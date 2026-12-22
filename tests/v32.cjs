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
};
vm.createContext(ctx);
for (const file of ['core', 'project', 'account-core', 'local-library'])
  vm.runInContext(fs.readFileSync(distFile(file), 'utf8'), ctx);
const C = ctx.DCCore,
  P = ctx.DCProject,
  A = ctx.DCAccountCore,
  L = ctx.DCLocalLibrary,
  plain = (x) => JSON.parse(JSON.stringify(x));
for (const id of [4827, 3768]) {
  const q = A.shopQueryPlan({ songId: String(id), good: '1', tag: '限定', page: 999 });
  assert.equal(q.path, '/api/MusicData/GetGoodsInfo');
  assert.equal(q.params.musicId, id);
  assert.equal(q.kind, 'id');
  assert(!('page' in q.params));
}
assert.equal(A.shopQueryPlan({ songId: '4827' }).params.musicId, 4827);
assert.equal(A.shopQueryPlan({ songName: '4827' }).path, '/api/Goods/GetGoodsMusic');
assert.equal(A.shopQueryPlan({ songName: 'γ' }).params.pagesize, 100);
assert.equal(A.shopQueryPlan({ keyword: 'Club', page: 3 }).params.page, 3);
assert.throws(() => A.shopQueryPlan({ songId: '12.2' }));
assert.throws(() => A.shopQueryPlan({ songId: '999999999999999999999999' }));
const chart = (id, audio, bg = '') =>
  C.validateChart({
    id,
    name: id,
    filename: id + '.mc',
    bpm: 120,
    notes: [{ id: id + '-note', beat: 2, lane: 0, end: null }],
    audioName: audio,
    backgroundName: bg,
    timings: [],
    effects: [],
    rawMC: { meta: { background: bg }, note: [{ type: 1, sound: audio }] },
  });
const first = chart('one', 'shared.wav', 'cover.jpg'),
  second = chart('two', 'shared.wav', 'unique.jpg'),
  other = chart('three', 'shared.wav');
let session = P.normalize({
  format: 'dc-studio-3',
  songs: [
    {
      id: 'a',
      song: { title: 'A' },
      charts: [first, second],
      activeChartId: 'two',
      assetPrefix: '',
      chartExpanded: {},
    },
    {
      id: 'b',
      song: { title: 'B' },
      charts: [other],
      activeChartId: 'three',
      assetPrefix: 'song-b/',
      chartExpanded: {},
    },
  ],
  activeSongId: 'a',
});
const data = new Uint8Array([1, 2, 3]),
  assets = new Map([
    ['shared.wav', { data }],
    ['cover.jpg', { data }],
    ['unique.jpg', { data }],
    ['extra.txt', { data }],
    ['song-b/shared.wav', { data }],
    ['song-b/other.bin', { data }],
  ]);
const before = JSON.stringify(session),
  one = L.plan(session, assets, { songId: 'a', chartId: 'two' });
assert.equal(JSON.stringify(session), before, 'planning does not mutate live state');
assert.equal(one.whole, false);
assert.equal(one.project.charts.length, 1);
assert.equal(one.project.activeChartId, 'one');
assert.equal(one.activeChanged, true);
assert(one.assets.has('shared.wav'));
assert(one.assets.has('cover.jpg'));
assert(!one.assets.has('unique.jpg'));
assert(one.assets.has('extra.txt'), 'unknown package attachments retained conservatively');
assert.equal(one.analysisPrefixes.length, 0, 'shared decoded audio remains reusable');
assert.deepEqual(plain(one.packageIds), ['a']);
const all = L.plan(session, assets, { songId: 'a' });
assert.equal(all.project.activeSongId, 'b');
assert.equal(all.project.song.title, 'B');
assert.deepEqual([...all.assets.keys()].sort(), ['song-b/other.bin', 'song-b/shared.wav']);
assert.equal(
  all.analysisPrefixes.length,
  0,
  'same-name same-content audio referenced by another song retains its analysis',
);
const different = new Map(assets);
different.set('song-b/shared.wav', { data: new Uint8Array([4, 5, 6]) });
const remove = L.plan(session, different, { songId: 'a' });
assert.equal(remove.analysisPrefixes.length, 1, 'unshared song analysis is purged');
const inactive = L.plan(session, assets, { songId: 'b' });
assert.equal(inactive.project.activeSongId, 'a');
assert.equal(inactive.activeChanged, false);
assert(inactive.assets.has('shared.wav'));
assert(!inactive.assets.has('song-b/shared.wav'));
const last = L.plan(all.project, all.assets, { songId: 'b', chartId: 'three' });
assert.equal(last.whole, true);
assert.equal(last.project.songs.length, 1);
assert.equal(last.project.charts[0].notes.length, 0);
assert.equal(last.assets.size, 0);
assert.equal(last.project.charts[0].audioName, '');
assert.equal(last.project.charts[0].bpm, 120);
assert.doesNotThrow(() => P.normalize(last.project));
assert.throws(() => L.plan(session, assets, { songId: 'missing' }));
assert.throws(() => L.plan(session, assets, { songId: 'a', chartId: 'missing' }));
// Generate tiny disposable browser QA archives, independent from the user's songs.
(async () => {
  const wav = new Uint8Array(44 + 8000 * 2),
    v = new DataView(wav.buffer),
    str = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, wav.length - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, wav.length - 44, true);
  const files = [
    { name: 'shared.wav', data: wav },
    ...['one', 'two'].map((id) => ({
      name: id + '.mc',
      data: new TextEncoder().encode(
        JSON.stringify(
          C.toMC(chart(id, 'shared.wav'), { title: '缓存删除 QA 临时歌曲', artist: 'Disposable fixture' }),
        ),
      ),
    })),
  ];
  const blob = C.zipStore(files);
  fs.writeFileSync(
    require('node:path').join(
      process.env.DC_TEST_OUTPUT || require('node:os').tmpdir(),
      'dc-cache-delete-qa.zip',
    ),
    Buffer.from(await blob.arrayBuffer()),
  );
  console.log(
    'PASS v3.2 exact remote ID request plans, keyword pagination, chart/song removal, shared resource and analysis retention, scoped cache cleanup and last-song blank fallback.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
