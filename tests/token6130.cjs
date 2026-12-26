'use strict';
const distFile = require('./dist-file.cjs');
/* 6.13.0 官方账号 → Token 刷新, with an invented official service: 立即刷新 renews with the refresh token,
   each renewal (by hand or automatic) is recorded with its result and new end dates and never with a token,
   and a refusal is recorded as a failure. Invented data only. */
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM(
    '<button id="accountBtn"></button><dialog id="modal"><div id="modalBody"></div></dialog>',
    { url: 'https://fixture.invalid/', runScripts: 'outside-only' },
  ),
  w = dom.window,
  doc = w.document,
  calls = [];
Object.assign(w, { TextEncoder, TextDecoder, Response, Blob, File, FormData, AbortSignal });
let answer = 'ok';
w.fetch = async (input, options = {}) => {
  const url = new URL(input);
  calls.push({ path: url.pathname, body: String(options.body || '') });
  if (url.pathname.endsWith('/token')) {
    if (answer === 'refuse-after-other') {
      // 6.18.3: another tab renewed in the meantime and saved its new refresh token; this one is refused.
      const saved = JSON.parse(w.localStorage.getItem('dc-studio-accounts-v2'));
      for (const row of saved.list) row.refresh = 'o'.repeat(32);
      w.localStorage.setItem('dc-studio-accounts-v2', JSON.stringify(saved));
    }
    if (answer === 'refuse' || answer === 'refuse-after-other')
      return new Response(JSON.stringify({ error: 'invalid_grant' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    return new Response(
      JSON.stringify({
        access_token: 'fixture-renewed-' + calls.length,
        expires_in: 2591999,
        refresh_token: 'n'.repeat(32),
        refreshTokenExpriesIn: '21600',
        userId: '1',
      }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  }
  return new Response(JSON.stringify({}), { headers: { 'Content-Type': 'application/json' } });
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
  'account',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const e = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const store = new w.DCAccountStore.Accounts(w.localStorage);
store.save({
  access_token: 'fixture-only-not-a-real-account',
  expires_in: 20 * 86400,
  refresh_token: 'r'.repeat(32),
  refreshTokenExpriesIn: '21600',
  userId: '1',
});
const toasts = [];
w.DCAccount.init({
  esc: e,
  header: (t) => '<h3>' + e(t) + '</h3>',
  openModal: (html) => {
    doc.getElementById('modalBody').innerHTML = html;
    doc.getElementById('modal').open = true;
  },
  toast: (t) => toasts.push(t),
  legal() {},
  previewCursor: async () => {},
  canEdit: () => true,
  download() {},
  saveImage() {},
  loadPackage: async () => 1,
});
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, message) {
  const start = Date.now();
  while (Date.now() - start < 10000) {
    if (test()) return;
    await delay(20);
  }
  throw Error('Timeout: ' + message);
}
const log = () => JSON.parse(w.localStorage.getItem('dc-studio-token-log') || '{}');
(async () => {
  try {
    // Twenty days left: nothing is renewed in the background.
    await delay(50);
    assert.equal(calls.filter((c) => c.path.endsWith('/token')).length, 0);
    w.DCAccount.open();
    // 6.14.0: the window in the middle says how each login stands.
    assert(doc.querySelector('.account-picker-panel #accountPickerClose'));
    assert.match(doc.querySelector('.account-picker-row .session-state').textContent, /登录有效 · 至/);
    doc.querySelector('[data-account-open]').click();
    await until(
      () => doc.getElementById('accountToken'),
      'hero: ' + doc.getElementById('accountHero')?.innerHTML,
    );
    doc.getElementById('accountToken').click();
    assert.match(doc.getElementById('modalBody').textContent, /登录令牌有效至/);
    assert.match(doc.getElementById('modalBody').textContent, /还没有刷新记录/);
    // 6.18.4 唯一刷新设备: off by default — no automatic renewal on this device until it is ticked.
    const here = doc.getElementById('tokenRenewHere');
    assert(here && !here.checked, 'not the renewing device by default');
    here.checked = true;
    here.dispatchEvent(new w.Event('change'));
    assert(Object.values(JSON.parse(w.localStorage.getItem('dc-studio-renew-here'))).includes(true));
    here.checked = false;
    here.dispatchEvent(new w.Event('change'));
    assert.deepEqual(JSON.parse(w.localStorage.getItem('dc-studio-renew-here')), {});
    assert.match(doc.getElementById('modalBody').textContent, /唯一刷新登录的设备/);

    // 立即刷新: the refresh token is sent, the new dates are shown and recorded.
    doc.getElementById('tokenRenew').click();
    await until(() => /成功 · 手动/.test(doc.getElementById('modalBody').textContent), 'manual renewal');
    const sent = calls.find((c) => c.path.endsWith('/token'));
    assert.match(sent.body, /grant_type=refresh_token/);
    assert.match(sent.body, /refresh_token=r{32}/);
    const key = store.activeKey || Object.keys(log())[0],
      [first] = log()[key];
    assert.equal(first.ok, true);
    assert.equal(first.how, 'manual');
    assert(first.expiresAt - first.at > 29 * 86400000, '30 days after the renewal');
    assert(first.refreshExpiresAt > first.at);
    assert(first.before.expiresAt > 0, 'the old end date is kept for comparison');
    // 6.15.0: the lifetimes vary between answers, so the official values are kept and shown as they came.
    assert.deepEqual(
      { expiresIn: first.official.expiresIn, refreshMinutes: first.official.refreshMinutes },
      { expiresIn: 2591999, refreshMinutes: 21600 },
    );
    assert.match(doc.getElementById('modalBody').textContent, /官方返回：登录令牌 2591999 秒（30 天）/);
    assert.match(doc.getElementById('modalBody').textContent, /刷新令牌 21600 分钟（15 天）/);
    assert.match(doc.getElementById('modalBody').textContent, /以官方每次返回的为准/);
    assert(!JSON.stringify(log()).includes('fixture-renewed'), 'no token in the record');
    assert(!JSON.stringify(log()).includes('nnnn'), 'no refresh token in the record');
    assert(toasts.includes('已刷新登录令牌'));

    // 6.18.3 several tabs: refused because another tab renewed first — its new refresh token is kept and
    // nothing is recorded as a failure.
    const saved = () => JSON.parse(w.localStorage.getItem('dc-studio-accounts-v2')),
      tokenCalls = () => calls.filter((c) => c.path.endsWith('/token')).length;
    answer = 'refuse-after-other';
    let n = tokenCalls();
    doc.getElementById('tokenRenew').click();
    await until(() => tokenCalls() > n, 'renewal sent');
    await delay(80);
    assert.equal(saved().list[0].refresh, 'o'.repeat(32), "the other tab's token is kept");
    assert.equal(log()[key].length, 1, 'no failure recorded');
    // … and when another tab has already renewed, nothing is sent: the saved login is used.
    const ahead = saved();
    for (const row of ahead.list) ((row.refresh = 'p'.repeat(32)), (row.expiresAt += 86400000));
    w.localStorage.setItem('dc-studio-accounts-v2', JSON.stringify(ahead));
    n = tokenCalls();
    doc.getElementById('tokenRenew').click();
    await until(
      () => /另一个页面刚刚已刷新/.test(doc.getElementById('modalBody').textContent),
      'renewed elsewhere',
    );
    assert.equal(tokenCalls(), n, 'no second renewal sent');
    assert.match(doc.getElementById('modalBody').textContent, /只有最新的刷新令牌有效/);

    // A refusal is recorded as a failure, and the refresh token is dropped.
    answer = 'refuse';
    doc.getElementById('tokenRenew').click();
    await until(() => /失败 · 手动/.test(doc.getElementById('modalBody').textContent), 'refused renewal');
    assert.equal(log()[key][0].ok, false);
    assert.match(log()[key][0].error, /重新登录/);
    assert.match(log()[key][0].error, /别的设备、官方 App 或另一个页面/);
    assert.equal(log()[key].length, 3);
    assert(doc.getElementById('tokenRenew').disabled, 'no refresh token left');
    console.log('PASS Token 刷新: renewal by hand, history with end dates and no token, refusal (6.13.0).');
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
