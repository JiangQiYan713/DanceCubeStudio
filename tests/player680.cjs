'use strict';
const distFile = require('./dist-file.cjs');
/* 6.8.0 player popup with invented official answers: profile without the phone number, best scores by the
   official categories (musicIndex = tab + 1), private players, and the three actions (private message, block /
   unblock, report with the official reasons), each sent only after confirming. */
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM('<body></body>', { url: 'https://fixture.invalid/', runScripts: 'outside-only' }),
  w = dom.window,
  doc = w.document;
for (const name of ['core', 'account-core', 'account-records', 'account-people', 'account-player'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const e = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  tick = async (n = 4) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  },
  plain = (x) => JSON.parse(JSON.stringify(x));

(async () => {
  const sent = [];
  const people = {
    474705: {
      UserID: 474705,
      UserName: '公开玩家',
      CityName: '福建福州',
      Phone: '13800000000',
      LvRatio: 2025,
      RankNation: 487,
      TeamID: 18,
      TeamName: '测试战队',
      IsPrivate: false,
      IsInBlackList: false,
    },
    441085: { UserID: 441085, UserName: '保密玩家', IsPrivate: true, IsInBlackList: false, Sex: 1 },
  };
  const request = async (path, o = {}) => {
    sent.push([path, o.method || 'GET', plain(o.params || null), plain(o.body || null)]);
    if (path === '/api/User/GetInfo') return { ...people[o.params.userId] };
    if (path === '/api/User/GetMyRankNew')
      return o.params.musicIndex === 2
        ? [
            {
              MusicID: 5672,
              Name: '爱如火',
              OwnerType: 1,
              ItemRankList: [
                { MusicLev: 14, PlayerScore: 84265, ComboCount: 843, PlayerPercent: 9996, PlayerMiss: 0 },
              ],
            },
          ]
        : [];
    return {};
  };
  let team = 0;
  const h = { request, esc: e, toast() {}, me: '900001', openTeam: (id) => (team = id) },
    P = w.DCAccountPlayer;
  P.open(h, 474705);
  await tick();
  const layer = () => doc.querySelector('.player-layer');
  assert(layer() && /公开玩家/.test(layer().textContent) && /福建福州/.test(layer().textContent));
  assert(!layer().textContent.includes('13800000000'), 'the phone number is never shown');
  assert.deepEqual(
    [...layer().querySelectorAll('[data-player-tab]')].map((b) => b.textContent),
    ['最新', '国语', '粤语', '韩文', '欧美', '其他'],
  );
  assert.deepEqual(sent.at(-1).slice(0, 3), [
    '/api/User/GetMyRankNew',
    'GET',
    { musicIndex: 1, userId: 474705 },
  ]);
  assert(/无数据返回/.test(layer().querySelector('#playerScores').textContent));
  layer().querySelector('[data-player-tab="1"]').click();
  await tick();
  assert(/爱如火/.test(layer().querySelector('#playerScores').textContent), 'scores of the second tab');
  assert(!sent.some(([p]) => p === '/api/User/GetLvRatioHistory'), 'no power history of others');

  // A message: asked first, then POST with ReceiverID and Content.
  layer().querySelector('[data-player-act="message"]').click();
  assert(!sent.some(([p]) => p === '/api/Message/SendMessage'));
  layer().querySelector('#playerMessage').value = '你好';
  layer().querySelector('[data-player-ok]').click();
  await tick();
  assert.deepEqual(sent.at(-1), [
    '/api/Message/SendMessage',
    'POST',
    null,
    { ReceiverID: 474705, Content: '你好' },
  ]);

  // Block, then unblock: PUT OperateRelation opType 1 / 2; no message button while blocked.
  layer().querySelector('[data-player-act="block"]').click();
  layer().querySelector('[data-player-ok]').click();
  await tick();
  assert.deepEqual(sent.at(-1).slice(0, 3), [
    '/api/User/OperateRelation',
    'PUT',
    { opType: 1, otherUserIDs: 474705 },
  ]);
  assert(!layer().querySelector('[data-player-act="message"]') && /已拉黑/.test(layer().textContent));
  layer().querySelector('[data-player-act="block"]').click();
  layer().querySelector('[data-player-ok]').click();
  await tick();
  assert.deepEqual(sent.at(-1).slice(0, 3), [
    '/api/User/OperateRelation',
    'PUT',
    { opType: 2, otherUserIDs: 474705 },
  ]);

  // Report: the official reasons; 其它 needs a text.
  layer().querySelector('[data-player-act="report"]').click();
  assert.deepEqual(
    [...layer().querySelectorAll('#playerReason option')].map((o) => o.textContent),
    ['广告', '色情低俗', '政治敏感', '违法暴力', '侵犯公民个人信息', '欺诈骗钱', '与事实不符', '其它'],
  );
  const reason = layer().querySelector('#playerReason');
  reason.value = '其它';
  reason.dispatchEvent(new w.Event('change'));
  const before = sent.length;
  layer().querySelector('[data-player-ok]').click();
  await tick();
  assert.equal(sent.length, before, 'nothing sent without a text');
  assert(/写明理由/.test(layer().querySelector('.player-ask-status').textContent));
  layer().querySelector('#playerReasonText').value = '冒用他人谱面';
  layer().querySelector('[data-player-ok]').click();
  await tick();
  assert.deepEqual(sent.at(-1).slice(0, 3), [
    '/api/User/ReportUser',
    'POST',
    { userId: 474705, content: '冒用他人谱面' },
  ]);

  // The team link closes the popup and opens the team.
  layer().querySelector('[data-player-team]').click();
  assert(!layer() && team === 18);

  // A private player: no scores asked, no message button; Esc closes.
  P.open(h, 441085);
  await tick();
  assert(/资料保密/.test(layer().textContent) && !layer().querySelector('[data-player-act="message"]'));
  assert(!layer().querySelector('#playerScores'));
  doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert(!layer());

  // One's own page: no actions.
  people[900001] = { UserID: 900001, UserName: '我', IsPrivate: false };
  P.open(h, 900001);
  await tick();
  assert(!layer().querySelector('[data-player-act]') && /你自己的账号/.test(layer().textContent));
  P.close();

  console.log(
    'PASS player popup: profile, scores by category, message, block, report, private players (6.8.0).',
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
