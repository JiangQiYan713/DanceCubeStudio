'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path'),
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
  DataView,
  URL,
  Intl,
  Date,
};
vm.createContext(ctx);
for (const name of ['core', 'project', 'formats', 'recipes', 'docs', 'account-core', 'account-store'])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const C = ctx.DCCore,
  R = ctx.DCRecipes,
  D = ctx.DCDocs,
  A = ctx.DCAccountCore,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  encode = (x) => new TextEncoder().encode(x);
const selected = [
  { id: 'a', beat: 128.375, lane: 0, end: null },
  { id: 'b', beat: 128.375, lane: 3, end: null },
  { id: 'f', beat: 129, lane: 1, end: 129 },
  { id: 'h', beat: 130, lane: 2, end: 132.5 },
];
const recipe = R.capture(selected, {
  name: '双押 / 假键 / 长条',
  tags: ['交互', '长条'],
  source: { title: 'Test', chart: 'Lv.13', bpm: 120 },
});
assert.equal(C.beatValue(recipe.span), 4.125);
assert.deepEqual(plain(recipe.notes[0].beat), [0, 0, 1]);
const imported = R.parse(JSON.parse(JSON.stringify(R.bundle([recipe]))));
assert.equal(imported.length, 1);
assert.equal(imported[0].notes.length, 4);
assert.equal(R.merge(imported, imported).length, 2);
assert.notEqual(R.merge(imported, imported)[1].id, recipe.id);
const placed = R.instantiate(recipe, { beat: 8.125, scale: 2, mirror: 'horizontal', repeat: 2, gap: 0.25 });
assert.equal(placed.length, 8);
assert.equal(placed[0].beat, 8.125);
assert.deepEqual(plain(placed.slice(0, 2).map((n) => n.lane)), [0, 3]);
assert.equal(placed[2].end, placed[2].beat);
assert.equal(placed[3].end, 16.375);
assert.equal(R.collisions([], placed), false);
assert.equal(
  R.collisions([{ id: 'old', lane: placed[0].lane, beat: placed[0].beat, end: null }], placed),
  true,
);
assert.equal(
  R.collisions([{ id: 'fake', lane: placed[0].lane, beat: placed[0].beat, end: placed[0].beat }], placed),
  false,
);
assert.throws(() => R.instantiate(recipe, { scale: NaN }));
assert.throws(() => R.capture([]));
assert.throws(() => R.validate({ ...plain(recipe), notes: [{ beat: [0, 0, 1], end: null, lane: 6 }] }));
assert.throws(() => R.validate({ ...plain(recipe), notes: [{ beat: [0, 0, 0], end: null, lane: 0 }] }));
assert.throws(() =>
  R.merge(
    Array.from({ length: 500 }, () => recipe),
    [recipe],
  ),
);
const markdown =
  '<details>\n<summary>妙妙 **参考**</summary>\n\n[工具](https://dancecube-tools.furrymiaomiao.top/index.html)\n<script>alert(1)</script>\n[x](javascript:alert(1))\n</details>\n\n| 信息 | 位置 |\n| --- | --- |\n| token | 本机 |';
