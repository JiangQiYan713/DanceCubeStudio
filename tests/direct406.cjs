'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  x = { console, URL, Response, Blob, TextEncoder, TextDecoder };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'settings-core', 'project', 'formats', 'account-core', 'show', 'online-package'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
(async () => {
  const A = x.DCAccountCore,
    info = {
      MusicID: 18023,
      BPM: 120,
      BeginSeconds: 0,
      IsEnabled: false,
      LevelList: [{ MusicLevNew: 11, MusicLevel: 1 }],
      ListFile: [
        { MusicLev: 11, FileType: 1, Url: 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/test.txt' },
      ],
    };
  assert(!A.isGoods(info));
  const candidate = A.directPackage(info, 18023);
  assert(candidate.__directLoad);
  assert.equal(A.availability(candidate), 'unlisted');
  assert.equal(A.directPackage(info, 18024), null);
  assert.equal(A.directPackage({ ...info, MusicID: 0 }, 18023), null);
  assert.equal(A.directPackage({ ...info, ListFile: [] }, 18023), null);
  assert.equal(A.directPackage({ ...info, BPM: 0 }, 18023), null);
  assert.equal(A.directPackage({ ...info, BeginSeconds: null }, 18023), null);
  assert.equal(
    A.directPackage(
      { ...info, ListFile: [{ MusicLev: 11, FileType: 1, Url: 'https://example.org/private.txt' }] },
      18023,
    ),
    null,
  );
  assert.equal(A.availability(A.directPackage({ ...info, IsEnabled: undefined }, 18023)), 'unknown');
  const result = await x.DCOnlinePackage.make(candidate, async () => new Response('1-0\n2-1\n'));
  assert.equal(result.charts.length, 1);
  assert((await x.DCCore.unzip(await result.blob.arrayBuffer())).some((f) => f.name.endsWith('.mc')));
  console.log(
    'PASS exact ID, missing GoodsID fallback, required metadata, allowed URLs, unknown/unlisted distinction and real package assembly.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
