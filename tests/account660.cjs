'use strict';
const distFile = require('./dist-file.cjs');
/* 6.6.0 account features with an invented official service: best scores with free conditions and the
   满分 rule, official covers, score pictures, the avatar upload, and asking before an account is removed. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM(
    '<button id="accountBtn"></button><dialog id="modal"><div id="modalBody"></div></dialog>',
    { url: 'https://fixture.invalid/', runScripts: 'outside-only' },
  ),
  w = dom.window,
  doc = w.document,
  calls = [],
  saved = [];
Object.assign(w, { TextEncoder, TextDecoder, Response, Blob, File, FormData, AbortSignal });
Object.defineProperty(w, 'crypto', { value: require('node:crypto').webcrypto });
w.HTMLCanvasElement.prototype.getContext = () => ({
  fillRect() {},
  drawImage() {},
  set fillStyle(v) {},
  set imageSmoothingQuality(v) {},
});
w.HTMLCanvasElement.prototype.toBlob = (done) => done(new Blob(['jpeg'], { type: 'image/jpeg' }));
const profile = { UserID: 1, UserName: 'Fixture', Sex: 2, CityName: '城', LvRatio: 1, ComboPercent: 5000 },
  rec = (lev, old, level, score, combo, miss, time, percent) => ({
    MusicLev: lev,
    MusicLevOld: old,
    MusicRank: level,
    PlayerScore: score,
    ComboCount: combo,
    PlayerMiss: miss,
    PlayerPercent: percent,
    RecordTime: time,
    MusicRanking: 3,
  });
const best = {
  2: [
    {
      MusicID: 10,
      Name: 'Official Song',
      OwnerType: 1,
      ItemRankList: [
        rec(15, 2, 17, 107400, 1074, 0, '2026-12-01 10:00:00', 10000), // 满分
        rec(14, 1, 13, 107399, 1074, 0, '2026-12-02 10:00:00', 10000), // one great: 100.00% but only 全连
      ],
    },
  ],
  4: [
    {
      MusicID: 20,
      Name: 'Custom Song',
      OwnerType: 2,
      ItemRankList: [rec(104, -1, 16, 90000, 300, 12, '2026-12-03 10:00:00', 9100)],
    },
    // The same song and slot in another group is counted once.
    {
      MusicID: 10,
      Name: 'Official Song',
      OwnerType: 1,
      ItemRankList: [rec(15, 2, 17, 107400, 1074, 0, '2026-12-01 10:00:00', 10000)],
    },
  ],
};
w.fetch = async (input, options = {}) => {
  const url = new URL(input);
  calls.push({ url, method: options.method || 'GET', body: options.body });
  if (url.hostname === 'dance-user-file.oss-cn-shanghai.aliyuncs.com') {
    if (options.method === 'POST') return new Response('', { status: 200 });
    return new Response(new Blob(['jpg'], { type: 'image/jpeg' }));
  }
  let value = {};
  const p = url.pathname;
  if (p.endsWith('/GetInfo')) value = profile;
  else if (p.endsWith('/GetAccountInfo')) value = { Gold: 8, StarCoin: 9 };
  else if (p.endsWith('/GetMyRankNew')) value = best[url.searchParams.get('musicIndex')] || [];
  else if (p.endsWith('/GetMusicRankingNew'))
    value = {
      RecordCount: 1,
      List: [
        {
          MusicID: Number(url.searchParams.get('keyword')),
          Cover: 'https://asset-music.oss-cn-shanghai.aliyuncs.com/c.jpg/200',
        },
      ],
    };
  else if (p.endsWith('/GetGoodsInfo')) value = { MusicID: 20, GoodsID: 3, GoodsName: 'Custom Song' };
  else if (p.endsWith('/GetScoreSnapshot'))
    value = [
      {
        AddTime: '2026-11-24 19:17:04',
        MusicID: 0,
        MusicLev: 13,
        MusicName: 'Old',
        Url: 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/score/a.jpg',
      },
      {
        AddTime: '2026-12-12 21:40:08',
        MusicID: 0,
        MusicLev: 104,
        MusicName: 'New/Song',
        Url: 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/score/b.jpg',
      },
      { AddTime: '2026-12-13', MusicName: 'Not official storage', Url: 'javascript:alert(1)' },
    ];
  else if (p.endsWith('/GetOSSCredentials'))
    value = {
      BucketName: 'dance-user-file',
      Prefix: 'images/headimg/502/',
      Credentials: {
        AccessKeyId: 'id',
        AccessKeySecret: 'secret',
        SecurityToken: 'token',
        Expiration: '2030-01-01T00:00:00Z',
      },
    };
  return new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
};
for (const name of [
  'core',
  'project',
  'formats',
  'account-core',
  'account-store',
  'account-avatar',
  'account-profile',
  'account-resources',
  'show',
  'account-people',
  'online-package',
  'account-records',
  'account-snapshots',
  'account-feedback',
  'account-login',
  'account-scan',
  'account-page',
  'official-covers',
  'account',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const e = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const store = new w.DCAccountStore.Accounts(w.localStorage);
store.save({ access_token: 'fixture-only-not-a-real-account', expires_in: 3600, userId: '1' });
w.DCAccount.init({
  esc: e,
  header: (t) => '<h3>' + e(t) + '</h3>',
  openModal() {},
  toast() {},
  legal() {},
  previewCursor: async () => {},
  canEdit: () => true,
  download() {},
  saveImage: (blob, name) => saved.push({ blob, name }),
  loadPackage: async () => 1,
});
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, message) {
  const start = Date.now();
  while (Date.now() - start < 20000) {
    if (test()) return;
    await delay(25);
  }
  throw Error('Timeout: ' + message);
}
const tab = (id) => doc.querySelector('[data-account-tab="' + id + '"]').click(),
  set = (id, value) => {
    const el = doc.getElementById(id);
    el.value = value;
    el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input'));
  },
  rows = () => [...doc.querySelectorAll('#recordRows .best-row')];

(async () => {
  try {
    const R = w.DCAccountRecords;
    // 满分 is a full combo whose score is exactly 100 per note; a rounded 100.00% is not enough.
    assert(R.allPerfect(R.score({ PlayerScore: 107400, ComboCount: 1074, PlayerMiss: 0 })));
    assert(
      !R.allPerfect(R.score({ PlayerScore: 107399, ComboCount: 1074, PlayerMiss: 0, PlayerPercent: 10000 })),
    );
    assert(!R.allPerfect(R.score({ PlayerScore: 107400, ComboCount: 1074, PlayerMiss: 1 })));
    assert(R.fullCombo(R.score({ PlayerScore: 1, ComboCount: 1074, PlayerMiss: 0 })));

    // The account entry says what it opens, not the nickname.
    w.DCAccount.open();
    assert.equal(doc.getElementById('accountBtn').textContent.trim(), '官方账号管理');
    // Removing asks first; 取消 keeps the account.
    doc.querySelector('[data-account-remove]').click();
    assert(doc.getElementById('accountConfirm'));
    doc.getElementById('accountConfirmNo').click();
    assert.equal(store.list().length, 1);
    doc.querySelector('.account-picker-row.active [data-account-open]').click();

    // Home: groups with figures worked out from the best scores.
    await until(
      () =>
        doc.getElementById('officialMetrics')?.textContent.includes('客户端统计') &&
        !doc.getElementById('officialMetrics').textContent.includes('统计中'),
      'home stats',
    );
    const home = doc.getElementById('officialMetrics').textContent;
    for (const word of ['战力与成就', '积分', '金币与星券', '战绩与天梯', '满分成绩', '满分率'])
      assert(home.includes(word), word);
    assert.equal(doc.getElementById('accountSwitch').textContent.trim(), '切换账号'); // 6.18.17: renamed
    assert(!calls.some((c) => c.url.pathname.endsWith('/GetLvRatioHistory')), 'the chart waits for a tap');

    // Best scores: one row per song and difficulty, deduplicated, newest first.
    tab('scores');
    await until(() => rows().length === 3, 'best rows');
    assert(rows()[0].textContent.includes('Custom Song'));
    assert(doc.querySelector('.best-summary').textContent.includes('满分 1'));
    set('scoreResult', 'perfect');
    assert.equal(rows().length, 1);
    assert(rows()[0].querySelector('.all-perfect'));
    assert(rows()[0].textContent.includes('达成 2026-12-01 10:00'));
    set('scoreResult', 'fullOnly');
    assert.equal(rows().length, 1, 'the rounded 100.00% is only 全连');
    // The two difficulty labels are independent; a pair that does not exist gives an empty list.
    set('scoreResult', '');
    set('scoreOld', '2');
    assert.equal(rows().length, 1);
    set('scoreTier', '1');
    assert.equal(rows().length, 0);
    assert(doc.getElementById('scoreBody').textContent.includes('不限'));
    doc.getElementById('scoreReset').click();
    assert.equal(rows().length, 3);
    set('scoreKind', 'show');
    assert.equal(rows().length, 1);
    set('scoreKind', '');
    set('scoreSort', 'percent');
    assert(rows()[0].textContent.includes('Official Song'));
    doc.getElementById('scoreDir').click();
    assert(rows()[0].textContent.includes('Custom Song'));
    set('scoreMin', '17');
    assert.equal(rows().length, 1);
    set('scoreMin', '');
    // The bar shows the two figures the official list has.
    assert(rows()[0].textContent.includes('最大连击') && rows()[0].textContent.includes('Miss'));
    // Official songs get their cover from the ranking list, asked by number.
    await until(() => doc.querySelector('#recordRows img.song-cover'), 'official cover');
    const look = calls.find((c) => c.url.pathname.endsWith('/GetMusicRankingNew'));
    assert.equal(look.url.searchParams.get('keyword'), '10');
    // 6.14.0: kept by DCOfficialCovers (IndexedDB; none in this test, so the address is used as it is).
    assert(doc.querySelector('#recordRows img.song-cover').src.includes('c.jpg'));

    // Score pictures: listed newest first, only from the official storage, saved through the hook.
    tab('snapshots');
    await until(() => doc.querySelector('.snapshot-card'), 'pictures');
    const cards = doc.querySelectorAll('.snapshot-card');
    assert.equal(cards.length, 2);
    assert(cards[0].textContent.includes('New/Song') && cards[0].textContent.includes('大师秀'));
    cards[0].querySelector('[data-snapshot-save]').click();
    await until(() => saved.length === 1, 'saved');
    assert.match(saved[0].name, /^DanceCube-New_Song-20261212214008\.jpg$/);
    cards[1].querySelector('[data-snapshot-open]').click();
    assert(doc.getElementById('snapshotViewer').textContent.includes('2 / 2'));
    doc.getElementById('snapshotPrev').click();
    assert(doc.getElementById('snapshotViewer').textContent.includes('1 / 2'));
    assert.equal(w.DCAccount.back(), true, 'back closes the viewer first');
    assert(!doc.getElementById('snapshotViewer'));

    // Avatar: four sizes on the official storage, signed here, then the 132 one is saved.
    const A = w.DCAccountAvatar;
    assert.equal(
      A.sized('https://x/images/headimg/502/132/1_2.jpg', 256),
      'https://x/images/headimg/502/256/1_2.jpg',
    );
    const signed = await A.signature(A.policy('2030-01-01T00:00:00Z'), 'secret');
    const expected = require('node:crypto')
      .createHmac('sha1', 'secret')
      .update(A.policy('2030-01-01T00:00:00Z'))
      .digest('base64');
    assert.equal(signed, expected);
    assert.throws(() =>
      A.plan(
        { BucketName: 'evil.com/x', Prefix: 'a/', Credentials: { AccessKeyId: 1, AccessKeySecret: 2 } },
        1,
      ),
    );
    tab('info');
    await until(() => doc.getElementById('avatarFile'), 'avatar section');
    assert(!doc.querySelector('a[href*="editInfo"]'), 'the official link that needs the newest app is gone');
    const image = { naturalWidth: 800, naturalHeight: 600 };
    await A.upload({ request: direct }, { image, zoom: 1, x: 400, y: 300 }, 1, profile);
    const posts = calls.filter((c) => c.method === 'POST' && c.url.hostname.startsWith('dance-user-file'));
    assert.deepEqual(
      posts.map((c) => c.body.get('key')),
      ['0', '96', '256', '132'].map(
        (s) => 'images/headimg/502/' + s + '/' + posts[0].body.get('key').split('/').pop(),
      ),
    );
    assert.equal(posts[0].body.get('signature'), expected);
    const change = calls.find((c) => c.url.pathname.endsWith('/ChangeInfo'));
    assert.equal(change.method, 'PUT');
    assert.match(
      JSON.parse(change.body).HeadimgURL,
      /^https:\/\/dance-user-file\.oss-cn-shanghai\.aliyuncs\.com\/images\/headimg\/502\/132\/1_\d+\.jpg$/,
    );
    assert.equal(JSON.parse(change.body).UserName, 'Fixture', 'the nickname is kept');
    console.log(
      'PASS 6.6.0 account: 满分 rule, free best-score conditions, covers, score pictures, avatar, removal question.',
    );
  } finally {
    w.close();
  }
})()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

/* The avatar upload is given a request function; this one talks to the fixture like the account page. */
async function direct(p, { method = 'GET', params, body } = {}) {
  const url = new URL('https://dancedemo.shenghuayule.com/Dance' + p);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const r = await w.fetch(url.href, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return r.json();
}
