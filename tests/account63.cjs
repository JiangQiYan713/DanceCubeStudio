'use strict';
const distFile = require('./dist-file.cjs');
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
  for (const name of ['core', 'account-core']) w.eval(fs.readFileSync(distFile(name), 'utf8'));
  return w;
}

(async () => {
  /* Machine login: the scanned text goes out as it is, once, as qrCode. */
  const w = page();
  for (const name of ['account-scan', 'account-records']) w.eval(fs.readFileSync(distFile(name), 'utf8'));
  const plan = w.DCAccountScan.loginPlan('  http://a.invalid/?x=1&y=测试 ');
  assert.equal(plan.path, '/api/Machine/AppLogin');
  assert.equal(plan.params.qrCode, 'http://a.invalid/?x=1&y=测试');
  assert.throws(() => w.DCAccountScan.loginPlan('  '));
  assert.throws(() => w.DCAccountScan.loginPlan('x'.repeat(5000)));

  /* Field names of the official answers, with invented values. */
  const R = w.DCAccountRecords,
    h = { esc: (s) => String(s).replace(/</g, '&lt;') },
    play = {
      MusicID: 1,
      MusicName: '<b>歌',
      MusicLev: 104,
      MusicLevel: 16,
      PlayerPercent: 9500,
      PlayerScore: 123000,
      ComboCount: 5,
      PlayerPerfect: 90,
      PlayerMiss: 0,
      RecordTime: '2026-01-02 03:04:05',
    };
  const row = R.playRow(play, 0, h);
  assert(
    row.includes('95.00%') && row.includes('123,000') && row.includes('大师秀 16') && row.includes('全连'),
  );
  assert(row.includes('&lt;b>歌') && row.includes('Miss') && !row.includes('<img'));
  assert(
    R.playRow({ ...play, PicPath: 'https://dancedemo.shenghuayule.com/a.png' }, 0, h).includes('<img'),
    'custom charts show their cover',
  );
  assert(
    !R.playRow({ ...play, OwnerType: 1, PicPath: 'https://dancedemo.shenghuayule.com/a.png' }, 0, h).includes(
      '<img',
    ),
    'a song sharing its number with a custom chart does not borrow the cover',
  );
  assert(R.recentSummary([play, { ...play, PlayerPercent: 8500, PlayerMiss: 2 }]).includes('90.00%'));
  const [song] = R.songs([
    {
      MusicID: 7,
      Name: '歌',
      OwnerType: 2,
      ItemRankList: [
        { ...play, MusicLev: 13, MusicRanking: 12 },
        { ...play, MusicLev: 15 },
      ],
    },
  ]);
  assert.deepEqual(
    [...song.records].map((r) => r.MusicLev),
    [15, 13],
    'hard difficulties first',
  );
  const best = R.songCard(song, 0, h);
  assert(best.includes('传奇 16') && best.includes('专家 16') && best.includes('全国第 12'));

  /* Ratings and comments: numbers are bounded, markup of others becomes plain text. */
  for (const name of ['account-feedback']) w.eval(fs.readFileSync(distFile(name), 'utf8'));
  const F = w.DCAccountFeedback;
  assert.equal(
    F.plain('<p>好<script>x</script></p><p>谱<img src=x onerror="window.hit=1"><br>面</p>').replace(
      /\n+/g,
      '|',
    ),
    '好|谱|面',
  );
  assert(!w.hit);
  const rating = F.stat({
    Score: 4.5,
    Count: 10,
    List: [
      { Score: '5', Percent: 0.75 },
      { Score: '1', Percent: 9 },
    ],
  });
  assert.equal(rating.share[0][1], 0.75);
  assert.equal(rating.share[4][1], 1);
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
  for (const [, icon] of fs.readFileSync(distFile('account-page'), 'utf8').matchAll(/'(i-[\w-]+)'/g))
    assert(ids.has(icon), icon);

  /* The layout preview keeps the zones even when the game will hide them. */
  assert(
    /function drawLayout[\s\S]*?drawPads\([^)]*showPads: true/.test(
      fs.readFileSync(distFile('play-lab'), 'utf8'),
    ),
  );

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
  fake.eval(fs.readFileSync(distFile('account-store'), 'utf8'));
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
