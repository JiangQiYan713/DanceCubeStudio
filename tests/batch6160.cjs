'use strict';
/* 6.16.0: the real network state (the app's DCUpdate.network, not navigator.onLine) on 主页 and in the
   account picker (offline: only 游客查看); the guest's 概览; ratings and comments for a guest (read
   only); the merge window's clock (never 3:60) and BPM ×2. Invented data only; nothing leaves the test. */
process.env.DC_TEST_HOME = '1';
process.env.DC_TEST_CONSENT = '1';
const assert = require('node:assert/strict');
const { w, doc, until } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);

const official = [];
const harnessFetch = w.fetch;
w.fetch = async (input, init = {}) => {
  const url = new URL(String(input), w.location.href);
  if (url.hostname !== 'dancedemo.shenghuayule.com') return harnessFetch(input, init);
  official.push({ url, method: init.method || 'GET', headers: init.headers || {} });
  const json = (v) => new w.Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
  if (url.pathname.endsWith('/GetReplies'))
    return json([{ TopicID: 5, UserID: 42, UserName: '玩家甲', Content: '好谱', LikeCount: 3, Score: 5 }]);
  if (url.pathname.endsWith('/GetScoreStat')) return json({ Score: 4.5, Count: 2, List: [] });
  return json([]);
};

(async () => {
  await until(() => w.DCPages && w.DCNet, 'app');
  let net = 'online';
  w.DCUpdate = Object.assign(w.DCUpdate || {}, { network: () => net });
  const home = () => $('homeNet').textContent.trim();
  w.DCNetChanged();
  assert.equal(home(), '在线');
  net = 'offline';
  w.DCNetChanged();
  assert.equal(home(), '离线', 'the app says offline although navigator.onLine is true');
  assert($('homeNet').classList.contains('offline'));
  assert($('homeNet').querySelector('svg'), 'the icon stays');
  net = 'limited';
  w.DCNetChanged();
  assert.equal(home(), '网络受限');

  // Offline: saved accounts and a new login wait; 游客查看 opens.
  net = 'offline';
  w.DCNetChanged();
  $('accountBtn').click();
  await until(() => $('accountPicker'), 'picker');
  assert.equal($('accountAdd').disabled, true, 'no login without a network');
  assert.equal($('accountGuest').disabled, false);
  assert.match($('accountPicker').textContent, /只能以游客身份进入/);
  net = 'online';
  w.DCNetChanged();
  await until(() => $('accountAdd') && !$('accountAdd').disabled, 'the picker follows the network');
  $('accountGuest').click();
  await until(() => doc.querySelector('[data-guest-go]'), 'guest overview');
  assert.equal(doc.querySelector('[data-account-tab="overview"]').hidden, false, '概览 for a guest');
  assert.equal(doc.querySelector('[data-account-tab="people"]').hidden, true, 'search needs a login (401)');
  assert.match($('accountBody').textContent, /玩家 \/ 战队搜索/);

  // The account window's groups (6.16.0).
  const group = (key) =>
    doc
      .querySelector('[data-account-tab="' + key + '"]')
      .closest('.account-tab-group')
      .querySelector('h3').textContent;
  assert.equal(group('people'), '官方数据');
  assert.equal(group('favorites'), '我的');
  assert.equal(group('orders'), '我的');
  assert.match(doc.querySelector('[data-account-tab="published"]').textContent, /创作者中心/);

  // Ratings and comments are public: a guest reads them, without a token, and cannot like or open players.
  const box = doc.createElement('section');
  doc.body.append(box);
  official.length = 0;
  await w.DCAccountFeedback.render({
    box,
    musicId: 9,
    info: { IsPlayed: false },
    userId: '',
    request: async (path, options = {}) => {
      const r = await w.fetch('https://dancedemo.shenghuayule.com/Dance' + path, options);
      return r.json();
    },
    esc: (v) => String(v).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    isCurrent: () => true,
  });
  await until(() => box.querySelector('.comment'), 'comments');
  assert.match(box.textContent, /好谱/);
  assert(box.querySelector('[data-comment-like]').disabled, 'no like for a guest');
  assert(box.querySelector('[data-comment-user]').disabled, 'no player page for a guest');
  assert.match(box.textContent, /游客模式只能查看评分与评论/);
  box.remove();

  // Going online again: a new login asks the official service first (one HEAD), then shows the form.
  official.length = 0;
  w.DCAccount.open();
  await until(() => $('accountAdd'), 'picker again');
  $('accountAdd').click();
  await until(() => official.some((r) => r.method === 'HEAD'), 'reachability check');
  assert(official.every((r) => !('Authorization' in r.headers)));

  // The merge window's clock and tempo check.
  assert.equal(w.__qa.mergeClock(239.96), '4:00.0', 'never 3:60');
  assert.equal(w.__qa.mergeClock(235.81), '3:55.8');
  assert.equal(w.__qa.mergeClock(59.97), '1:00.0');
  assert.equal(w.__qa.mergeClock(null), '无法读取');
  assert.equal(w.__qa.mergeBpm(230, 115).ok, true, 'half the tempo is the same music');
  assert.match(w.__qa.mergeBpm(115, 230).note, /2 倍/);
  assert.equal(w.__qa.mergeBpm(230, 200).ok, false);
  console.log('batch6160 ok');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
