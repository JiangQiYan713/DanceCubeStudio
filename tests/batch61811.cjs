'use strict';
/* 6.18.11: two-level 系统通知 groups (as decided), the phone number behind an eye for 3 s, 战力与成就 in three
   rows, 30 cards a page, permanent charts without a date, the bag's filters in words and the machine switch,
   custom charts' covers and title pictures kept on this device. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { indexedDB } = require(process.env.DC_FAKE_IDB || 'fake-indexeddb');

const dom = new JSDOM('<!doctype html><div id="body"></div>', {
    runScripts: 'outside-only',
    url: 'https://fixture.invalid/',
  }),
  w = dom.window,
  d = w.document;
w.indexedDB = indexedDB;
let serial = 0;
w.URL.createObjectURL = () => 'blob:https://fixture.invalid/' + ++serial;
w.URL.revokeObjectURL = () => {};
const fetched = [];
w.fetch = async (url) => {
  fetched.push(url);
  return {
    ok: true,
    headers: { get: () => 'image/jpeg' },
    blob: async () => new w.Blob([new Uint8Array(10)], { type: 'image/jpeg' }),
  };
};
for (const name of [
  'core',
  'account-core',
  'account-feedback',
  'account-messages',
  'account-profile',
  'official-covers',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const A = w.DCAccountCore,
  M = w.DCAccountMessages,
  P = w.DCAccountProfile,
  O = w.DCOfficialCovers,
  body = d.getElementById('body');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const read = (f) => fs.readFileSync(distFile(f), 'utf8');

(async () => {
  // groups as decided; every kind in exactly one group
  assert.deepEqual(
    JSON.parse(JSON.stringify(M.GROUPS.map((g) => [g[1], g[2]]))),
    [
      ['奖励与赠送', ['chest', 'award', 'systemGift', 'gift', 'rankReward', 'coinDouble']],
      ['自制谱', ['customIncome', 'customReview', 'chartComment', 'chartReply', 'chartLike']],
      ['话题圈', ['topicLike', 'topicComment', 'topicReport']],
      ['排位赛', ['star', 'ladder']],
      ['战队', ['team']],
      ['旧版提醒', ['coinGain']],
      ['未分类', ['other']],
    ].map(([a, b]) => [a, b]),
  );

  // 30 a page, the official shop asked for 30
  assert.equal(A.PAGE_SIZE, 30);
  assert.equal(A.shopQueryPlan({}).params.pagesize, 30);
  const acc = read('account');
  assert.ok(!/[*/<] 12\b/.test(acc), 'no 12-card pages left');

  // charts only in the machine list have no date: permanent
  assert.equal(A.expiry({ MusicID: 1, Selected: true }).text, '永久');
  assert.equal(A.expiry({ ExpireTime: null }).text, '永久');
  assert.ok(/到期/.test(A.expiry({ ExpireTime: '2099-01-01 00:00:00' }).text));
  const merged = A.mergeSelection([], [{ MusicID: 5, Name: 'x', Selected: true }]);
  assert.equal(A.expiry(merged[0]).text, '永久');

  // the bag in words, and a switch
  assert.ok(/只看<select id="bagAvailability">/.test(acc) && /先按<select id="bagSort1">/.test(acc));
  assert.ok(/相同时再按/.test(acc) && /先到期的在前/.test(acc) && /机台显示的在前/.test(acc));
  assert.ok(!/升序 \/ 优先显示/.test(acc));
  assert.ok(/class="machine-switch" role="switch" aria-checked=/.test(acc));

  // 战力与成就: 全连 row, 满分 row, 战力值 + 平均完成度
  const g = P.profileGroups({ LvRatio: 9000, ComboPercent: 3806 }, {}, null, {
    charts: 10,
    songs: 5,
    full: 4,
    perfect: 1,
    fullRate: 0.4,
    perfectRate: 0.1,
    average: 95,
    official: { charts: 6, full: 3, perfect: 1, perfectRate: 1 / 6 },
    custom: { charts: 4, full: 1, perfect: 0, perfectRate: 0 },
  })[0];
  assert.deepEqual([...g.rows], [3, 3, 2]);
  assert.deepEqual(
    [...g.items.map((x) => x.label)],
    [
      '全连率',
      '全连成绩 · 官谱',
      '全连成绩 · 自制谱',
      '满分率 · 官谱',
      '满分成绩 · 官谱',
      '满分成绩 · 自制谱',
      '战力值',
      '平均完成度',
    ],
  );

  // the phone number: hidden, shown for 3 seconds by the eye
  const timers = [];
  w.setTimeout = (f, ms) => (timers.push([f, ms]), timers.length);
  w.clearTimeout = () => {};
  await P.render({
    part: 'info',
    request: async () => {
      throw Error('no request');
    },
    active: () => ({ user: { id: 1 } }),
    cache: { profile: { UserID: 1, UserName: '我', Phone: '13812345678' } },
    body: () => body,
    status: () => {},
    esc,
    isCurrent: () => true,
    updateUser: () => {},
  });
  const phone = d.getElementById('profilePhone'),
    eye = d.getElementById('profilePhoneEye');
  assert.equal(phone.value, '138****5678');
  assert.equal(eye.getAttribute('aria-pressed'), 'false');
  assert.ok(/M3 3l18 18/.test(eye.innerHTML), 'crossed eye first');
  eye.click();
  assert.equal(phone.value, '13812345678');
  assert.equal(eye.getAttribute('aria-pressed'), 'true');
  assert.ok(!/M3 3l18 18/.test(eye.innerHTML));
  const hide = timers.find((t) => t[1] === 3000);
  assert.ok(hide, 'hidden again after 3 s');
  hide[0]();
  assert.equal(phone.value, '138****5678');
  assert.equal(eye.getAttribute('aria-pressed'), 'false');

  // custom charts' pictures kept by song and kind; a known address is not downloaded again
  const cover = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/music/1_2.jpg',
    title = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/music/1_3.png';
  assert.equal(O.known(77, 'cover', cover), '');
  const a = await O.art(77, 'cover', cover),
    b = await O.art(77, 'title', title);
  assert.ok(a.startsWith('blob:') && b.startsWith('blob:'));
  assert.equal(O.known(77, 'cover', cover), a);
  assert.equal(O.known(77, 'title'), b, 'before the details are read, the kept one');
  assert.equal(await O.art(77, 'cover', cover), a);
  assert.equal(fetched.length, 2);
  assert.equal(O.known(77, 'cover', cover + '?new'), '', 'a new address is a new picture');
  assert.equal((await O.stats()).count, 2);
  await O.clear();
  assert.equal(O.known(77, 'cover', cover), '');
  assert.ok(/keepArt\(items\)/.test(acc) && /O\.known\(id, 'cover', m\.cover\)/.test(acc));
  console.log(
    '6.18.11 batch: notice groups, phone eye, 战力与成就 rows, 30 a page, permanent, bag words and switch, kept custom art',
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
