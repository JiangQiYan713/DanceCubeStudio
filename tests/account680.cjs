'use strict';
const distFile = require('./dist-file.cjs');
/* 6.8.0 with invented official answers: buying (price list, purses, the official request, confirmation),
   the favourites (official categories, empty Cantonese tab, add / remove), the power table (LvRatioOld or the
   record before), likes shown as 0, the three-way screen direction and the new line defaults. */
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM('<div id="box"></div>', {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
  }),
  w = dom.window,
  doc = w.document;
for (const name of [
  'core',
  'settings-core',
  'account-core',
  'account-profile',
  'account-buy',
  'account-favorites',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const e = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  tick = () => new Promise((r) => setTimeout(r, 0)),
  plain = (x) => JSON.parse(JSON.stringify(x)),
  same = (a, b, message) => assert.deepEqual(plain(a), plain(b), message);

(async () => {
  // Buying: the price list of the official answer for 3667, one year chosen first.
  const B = w.DCAccountBuy,
    goods = {
      GoodsID: 555,
      GoodsName: 'Heathens',
      ListPrice: [
        {
          GoodsPriceID: 378,
          ExpireUnitType: 2,
          ExpireDuration: 1,
          ValueGold: 1,
          ValueStarCoin: 0,
          IsEnabled: true,
        },
        {
          GoodsPriceID: -1,
          ExpireUnitType: 4,
          ExpireDuration: 1,
          ValueGold: 26,
          ValueStarCoin: 0,
          IsEnabled: true,
        },
        {
          GoodsPriceID: -2,
          ExpireUnitType: 6,
          ExpireDuration: 1,
          ValueGold: 182,
          ValueStarCoin: 0,
          IsEnabled: true,
        },
      ],
    },
    options = B.options(goods);
  same(
    options.rows.map((r) => r.label + ' ' + r.price),
    ['1 天 1 金币', '1 月 26 金币', '1 年 182 金币'],
  );
  assert.equal(options.rows[options.selected].label, '1 年', 'one year is the default');
  const year = options.rows[options.selected];
  same(
    B.purses({ Gold: 500, TeamGold: 900, MemberType: 2 }, year).map((p) => p.name),
    ['个人账户 · 金币'],
    'no team purse for players outside a team',
  );
  const purses = B.purses({ Gold: 500, TeamGold: 900, MemberType: 1, StarCoin: 3 }, year);
  same(
    purses.map((p) => p.value),
    [0, 1],
  );
  same(B.plan(goods, year, purses[0]), { goodsId: 555, payType: 3, amount: 1, priceItemId: -2, itemType: 2 });
  assert.equal(B.plan(goods, year, purses[1]).payType, 5, 'team purse');
  assert.throws(() => B.plan(goods, year, { ...purses[0], have: 10 }), /余额不足/);

  const sent = [];
  let gold = 300;
  const request = async (path, o = {}) => {
    sent.push([path, o.method || 'GET', o.params]);
    if (path === '/api/Goods/GetGoodsInfoByMusicId') return goods;
    if (path === '/api/User/GetAccountInfo') return { Gold: gold, MemberType: 2 };
    if (path === '/api/Goods/BuyGoods') {
      gold -= 182;
      return { MyOrderID: 1, IsFinished: true, Price: 182 };
    }
    throw Error('unexpected ' + path);
  };
  const box = doc.getElementById('box');
  await B.render({ box, musicId: 3667, userId: 7, request, esc: e, status: () => {}, isCurrent: () => true });
  assert(box.querySelector('input[name="buyDuration"][value="2"]').checked, 'one year ticked');
  box.querySelector('#buyGo').click();
  await tick();
  const dialog = doc.getElementById('buyConfirm');
  assert(dialog && /182 金币/.test(dialog.textContent) && /1 年/.test(dialog.textContent), 'asked first');
  assert(!sent.some(([p]) => p === '/api/Goods/BuyGoods'), 'nothing bought before confirming');
  doc.getElementById('buyConfirmYes').click();
  for (let i = 0; i < 5; i++) await tick();
  const buy = sent.find(([p]) => p === '/api/Goods/BuyGoods');
  same(buy.slice(1), ['POST', { goodsId: 555, payType: 3, amount: 1, priceItemId: -2, itemType: 2 }]);
  assert(/购买成功/.test(box.textContent) && /现有 118/.test(box.textContent), box.textContent);

  // Favourites: official songs from the official categories; Cantonese is empty and says why.
  const F = w.DCAccountFavorites,
    calls = [];
  let favourites = [{ MusicID: 407, Name: 'Purple Passion' }];
  const songs = {
    1: [{ MusicID: 23987, Name: 'World of Starry' }],
    3: [],
    5: [
      { MusicID: 407, Name: 'Purple Passion' },
      { MusicID: 420, Name: 'Loner' },
    ],
  };
  const favRequest = async (path, o = {}) => {
    calls.push([path, o.params]);
    if (path === '/api/User/GetMyFavoriteMusic') return favourites;
    if (path === '/Music/GetMusicList') return songs[o.params.category] || [];
    if (path === '/api/User/AddFavoriteMusic')
      return (favourites = [...favourites, { MusicID: o.params.musicId }]);
    if (path === '/api/User/DelFavoriteMusic')
      return (favourites = favourites.filter((x) => x.MusicID !== o.params.musicId));
    throw Error('unexpected ' + path);
  };
  const favBox = doc.createElement('div');
  doc.body.append(favBox);
  const view = F.create({
    box: favBox,
    request: favRequest,
    esc: e,
    status: () => {},
    isCurrent: () => true,
    reload: () => {},
  });
  await view.show(favourites);
  assert(/收藏 1/.test(favBox.textContent) && favBox.querySelector('#favoriteAdd'));
  favBox.querySelector('#favoriteAdd').click();
  for (let i = 0; i < 3; i++) await tick();
  same(
    [...favBox.querySelectorAll('[data-favorite-category]')].map((b) => b.textContent),
    ['最新', '国语', '粤语', '韩语', '欧美', '其他'],
  );
  same(calls.at(-1), ['/Music/GetMusicList', { getAdvanced: true, getNotDisplay: false, category: 1 }]);
  favBox.querySelector('[data-favorite-category="3"]').click();
  for (let i = 0; i < 3; i++) await tick();
  assert(/无数据返回/.test(favBox.textContent), 'an empty category says no data came back');
  favBox.querySelector('[data-favorite-category="5"]').click();
  for (let i = 0; i < 3; i++) await tick();
  assert.equal(favBox.querySelector('[data-favorite-toggle="407"]').getAttribute('aria-pressed'), 'true');
  favBox.querySelector('[data-favorite-toggle="420"]').click();
  for (let i = 0; i < 3; i++) await tick();
  same(calls.at(-1), ['/api/User/AddFavoriteMusic', { musicId: 420 }]);
  assert.equal(favBox.querySelector('[data-favorite-toggle="420"]').getAttribute('aria-pressed'), 'true');
  favBox.querySelector('#favoriteDone').click();
  assert(/收藏 2/.test(favBox.textContent));
  favBox.querySelector('[data-favorite-remove="407"]').click();
  for (let i = 0; i < 3; i++) await tick();
  same(calls.at(-1), ['/api/User/DelFavoriteMusic', { musicId: 407 }]);
  assert(/收藏 1/.test(favBox.textContent) && !/Purple Passion/.test(favBox.textContent));

  // Power table: newest first; the change from LvRatioOld, or from the record before when it is missing.
  const rows = w.DCAccountProfile.historyRows([
    { LogTime: '2026-11-24 18:19:13', LvRatio: 1906, LvRatioOld: 1943 },
    { LogTime: '2026-11-24 19:11:32', LvRatio: 1920, LvRatioOld: 1906 },
    { LogTime: '2026-11-24 19:16:54', LvRatio: 1934 },
  ]);
  same(
    rows.map((r) => [r.time, r.value, r.change, r.computed]),
    [
      ['2026-11-24 19:16:54', 1934, 14, true],
      ['2026-11-24 19:11:32', 1920, 14, false],
      ['2026-11-24 18:19:13', 1906, -37, false],
    ],
  );

  // Likes: 0 when nobody liked a comment.
  const feedback = fs.readFileSync(distFile('account-feedback'), 'utf8');
  assert(feedback.includes('赞 ${number(row.LikeCount) || 0}'));

  // The shop detail: no favourite button and no official buy link; the buy row sits after the troubleshooting.
  const account = fs.readFileSync(distFile('account'), 'utf8');
  assert(!account.includes('musicFavorite') && !account.includes('在官方页面查看 / 购买'));
  assert(account.indexOf('</ul></details><section id="musicBuy"') > 0);

  // Keeping the login: the refresh token is saved (never listed), outlives the token, and goes with a refusal.
  {
    w.eval(fs.readFileSync(distFile('account-store'), 'utf8'));
    let t = 1e12;
    const box = new Map(),
      storage = {
        getItem: (k) => box.get(k) ?? null,
        setItem: (k, v) => box.set(k, v),
        removeItem: (k) => box.delete(k),
      },
      vault = new w.DCAccountStore.Accounts(storage, () => t);
    vault.save({
      access_token: 'test-only-a',
      expires_in: 604799,
      refresh_token: 'r'.repeat(32),
      refreshTokenExpriesIn: '21600',
      userId: '5',
    });
    assert(!JSON.stringify(vault.list()).includes('rrrr') && vault.list()[0].renewable);
    t += 8 * 86400000; // the token has ended, the refresh token has not
    assert(!vault.read() && vault.renewal().refresh === 'r'.repeat(32), 'renewable after the token ends');
    const reloaded = new w.DCAccountStore.Accounts(storage, () => t);
    assert(reloaded.renewal(), 'kept across reloads');
    reloaded.save({
      access_token: 'test-only-b',
      expires_in: 2591999,
      refresh_token: 's'.repeat(32),
      refreshTokenExpriesIn: '21600',
      userId: '5',
    });
    assert.equal(reloaded.list().length, 1, 'the renewal replaces the entry');
    assert.equal(reloaded.read().expiresAt, t + 2591999000, '30 days');
    reloaded.expire(reloaded.activeKey);
    assert(!reloaded.renewal(), 'a refused login loses its refresh token too');
    reloaded.save({
      access_token: 'test-only-c',
      expires_in: 600,
      refresh_token: 'q'.repeat(32),
      refreshTokenExpriesIn: '21600',
      userId: '5',
    });
    t += 16 * 86400000;
    assert(!reloaded.renewal(), 'an ended refresh token is dropped');
  }

  // Screen direction: one of three, the old check boxes carried over.
  const S = w.DCSettings;
  assert.equal(S.normalize({}).screenMode, 'free');
  assert.equal(S.normalize({ landscape: true, landscapeFlip: true }).screenMode, 'landscape');
  assert.equal(S.normalize({ portraitLock: true }).screenMode, 'portrait');
  assert.equal(S.normalize({ screenMode: 'portrait', landscape: true }).landscape, false);

  // Line defaults: a colour per subdivision; untouched old defaults move over, changed ones stay.
  const fresh = S.normalize({});
  assert.notEqual(fresh.lineStyles.sub2.color, fresh.lineStyles.sub4.color);
  assert(fresh.lineStyles.sub16.width < fresh.lineStyles.sub2.width);
  const old = { color: '#8d83aa', width: 0.7, opacity: 35, cap: 'butt', pattern: 'solid' },
    moved = S.normalize({ lineStyles: { sub4: old, sub8: { ...old, color: '#ff0000' } } });
  assert.equal(moved.lineStyles.sub4.color, fresh.lineStyles.sub4.color);
  assert.equal(moved.lineStyles.sub8.color, '#ff0000');
  assert.equal(
    S.normalize({ ...moved, lineStyles: { ...moved.lineStyles, sub4: old } }).lineStyles.sub4.color,
    '#8d83aa',
  );

  console.log('PASS buying, favourites, power table, likes, screen direction and line defaults (6.8.0).');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
