'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { URL, TextEncoder, TextDecoder, console };
x.window = x;
vm.createContext(x);
vm.runInContext(fs.readFileSync(distFile('account-core'), 'utf8'), x);
const A = x.DCAccountCore,
  id = 18023,
  record = {
    MusicID: id,
    BPM: 120,
    BeginSeconds: 0,
    ExpireTime: '2020-01-01',
    ListFile: [
      { FileType: 1, MusicLev: 11, Url: 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/a.txt' },
    ],
  };
(async () => {
  let calls = [];
  const request = async (path, opts) => {
    calls.push(path);
    if (path.includes('Bag')) return { List: [record], RecordCount: 1 };
    throw Error('unexpected');
  };
  let r = await A.resolveShopId(null, id, { request, loggedIn: true });
  assert(r.item.__recordSource);
  assert(r.report.some((t) => t.includes('已过期')));
  assert.equal(calls.length, 1);
  assert(!A.isGoods(r.item));
  assert(A.packageDiagnosis({}, id).includes('MusicID'));
  assert(A.packageDiagnosis({ MusicID: id }, id).includes('ListFile'));
  calls = [];
  r = await A.resolveShopId(record, id, { request, loggedIn: true });
  assert.equal(calls.length, 0);
  assert(r.item);
  r = await A.resolveShopId(null, id, { loggedIn: false });
  assert(!r.item);
  let pages = 0;
  r = await A.resolveShopId(null, id, {
    loggedIn: true,
    request: async (path) => {
      if (path.includes('Bag')) {
        pages++;
        return { List: pages === 1 ? [{ MusicID: 1 }] : [record] };
      }
      throw Error('unexpected');
    },
  });
  assert.equal(pages, 2, 'short page does not imply end');
  assert(r.item);
  await assert.rejects(
    () =>
      A.resolveShopId(null, id, {
        loggedIn: true,
        request: async () => {
          throw Error('401');
        },
      }),
    /401/,
  );
  console.log(
    'PASS expired record recovery, no ownership assumption, exact diagnosis, anonymous path, short page continuation and auth errors.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
