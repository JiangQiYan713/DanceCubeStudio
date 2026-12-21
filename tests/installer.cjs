'use strict';
const cp = require('node:child_process'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  http = require('node:http'),
  assert = require('node:assert/strict');
const pwsh = process.env.PWSH;
if (!pwsh) {
  console.log('SKIP: set PWSH to a PowerShell 7 executable to test the Windows launcher.');
  process.exit(77);
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-installer-')),
  script = path.resolve(__dirname, '../installer/Launch-Studio.ps1'),
  q = (s) => "'" + s.replaceAll("'", "''") + "'",
  run = (exe, args, opts = {}) =>
    cp.execFileSync(exe, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
(async () => {
  let server;
  try {
    const root = path.join(temp, 'site');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'index.html'), '你好 DanceCube');
    const audio = Buffer.from(Array.from({ length: 163840 }, (_, i) => i % 251));
    fs.writeFileSync(path.join(root, 'test.ogg'), audio);
    const net = require('node:net'),
      port = await new Promise((resolve) => {
        const probe = net.createServer().listen(0, '127.0.0.1', () => {
          const p = probe.address().port;
          probe.close(() => resolve(p));
        });
      });
    server = cp.spawn(
      pwsh,
      ['-NoProfile', '-Command', `. ${q(script)}; Start-StudioServer ${q(root)} ${port} $false`],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let errors = '';
    server.stderr.on('data', (b) => (errors += b));
    const request = (url, opts = {}) =>
      new Promise((resolve, reject) => {
        const r = http.request({ hostname: '127.0.0.1', port, path: url, ...opts }, (res) => {
          const chunks = [];
          res.on('data', (b) => chunks.push(b));
          res.on('end', () =>
            resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
          );
        });
        r.on('error', reject);
        r.end();
      });
    let ready = false;
    for (let i = 0; i < 70; i++) {
      try {
        if ((await request('/')).status === 200) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    assert(ready, errors);
    let r = await request('/test.ogg', { headers: { Range: 'bytes=100-199' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers['content-range'], 'bytes 100-199/163840');
    assert.deepEqual(r.body, audio.subarray(100, 200));
    r = await request('/test.ogg', { headers: { Range: 'bytes=-10' } });
    assert.equal(r.status, 206);
    assert.deepEqual(r.body, audio.subarray(-10));
    r = await request('/test.ogg', { method: 'HEAD' });
    assert.equal(r.body.length, 0);
    assert.equal(r.headers['content-length'], String(audio.length));
    assert.equal((await request('/test.ogg', { headers: { Range: 'bytes=999999999-' } })).status, 416);
    assert.equal((await request('/%2e%2e/secrets')).status, 400);
    assert.equal((await request('/missing')).status, 404);
    assert.equal((await request('/', { method: 'POST' })).status, 405);
    console.log(
      'PASS installer static server: UTF-8, binary/suffix Range, HEAD, 416, traversal, 404 and method handling.',
    );
    // Point a test-only GitHub URL at a local bare repository. No external access or user checkout involved.
    const origin = path.join(temp, 'origin.git'),
      work = path.join(temp, 'work'),
      target = path.join(temp, 'clone'),
      url = 'https://github.com/fixture/dc-studio';
    const git = (args, cwd) => run('git', args, { cwd });
    git(['init', '--bare', '--initial-branch=main', origin]);
    git(['clone', origin, work]);
    git(['config', 'user.name', 'Installer fixture'], work);
    git(['config', 'user.email', 'fixture@example.invalid'], work);
    fs.mkdirSync(path.join(work, 'dist'));
    fs.writeFileSync(path.join(work, 'dist/index.html'), 'first');
    fs.writeFileSync(path.join(work, 'VERSION'), '1.0.0');
    git(['add', '.'], work);
    git(['commit', '-m', 'initial'], work);
    git(['push', 'origin', 'main'], work);
    const env = {
      ...process.env,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `url.file://${origin}.insteadOf`,
      GIT_CONFIG_VALUE_0: url,
    };
    // Network, remote VERSION and the y/n question are answered by the test.
    let version = '1.0.0';
    const publish = () => {
      fs.writeFileSync(path.join(work, 'VERSION'), version);
      git(['add', '.'], work);
      git(['commit', '-m', version], work);
      git(['push', 'origin', 'main'], work);
    };
    const sync = () => {
      const offline = `function Enable-StudioNetwork{return $null}; function Get-RemoteStudioVersion{return '${version}'}; function Read-Host{return 'y'};`;
      return run(
        pwsh,
        [
          '-NoProfile',
          '-Command',
          `$ErrorActionPreference='Stop'; . ${q(script)}; ${offline} Sync-StudioRepository 'git' ${q(url)} ${q(target)}`,
        ],
        { env },
      );
    };
    sync();
    assert.equal(fs.readFileSync(path.join(target, 'dist/index.html'), 'utf8'), 'first');
    fs.writeFileSync(path.join(work, 'dist/index.html'), 'second');
    version = '1.0.1';
    publish();
    sync();
    assert.equal(fs.readFileSync(path.join(target, 'dist/index.html'), 'utf8'), 'second');
    fs.writeFileSync(path.join(target, 'dist/index.html'), 'local edit');
    fs.writeFileSync(path.join(work, 'dist/index.html'), 'third');
    version = '1.0.2';
    publish();
    sync(); // reports the problem and keeps running the local copy
    assert.equal(fs.readFileSync(path.join(target, 'dist/index.html'), 'utf8'), 'local edit');
    assert.throws(() =>
      run(pwsh, [
        '-NoProfile',
        '-Command',
        `. ${q(script)}; Sync-StudioRepository 'git' 'https://evil.example/repo' ${q(target)}`,
      ]),
    );
    console.log(
      'PASS installer Git lifecycle: first clone, remote fast-forward update, local-edit preservation and origin validation.',
    );
  } finally {
    server?.kill('SIGTERM');
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e.message, e.stderr?.toString());
  process.exitCode = 1;
});
