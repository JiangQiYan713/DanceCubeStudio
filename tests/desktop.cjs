'use strict';
/* 6.21.3 Windows client (desktop/): a shell that downloads the site when first opened, which copy is used, downloads checked against files.json,
   stopping and failures leave the old code, paths stay inside the site, the check answers like the Android
   client; the main process keeps everything next to the exe. */
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { createHash } = require('node:crypto'),
  D = require('../desktop/site.js');
const hash = (x) => createHash('sha256').update(x).digest('hex'),
  dir = fs.mkdtempSync(path.join(process.env.DC_TEST_OUTPUT || os.tmpdir(), 'desktop-'));

/** A small published site: { path: bytes } with files.json. */
function published(version, files) {
  const all = { 'index.html': 'page ' + version, ...files };
  all['files.json'] = JSON.stringify({
    format: 'dc-files-1',
    version,
    files: Object.entries(all).map(([p, d]) => ({ path: p, size: Buffer.byteLength(d), sha256: hash(d) })),
  });
  return all;
}
function put(root, files) {
  for (const [name, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), data);
  }
}
const same = { 'js/同.js': 'unchanged', 'img/a b.png': 'picture' },
  spare = path.join(dir, 'resources/site'),
  home = path.join(dir, 'data');
let data = home;
fs.mkdirSync(data, { recursive: true });
const REFS = {
  first: published('6.21.2', { ...same, 'js/a.js': 'old' }),
  new: published('6.21.3', { ...same, 'js/a.js': 'new', 'js/b.js': 'added' }),
  'v6.20.0-android': published('6.20.0', { ...same, 'js/a.js': 'older' }),
};
let asked = [],
  answer = null;
const get = async (url) => {
  asked.push(url);
  const special = answer?.(url);
  if (special !== undefined && special !== null) return special;
  const m = /(?:DanceCubeStudio[@/])([^/]+)\/dist\/(.+)$/.exec(url),
    file = m && REFS[m[1]]?.[decodeURIComponent(m[2])];
  if (file === undefined || file === null) throw Error('HTTP 404');
  return Buffer.from(file);
};
const open = (app = '6.21.2') => new D.Site({ data, app, spare }),
  read = (site, name) => {
    const f = D.fileOf(site.root, '/' + name);
    return f && fs.readFileSync(f, 'utf8');
  };