const html = D.render(markdown);
assert(html.includes('<details class="doc-disclosure">'));
assert(!html.includes('<details open'));
assert(html.includes('<strong>参考</strong>'));
assert(html.includes('rel="noopener noreferrer"'));
assert(!html.includes('<script>'));
assert(!html.includes('href="javascript:'));
assert(html.includes('<table>'));
assert(D.render('`<details>`').includes('<code>&lt;details&gt;</code>'));
assert.equal(D.safeLink('data:text/html,x'), null);
const storage = new Map(),
  adapter = {
    getItem: (k) => storage.get(k) || null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
let now = Date.parse('2026-11-01T00:00:00Z');
const { Accounts, KEY } = ctx.DCAccountStore,
  login = (vault, id, seconds = 30 * 86400) =>
    vault.save({ access_token: 'test-only-' + id, expires_in: seconds, userId: String(id) });
// The single account of 6.2 and earlier is taken over once.
storage.set(
  A.KEY,
  JSON.stringify({
    token: 'old-login',
    createdAt: now,
    expiresAt: now + 5000,
    user: { id: '5', name: '旧账号' },
  }),
);
const vault = new Accounts(adapter, () => now);
assert.equal(vault.read().token, 'old-login');
assert.equal(vault.read().user.name, '旧账号');
assert.equal(storage.has(A.KEY), false);
vault.clear();
let saved = login(vault, 7);
// 6.8.0: renewed logins last 30 days, so a 30-day answer is kept as it is.
assert.equal(saved.expiresAt, now + 30 * 86400000);
// Several accounts: each keeps its own token, one is current, the list never shows a token.
login(vault, 8, 60);
assert.equal(vault.list().length, 2);
assert.equal(vault.read().user.id, '8');
assert(!JSON.stringify(vault.list()).includes('test-only'));
const [first, second] = vault.list().map((x) => x.key);
assert.equal(vault.switchTo(first).token, 'test-only-7');
assert.equal(new Accounts(adapter, () => now).activeKey, first);
login(vault, 7);
assert.equal(vault.list().length, 2, 'logging in again replaces the same person');
// Expiry takes the token away but leaves the entry, and concerns only that account.
now += 61000;
assert.equal(
  vault
    .list()
    .map((x) => x.expired)
    .join(),
  'false,true',
);
assert.equal(vault.switchTo(second), null);
assert.equal(vault.expired, true);
assert(!storage.get(KEY).includes('test-only-8'));
vault.switchTo(first);
vault.updateUser({
  UserID: 42,
  UserName: '玩家',
  Phone: 'never-save',
  HeadimgURL: 'https://wx.qlogo.cn/mmopen/test',
});
assert(!storage.get(KEY).includes('never-save'));
assert.equal(vault.read().user.name, '玩家');
vault.remove(first);
assert.equal(vault.read(), null);
assert.equal(vault.list().length, 1);
assert.throws(() => vault.switchTo('missing'));
vault.clear();
assert.equal(storage.has(KEY), false);
storage.set(KEY, 'not json');
assert.equal(new Accounts(adapter, () => now).list().length, 0);
storage.set(KEY, JSON.stringify({ active: 'x', list: [{ key: 'x', token: 'bad', user: {} }, null, 7] }));
assert.equal(new Accounts(adapter, () => now).list().length, 0);
assert.throws(() => vault.save({ access_token: 'bad\nvalue' }));
assert.equal(A.mediaURL('https://evil.example/token.png'), null);
assert.equal(A.mediaURL('javascript:alert(1)'), null);
assert.equal(
  A.mediaURL('http://dance-user-file.oss-cn-shanghai.aliyuncs.com/music/a.txt'),
  'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/music/a.txt',
);
assert.equal(A.mediaURL('https://dancedemo.shenghuayule.com.evil.example/a'), null);
assert.equal(
  A.mediaURL('https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=x', { qr: true }),
  'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=x',
);
const bag = [
    { MusicID: 3, GoodsName: '丙', ExpireTime: null, LevelList: [{ MusicLevNew: 13, MusicLevel: 13 }] },
    {
      MusicID: 2,
      Name: '乙',
      ExpireTime: '2027-01-02 00:00:00',
      LevelList: [{ MusicLevNew: 12, MusicLevel: 9 }],
    },
    {
      MusicID: 1,
      Name: '甲',
      ExpireTime: '2027-01-02 00:00:00',
      LevelList: [{ MusicLevNew: 15, MusicLevel: 17 }],
    },
  ],
  selection = [
    { MusicID: 1, Selected: false },
    { MusicID: 2, Selected: true },
    { MusicID: 3, Selected: true },
  ];
const merged = A.mergeSelection(bag, selection);
assert.deepEqual(plain(A.sortItems(merged, 'expiry', 'id').map(A.musicId)), [1, 2, 3]);
assert.deepEqual(plain(A.sortItems(merged, 'selected', 'level').map(A.musicId)), [2, 3, 1]);
assert.deepEqual(plain(A.selectMusic(selection, 1, true)), [2, 3, 1]);
assert.throws(() => A.selectMusic(selection, 99, true));
assert.throws(() =>
  A.selectMusic(
    Array.from({ length: 101 }, (_, i) => ({ MusicID: i + 1, Selected: i < 100 })),
    101,
    true,
  ),
);
assert(A.expiry({ ExpireTime: '2000-01-01 00:00:00' }).expired);
// 6.18.11: no date at all (charts only in the machine list) is permanent; a date that cannot be read is not
assert.equal(A.expiry({}).text, '永久');
assert.equal(A.expiry({ ExpireTime: 'later' }).text, '有效期待确认');
(async () => {
  const base = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/test/',
    data = new Map([
      ['13.txt', '41-0.00\n2-1.50-1.50\n3-2.00-4.00'],
      ['13-sv.txt', '-1.00,0.5\n2.00,2'],
      ['14.txt', '1-0.00\n2-1.00'],
      ['song.wav', 'test audio'],
      ['cover.jpg', 'test image'],
    ]),
    info = {
      MusicID: 123,
      GoodsName: 'Online test',
      OwnerName: 'Fixture author',
      BPM: 120,
      BeginSeconds: 2.25,
      LevelList: [
        { MusicLevNew: 13, MusicLevel: 13 },
        { MusicLevNew: 14, MusicLevel: 15 },
      ],
      ListFile: [
        { FileType: 1, MusicLev: 13, Url: base + '13.txt' },
        { FileType: 5, MusicLev: 13, Url: base + '13-sv.txt' },
        // 6.15.0: a difficulty without SV (the official service returns no SV file for it).
        { FileType: 1, MusicLev: 14, Url: base + '14.txt' },
        { FileType: 2, MusicLev: 13, Url: base + 'song.wav' },
        { FileType: 3, MusicLev: 13, Url: base + 'cover.jpg' },
      ],
    };
  let calls = 0;
  const result = await A.makePackage(info, async (url) => {
    calls++;
    return new Response(data.get(url.slice(base.length)));
  });
  assert.equal(calls, 5);
  assert.equal(result.charts.length, 2);
  const ch = result.charts[0];
  // The SV belongs to its own difficulty only: the one without SV has no scroll changes.
  assert.equal(JSON.stringify(result.charts[1].effects), '[]');
  const mc14 = (await C.unzip(await result.blob.arrayBuffer())).find((f) => /chart-14-/.test(f.name));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(mc14.data)).effect || [], []);
  assert.equal(ch.notes.filter(C.isFake).length, 1);
  assert.equal(ch.notes.length, 4);
  assert.equal(C.beatToTime(ch, ch.notes[0].beat), 2.25);
  assert.equal(C.beatToTime(ch, C.beatValue(ch.effects[0].beat)), 1.75);
  assert.equal(ch.effects[0].scroll, 0.5);
  const files = await C.unzip(await result.blob.arrayBuffer()),
    mcFile = files.find((f) => f.name.endsWith('.mc')),
    mc = C.fromMC(JSON.parse(new TextDecoder().decode(mcFile.data)));
  assert.equal(mc.offset, ch.offset);
  assert.equal(mc.notes.filter(C.isFake).length, 1);
  assert(!new TextDecoder().decode(mcFile.data).includes('access_token'));
  assert(files.some((f) => f.name.endsWith('.wav')));
  await assert.rejects(() => A.makePackage({ ...info, BPM: 0 }, () => {}));
  await assert.rejects(() => A.makePackage({ ...info, ListFile: [] }, () => {}));
  await assert.rejects(() => A.makePackage(info, async () => new Response('Denied', { status: 403 })));
  await assert.rejects(() =>
    A.readBytes(new Response('1234', { headers: { 'Content-Length': '9000000' } }), 100),
  );
  const fixture = R.bundle([recipe]);
  fs.writeFileSync(
    require('node:path').join(process.env.DC_TEST_OUTPUT || require('node:os').tmpdir(), 'recipe-qa.json'),
    JSON.stringify(fixture, null, 2),
  );
  console.log(
    'V3.1 passed: recipe capture/import/insert/collisions, safe lazy docs, 7-day/shorter expiry, credential minimization, two-priority bag sorting, official TXT/SV-to-ZIP conversion and fake notes.',
  );
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

// Real-account shape regression: bag ResourceID is not its chart MusicID.
assert.equal(A.musicId({ ResourceID: 999999, LocalID: 42 }), 42);
assert.equal(A.musicId({ MusicID: 0, LocalID: 42 }), 42);
const bagShape = A.mergeSelection(
  [{ ResourceID: 999999, LocalID: 42, ResourceName: 'Fixture', ExpireTime: null }],
  [{ MusicID: 42, Selected: true }],
);
assert.equal(bagShape.length, 1);
assert.equal(bagShape[0].Selected, true);
assert.equal(A.expiry(bagShape[0]).text, '永久');
assert.equal(A.cursorSpeed(8000), 8);
assert.equal(A.cursorSpeed(80), 8);
assert.equal(A.cursorSpeed(8), 8);
