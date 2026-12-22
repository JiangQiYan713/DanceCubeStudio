'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM('<div id="body"></div>', {
    runScripts: 'outside-only',
    url: 'https://fixture.invalid/',
  }),
  w = dom.window,
  d = w.document;
for (const name of ['core', 'account-core', 'account-people'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const P = w.DCAccountPeople,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
for (const keyword of ['小雾', 'Club Night 日本語', '123', "O'Neil", 'A&B + ? #']) {
  const plan = P.searchPlan({ query: ' ' + keyword + ' ' });
  assert.equal(plan.params.keyword, keyword);
  assert.equal(plan.direct, false);
  const u = new URL('https://fixture.invalid' + plan.path);
  for (const [k, v] of Object.entries(plan.params)) u.searchParams.set(k, v);
  assert.equal(u.searchParams.get('keyword'), keyword);
}
assert.equal(P.searchPlan({ query: '雾', type: 'all' }).params.type, 0);
assert.equal(P.searchPlan({ query: '123', mode: 'id' }).params.userId, 123);
assert.throws(() => P.searchPlan({ query: ' ', mode: 'keyword' }));
assert.throws(() => P.searchPlan({ query: '1', type: 'all', mode: 'id' }));
const plan = P.searchPlan({ query: '雾' }),
  row = { ID: 7, Type: 1, Name: '小雾' };
assert(P.searchPage({ List: [row] }, plan).hasMore, 'short pages continue until official empty page');
assert(!P.searchPage({ List: [] }, plan).hasMore);
assert(!P.searchPage({ List: [row], RecordCount: 1 }, plan).hasMore);
assert.equal(P.searchPage({ List: [row, row, { ID: 8, Type: 2 }, null] }, plan).items.length, 1);
assert.throws(() => P.searchPage({ Message: 'unexpected' }, plan));
const pending = [],
  messages = [];
const request = (url, options) =>
  new Promise((resolve, reject) => pending.push({ url, options, resolve, reject }));
const tick = () => new Promise((r) => setImmediate(r));
const $ = (id) => d.getElementById(id);
(async () => {
  await P.render({
    request,
    esc,
    body: () => $('body'),
    status: (s) => messages.push(s),
    isCurrent: () => true,
  });
  // Since 6.7.0 the page starts with 精确 ID, because the official search accepts only IDs now.
  assert.equal($('peopleMode').value, 'id');
  $('peopleMode').value = 'keyword';
  const query = (value) => {
    $('peopleQuery').value = value;
    $('peopleQuery').dispatchEvent(new w.Event('input'));
    $('peopleForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
  };
  query('雾');
  assert.equal(pending[0].url, '/api/Common/Search');
  assert.equal(pending[0].options.params.keyword, '雾');
  pending[0].resolve({ List: [{ ...row, Name: '小雾<script>boom</script>' }] });
  await tick();
  assert($('peopleResults').textContent.includes('小雾<script>'));
  assert(!$('peopleResults').querySelector('script'));
  assert.equal($('peopleResults').querySelector('mark').textContent, '雾');
  assert(!$('peopleNext').disabled);
  $('peopleNext').click();
  assert.equal(pending[1].options.params.page, 2);
  assert.equal(pending[1].options.params.keyword, '雾');
  pending[1].resolve({ List: [] });
  await tick();
  assert($('peopleNext').disabled);
  assert(!$('peoplePrev').disabled);
  $('peoplePrev').click();
  assert.equal(pending[2].options.params.page, 1);
  pending[2].resolve({ List: [row] });
  await tick();
  query('旧');
  const old = pending[3];
  query('新');
  assert(old.options.signal.aborted);
  pending[4].resolve({ List: [{ ID: 9, Type: 1, Name: '新玩家' }] });
  await tick();
  old.resolve({ List: [{ ID: 10, Type: 1, Name: '旧玩家' }] });
  await tick();
  assert($('peopleResults').textContent.includes('新玩家'));
  assert(!$('peopleResults').textContent.includes('旧玩家'));
  $('peopleType').value = 'all';
  $('peopleType').dispatchEvent(new w.Event('change'));
  assert($('peopleNext').disabled);
  $('peopleForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
  assert.equal(pending[5].options.params.type, 0);
  pending[5].resolve({
    List: [
      { ID: 9, Type: 1, Name: '新玩家' },
      { ID: 9, Type: 2, Name: '新战队' },
    ],
    RecordCount: 2,
  });
  await tick();
  assert.equal($('peopleResults').querySelectorAll('button').length, 2);
  assert($('peopleResults').textContent.includes('战队'));
  $('peopleResults').querySelectorAll('button')[1].click();
  assert.equal(pending[6].url, '/api/Team/GetTeamInfo');
  pending[6].resolve({ TeamID: 9, TeamName: '新战队' });
  await tick();
  assert($('peopleProfile').textContent.includes('新战队'));
  query('失败');
  pending[7].reject(Error('网络暂不可用'));
  await tick();
  assert($('peoplePage').textContent.includes('请求失败'));
  $('peopleRetry').click();
  assert.equal(pending[8].options.params.keyword, '失败');
  pending[8].resolve({ List: [] });
  await tick();
  assert($('peopleResults').textContent.includes('没有找到匹配项'));
  query('格式');
  pending[9].resolve({ Message: 'wrong shape' });
  await tick();
  assert($('peopleResults').textContent.includes('格式无法识别'));
  query('   ');
  assert.equal(pending.length, 10);
  assert(messages.at(-1).includes('请输入'));
  $('peopleType').value = 'player';
  $('peopleMode').value = 'id';
  query('42');
  assert.equal(pending[10].url, '/api/User/GetInfo');
  pending[10].resolve({ UserID: 42, UserName: '精确玩家', IsPrivate: true });
  await tick();
  assert($('peopleProfile').textContent.includes('精确玩家'));
  assert(!$('peopleNext').isConnected || $('peopleNext').disabled);
  console.log(
    'PASS 4.0.3 keyword/name/ID/all-types, encoding, short/empty/total pagination, deduplication, escaped highlight, stale response/abort, filter reset, detail routing, retry and malformed-response UI.',
  );
  dom.window.close();
})().catch((e) => {
  console.error(e);
  dom.window.close();
  process.exitCode = 1;
});