(async () => {
  let site = open();
  // Nothing is shipped: the first start downloads all of it. What a failed try fetched is kept for the next.
  assert.equal(site.root, null);
  answer = (url) => (/js\/a\.js$/.test(url) ? Buffer.from('evi') : null);
  await assert.rejects(site.install({ ref: 'first', get }), /js\/a\.js 下载失败/);
  assert.equal(open().root, null);
  site.tidy();
  answer = null;
  asked = [];
  assert.equal(await site.install({ ref: 'first', get }), '6.21.2');
  assert(asked.some((u) => u.endsWith('/js/a.js')) && !asked.some((u) => u.endsWith('/index.html')));
  // Complete: an incomplete copy is not opened, and its good files are used again.
  const broken = path.join(site.root, 'js/a.js');
  fs.rmSync(broken);
  site = open();
  assert.equal(site.root, null);
  asked = [];
  await site.install({ ref: 'first', get });
  assert.equal(asked.length, 2, 'the list and the missing file');
  site = open();
  site.tidy();
  assert.equal(site.version, '6.21.2');
  asked = [];
  assert.equal(read(site, ''), 'page 6.21.2');
  for (const bad of [
    '../data/x',
    '..%2f..%2fsecret',
    'a\\b',
    'c:/x',
    'js//a.js',
    'js/./a.js',
    '%',
    'js',
    'x.',
    'files.json::$DATA',
  ])
    assert.equal(D.fileOf(site.root, '/' + bad), null, bad);

  // An update takes only what changed, and survives a restart.
  assert.equal(await site.install({ ref: 'new', get }), '6.21.3');
  assert.deepEqual(asked.map((u) => u.split('/dist/')[1]).sort(), [
    'files.json',
    'index.html',
    'js/a.js',
    'js/b.js',
  ]);
  site = open();
  assert.equal(site.version, '6.21.3');
  assert.equal(read(site, 'js/a.js'), 'new');
  assert.equal(read(site, 'js/%E5%90%8C.js'), 'unchanged');

  // A changed file from a node is refused and the next node asked; one that stays wrong leaves the old code.
  const kept = site.root;
  answer = (url) => (/js\/a\.js$/.test(url) && url.startsWith('https://raw.') ? Buffer.from('evi') : null);
  assert.equal(await site.install({ ref: 'v6.20.0-android', picked: true, get }), '6.20.0');
  assert.equal(read(site, 'js/a.js'), 'older');
  site.tidy(); // (else the good file is taken from the copy before)
  answer = (url) => (/js\/a\.js$/.test(url) ? Buffer.from('evi') : null);
  await assert.rejects(site.install({ ref: 'new', get }), /js\/a\.js 下载失败/);
  assert.equal(site.version, '6.20.0');
  const stop = new AbortController();
  answer = (url) => (/js\/a\.js$/.test(url) ? (stop.abort(), null) : null);
  await assert.rejects(site.install({ ref: 'new', get, signal: stop.signal }));
  answer = null;
  // a rollback stays, also with the next client
  assert.equal(open().version, '6.20.0');
  assert.equal(open('6.21.4').version, '6.20.0');
  site = open();
  site.tidy();
  assert.deepEqual(fs.readdirSync(site.store), [path.basename(site.root)]);
  assert(!fs.existsSync(kept));
  fs.writeFileSync(
    path.join(data, 'code.json'),
    '{"folder":"..","version":"9.9.9","picked":true,"app":"6.21.2"}',
  );
  assert.equal(open().version, '6.20.0', 'a broken pointer: the complete copy that is there');

  // The site inside the 6.21.2 client is used instead of downloading it again, then removed.
  const old = data;
  data = path.join(dir, 'upgrade');
  put(spare, REFS.new);
  site = open();
  assert.equal(site.root, null);
  asked = [];
  assert.equal(await site.install({ ref: 'new', get }), '6.21.3');
  assert.equal(asked.length, 1);
  site.tidy();
  assert(!fs.existsSync(spare));
  data = old;

  // The list of files: a proxy alone is not believed, two that agree are; bad names are refused.
  const proxies = (n) => (url) => {
    if (!/files\.json$/.test(url)) return null;
    if (/^https:\/\/(raw|cdn|fastly|gcore)\./.test(url)) throw Error('blocked');
    if (++count > n) throw Error('blocked');
    return null;
  };
  let count = 0;
  answer = proxies(1);
  await assert.rejects(open().install({ ref: 'new', get }), /无法连接/);
  count = 0;
  answer = proxies(2);
  assert.equal(await open().install({ ref: 'new', get }), '6.21.3');
  answer = null;
  for (const name of ['../x', 'a:b', 'C:\\x', 'dir./x', ''])
    assert.throws(() =>
      D.manifest(
        JSON.stringify({
          format: 'dc-files-1',
          version: '1.0.0',
          files: [{ path: name, size: 1, sha256: hash('') }],
        }),
      ),
    );

  // The check: newest code and client, Android's needs left out
  const sha = 'a'.repeat(40),
    desktop = { version: '6.21.2', tag: 'v6.21.2-android', size: 5, sha256: hash('z') };
  const texts = {
    VERSION: '6.21.3\n',
    'android/history.json': JSON.stringify({
      releases: [
        { version: '6.21.3', ref: 'v6.21.3', minApp: 62103, client: true },
        { version: '6.21.2', ref: 'v6.21.2-android', prerelease: true, desktop },
        { version: '6.9.0', ref: 'v6.9.0' },
        { version: '6.21.1', ref: 'javascript:x' },
      ],
    }),
  };
  const result = await D.check({
    get: async (url) => {
      if (url.startsWith('https://api.')) return Buffer.from(JSON.stringify({ sha }));
      const name = url.split(sha + '/')[1];
      if (!texts[name]) throw Error('HTTP 404');
      return Buffer.from(texts[name]);
    },
  });
  assert.equal(result.site, '6.21.3');
  assert.equal(result.ref, sha);
  assert.deepEqual(result.app, { version: '6.21.2', code: 62102, size: 5, tag: 'v6.21.2-android' });
  assert.deepEqual(
    result.history.map((r) => [r.version, r.minApp, r.client]),
    [
      ['6.21.3', 0, false],
      ['6.21.2', 0, true],
    ],
  );
  require('../dist/js/settings/update-center.js');
  const C = globalThis.DCUpdateCenter,
    plan = C.plan({ app: '6.21.2', appCode: 62102, site: '6.21.2', client: 'windows' }, result);
  assert(plan.canSite && !plan.needsApp && !plan.appNewer);
  assert.equal(C.clientName({ client: 'windows' }), 'Windows 客户端');
  assert.equal(C.clientName({}), '安卓客户端');

  // The main process: data next to the exe, set before anything is written; the page stays sandboxed.
  const main = fs.readFileSync(path.join(__dirname, '../desktop/main.js'), 'utf8');
  assert.match(main, /path\.join\(path\.dirname\(process\.execPath\), 'data'\)/);
  assert(main.indexOf("setPath('userData'") < main.indexOf('requestSingleInstanceLock'));
  assert.match(main, /sandbox: true,\s*nodeIntegration: false/);
  const build = fs.readFileSync(path.join(__dirname, '../tools/desktop-build.cjs'), 'utf8');
  assert(!/'dist'/.test(build), 'the site is not packed');
  const icon = fs.readFileSync(path.join(__dirname, '../desktop/icon.ico'));
  assert.equal(icon.readUInt16LE(2), 1);
  console.log(
    'PASS Windows client: first download and resuming, verified downloads, stop / failure / rollback, paths, check.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
