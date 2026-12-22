'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { console, TextEncoder, TextDecoder, Response, Blob, URL, setTimeout };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'settings-core', 'project', 'formats', 'account-core', 'show', 'online-package'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
const C = x.DCCore,
  P = x.DCProject;
(async () => {
  const base = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/fixture/',
    info = {
      MusicID: 10,
      GoodsName: 'Mixed',
      OwnerName: 'Author',
      BPM: 120,
      BeginSeconds: 1,
      LevelList: [
        { MusicLevNew: 11, MusicLevel: 0 },
        { MusicLevNew: 105, MusicLevel: 17 },
      ],
      ListFile: [
        { MusicLev: 11, FileType: 1, Url: base + 'classic.txt' },
        { MusicLev: 105, FileType: 1, Url: base + 'show.txt' },
        { MusicLev: 0, FileType: 2, Url: base + 'audio.ogg' },
        { MusicLev: 0, FileType: 3, Url: base + 'art.jpg' },
      ],
    },
    calls = [],
    progress = [];
  const result = await x.DCOnlinePackage.make(
    info,
    async (url) => {
      calls.push(url);
      return new Response(
        url.endsWith('show.txt') ? 'A-0\n4R60-1-2\n' : url.endsWith('classic.txt') ? '1-0\n2-1-2\n' : 'MEDIA',
      );
    },
    (p) => progress.push(p),
  );
  assert.equal(result.charts.length, 2);
  assert.equal(calls.filter((s) => s.endsWith('audio.ogg')).length, 1);
  assert.equal(calls.filter((s) => s.endsWith('art.jpg')).length, 1);
  assert(progress.every((p, i) => p >= 0 && p <= 1 && (!i || p >= progress[i - 1])));
  const files = await C.unzip(await result.blob.arrayBuffer()),
    show = x.DCShow.readPackage(files);
  assert(files.some((f) => f.name.endsWith('.mc')));
  assert.equal(show.charts.length, 1);
  const showChart = x.DCShow.carrier(show.charts[0]);
  assert(files.some((f) => f.name === showChart.audioName));
  assert.equal(files.filter((f) => f.name.endsWith('.ogg')).length, 1, 'one copy of shared audio');
  assert.equal(files.filter((f) => f.name.endsWith('.jpg')).length, 1, 'one copy of shared art');
  assert.equal(result.song.title, 'Mixed');
  const a = C.validateChart({
      id: 'a',
      filename: 'a.mc',
      bpm: 120,
      notes: [{ lane: 0, beat: 0, end: null }],
      audioName: 'same.ogg',
      backgroundName: 'art.jpg',
    }),
    b = x.DCShow.upgrade(
      C.validateChart({
        id: 'b',
        filename: 'b.mc',
        bpm: 120,
        notes: [],
        audioName: 'same.ogg',
        backgroundName: 'art.jpg',
      }),
    ),
    session = P.normalize({
      format: 'dc-studio-3',
      songs: [
        { id: 'one', song: { title: 'Song' }, charts: [a], activeChartId: 'a', assetPrefix: 'song-one/' },
        { id: 'two', song: { title: 'Song' }, charts: [b], activeChartId: 'b', assetPrefix: '' },
      ],
      activeSongId: 'one',
    }),
    assets = new Map([
      ['song-one/same.ogg', { data: new Uint8Array([1]) }],
      ['song-one/art.jpg', { data: new Uint8Array([2]) }],
      ['same.ogg', { data: new Uint8Array([3]) }],
      ['art.jpg', { data: new Uint8Array([4]) }],
    ]),
    before = JSON.stringify(session),
    merged = P.mergeSongs(session, assets, 'one', 'two');
  assert.equal(JSON.stringify(session), before);
  assert.equal(assets.size, 4);
  assert.equal(merged.project.songs.length, 1);
  assert.equal(merged.project.charts.length, 2);
  assert.equal(merged.project.charts.filter((c) => c.mode === 'show').length, 1);
  assert.equal(merged.assets.get('song-one/same.ogg').data[0], 1);
  const moved = merged.project.charts.find((c) => c.mode === 'show');
  assert.equal(merged.assets.get('song-one/' + moved.audioName).data[0], 3);
  assert(!merged.assets.has('same.ogg'));
  assert.throws(() => P.mergeSongs(session, assets, 'one', 'one'));
  console.log(
    'PASS mixed classic/show native package, one resource request/copy, monotone progress, full show retention and nonmutating local group merge with colliding asset names.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
