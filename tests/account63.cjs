'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { spawn } = require('node:child_process'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const root = path.join(__dirname, '..'),
  read = (file) => fs.readFileSync(path.join(root, file), 'utf8'),
  html = read('dist/index.html');
function page() {
  const w = new JSDOM('<body></body>', { url: 'http://localhost:8965/', runScripts: 'outside-only' }).window;
  Object.assign(w, { Response, TextEncoder, TextDecoder });
  w.console = { ...console, info() {} };
  for (const name of ['core', 'account-core']) w.eval(read(`dist/${name}.js`));
  return w;
}

(async () => {
  /* Machine login: the scanned text goes out as it is, once, as qrCode. */
  const w = page();
  for (const name of ['account-scan', 'account-records']) w.eval(read(`dist/${name}.js`));
  const plan = w.DCAccountScan.loginPlan('  http://a.invalid/?x=1&y=测试 ');
  assert.equal(plan.path, '/api/Machine/AppLogin');
  assert.equal(plan.params.qrCode, 'http://a.invalid/?x=1&y=测试');
  assert.throws(() => w.DCAccountScan.loginPlan('  '));
  assert.throws(() => w.DCAccountScan.loginPlan('x'.repeat(5000)));

  /* Field names of the official answers, with invented values. */
  const R = w.DCAccountRecords,
    h = {
      esc: (s) => String(s).replace(/</g, '&lt;'),
      artwork: () => '',
      difficultyTags: (item) => 'slot' + item.MusicLevNew,
    };
  const card = R.scoreCards(
    [
      {
        MusicID: 1,
        MusicName: '<b>歌',
        MusicLev: 104,
        PlayerPercent: 9500,
        PlayerScore: 123000,
        ComboCount: 5,
        PlayerMiss: 0,
      },
    ],
    h,
  );
  assert(card.includes('95.00%') && card.includes('123,000') && card.includes('slot104'));
  assert(card.includes('&lt;b>歌') && card.includes('Miss'));
  assert.equal(R.SONG_GROUPS.length, 6);
  const order = R.orderCards(
    [{ GoodsName: '歌', Price: 300, AccountItemType: 2, x: { OrderStatusText: '支付成功' } }],
    h,
  );
  assert(order.includes('300金币') && order.includes('支付成功'));

  /* Every element the scripts look up by a fixed id at load time exists. */
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const file of fs.readdirSync(path.join(root, 'dist/app')))
    for (const [, id] of read('dist/app/' + file).matchAll(/^\$\('([\w-]+)'\)/gm))
      assert(ids.has(id), `${file}: #${id} is missing in index.html`);
  for (const [, icon] of html.matchAll(/href="#(i-[\w-]+)"/g)) assert(ids.has(icon), icon);
  for (const [, icon] of read('dist/account-page.js').matchAll(/'(i-[\w-]+)'/g)) assert(ids.has(icon), icon);

  /* The layout preview keeps the zones even when the game will hide them. */
  assert(/function drawLayout[\s\S]*?drawPads\([^)]*showPads: true/.test(read('dist/play-lab.js')));

  /* Fake accounts: development only, and nothing leaves the computer. */
  const shipped = fs
    .readdirSync(path.join(root, 'dist'), { recursive: true })
    .map(String)
    .filter((f) => /\.(js|html|css|json)$/.test(f));
  for (const file of shipped)
    assert(!/fakeuser/i.test(file + read('dist/' + file)), file + ' mentions fakeuser');
  const fake = page(),
    outside = [];
  fake.fetch = async (url) => (outside.push(String(url)), new Response(''));
  fake.eval(read('dev/fakeuser/fakeuser.js'));
  fake.eval(read('dist/account-store.js'));
  const store = new fake.DCAccountStore.Accounts(fake.localStorage),
    get = (url, token) =>
      fake.fetch('https://dancedemo.shenghuayule.com/Dance' + url, {
        headers: token ? { Authorization: 'bearer ' + token } : {},
      });
  assert.equal(store.list().length, 2);
  const token = store.read().token;
  assert.equal((await (await get('/api/User/GetInfo', token)).json()).UserID, 900001);
  assert.equal((await get('/api/User/GetInfo')).status, 401);
  assert.equal((await get('/api/User/NotThere', token)).status, 501);
  assert.equal((await get('/api/Machine/AppLogin?qrCode=abc', token)).status, 200);
  assert.equal((await get('/api/Machine/AppLogin?qrCode=expired', token)).status, 400);
  assert.deepEqual(outside, []);

  /* The switch of the local server: off by default. */
  for (const [args, on] of [
    [['18971'], false],
    [['--fakeuser', '18972'], true],
  ]) {
    const server = spawn(process.execPath, [path.join(root, 'tools/serve.cjs'), ...args], { stdio: 'pipe' });
    try {
      await new Promise(
        (resolve, reject) => (server.stdout.once('data', resolve), server.once('exit', reject)),
      );
      const base = `http://127.0.0.1:${args.at(-1)}/`;
      assert.equal((await (await fetch(base)).text()).includes('__fakeuser.js'), on);
      assert.equal((await fetch(base + '__fakeuser.js')).status, on ? 200 : 404);
      assert.equal((await fetch(base + '../dev/fakeuser/README.md')).status, 404);
    } finally {
      server.kill();
    }
  }
  console.log('PASS 6.3: machine login request, record cards, page elements, layout preview, fake accounts');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
