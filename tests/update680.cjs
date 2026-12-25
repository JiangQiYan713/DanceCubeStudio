'use strict';
const distFile = require('./dist-file.cjs');
/* 6.8.0 更新与版本 with an invented Android bridge: versions shown, automatic checks switched, a code-only
   version offered alone, a version with a changed client needing the app first, and rolling back only after
   every warning is ticked. The release tool writes history.json in the shape the app reads. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM('<span class="version">6.8.0</span><div id="box"></div>', {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
  }),
  w = dom.window,
  doc = w.document,
  e = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
w.eval(fs.readFileSync(distFile('update-terminal'), 'utf8')); // 6.12.0: the bus the page listens on
w.eval(fs.readFileSync(distFile('update-center'), 'utf8'));
const U = w.DCUpdateCenter,
  box = doc.getElementById('box');

// A browser: only the version, nothing to update.
U.render(box, { esc: e });
assert(/6\.8\.0/.test(box.textContent) && /浏览器每次打开都会读取最新代码/.test(box.textContent));

const calls = [];
let auto = true;
w.DCUpdate = {
  info: () => JSON.stringify({ bridge: 1, app: '6.8.0', appCode: 60800, site: '6.8.0', auto }),
  setAuto: (on) => calls.push(['auto', (auto = on)]),
  check: () => calls.push(['check']),
  updateSite: () => calls.push(['site']),
  updateApp: () => calls.push(['app']),
  installSite: (ref) => calls.push(['install', ref]),
  openApp: (ref) => calls.push(['open', ref]),
};
const history = [
  {
    version: '6.9.0',
    date: '2026-12-30T08:00:00Z',
    ref: 'v6.9.0',
    client: false,
    minApp: 60800,
    app: { version: '6.8.0', code: 60800, file: 'v6.8.0-android/a-6.8.0.apk' },
  },
  {
    version: '6.8.0',
    date: '2026-12-22T10:00:00Z',
    ref: 'v6.8.0-android',
    client: true,
    minApp: 60800,
    app: { version: '6.8.0', code: 60800, file: 'v6.8.0-android/a-6.8.0.apk' },
  },
  {
    version: '6.6.0',
    date: '2026-12-22T03:17:00Z',
    ref: 'v6.6.0-android',
    client: true,
    minApp: 60600,
    app: { version: '6.6.0', code: 60600, file: 'v6.6.0-android/a-6.6.0.apk' },
  },
];
U.render(box, { esc: e, toast: () => {} });
assert(/安卓客户端/.test(box.textContent) && /versionCode 60800/.test(box.textContent));
const autoBox = box.querySelector('#updateAuto');
assert(autoBox.checked);
autoBox.checked = false;
autoBox.dispatchEvent(new w.Event('change'));
assert.deepEqual(calls.at(-1), ['auto', false]);
// 6.14.0: the last answer is shown when the page opens. 6.17.10: the check button sits above this box (in
// the settings page, data-settings-launch="update"), not inside it.
assert(!box.querySelector('#updateCheck'));
assert(/点上面的“检查更新”/.test(box.textContent));

// A code-only version: only the code is offered.
w.DCUpdateResult(
  JSON.stringify({ ok: true, site: '6.9.0', app: { version: '6.8.0', code: 60800 }, history }),
);
assert(
  /下一个版本/.test(box.textContent) &&
    /6\.9\.0/.test(box.textContent) &&
    /只需要更新代码/.test(box.textContent),
);
assert(!box.querySelector('#updateApp'));
box.querySelector('#updateSite').click();
assert.deepEqual(calls.at(-1), ['site']);

// A version with a changed client: the app first, the code button waits.
const needs = [
  { ...history[0], version: '7.0.0', ref: 'v7.0.0-android', client: true, minApp: 70000 },
  ...history,
];
w.DCUpdateResult(
  JSON.stringify({ ok: true, site: '7.0.0', app: { version: '7.0.0', code: 70000 }, history: needs }),
);
assert(/必须先更新安卓应用/.test(box.textContent));
assert(box.querySelector('#updateSite').disabled);
box.querySelector('#updateApp').click();
assert.deepEqual(calls.at(-1), ['app']);

// Rolling back: every warning ticked first. The older client can only be downloaded, with the downgrade warning.
w.DCUpdateResult(
  JSON.stringify({ ok: true, site: '6.8.0', app: { version: '6.8.0', code: 60800 }, history }),
);
assert(/已是最新版本/.test(box.textContent));
box.querySelector('[data-rollback-site="v6.6.0-android"]').click();
let acks = [...box.querySelectorAll('[data-update-ack]')];
assert(acks.length >= 3 && /备份/.test(box.querySelector('.update-confirm').textContent));
assert(
  /应用菜单/.test(box.querySelector('.update-confirm').textContent),
  'how to come back from before 6.8.0',
);
const yes = () => box.querySelector('#updateConfirmYes');
assert(yes().disabled);
acks.slice(0, -1).forEach((input) => {
  input.checked = true;
  input.dispatchEvent(new w.Event('change'));
});
assert(yes().disabled, 'one warning left');
acks.at(-1).checked = true;
acks.at(-1).dispatchEvent(new w.Event('change'));
assert(!yes().disabled);
yes().click();
assert.deepEqual(calls.at(-1), ['install', 'v6.6.0-android']);
box.querySelector('[data-rollback-app="v6.6.0-android"]').click();
assert(
  /root 后的手机可以直接降级覆盖/.test(box.querySelector('.update-confirm').textContent),
  'a downgrade is a risk, not refused',
);
acks = [...box.querySelectorAll('[data-update-ack]')];
acks.forEach((input) => {
  input.checked = true;
  input.dispatchEvent(new w.Event('change'));
});
yes().click();
assert.deepEqual(calls.at(-1), ['open', 'v6.6.0-android']);
assert(
  !box.querySelector('[data-rollback-app="v6.8.0-android"]'),
  'the same client is not offered as a download',
);

// A prerelease: labelled, and said to be left out of the automatic checks.
const pre = [{ ...history[1], prerelease: true }, ...history.slice(2)];
w.DCUpdateResult(
  JSON.stringify({ ok: true, site: '6.8.0', app: { version: '6.8.0', code: 60800 }, history: pre }),
);
assert(box.querySelector('.update-history .update-pre'), 'prerelease marked in the history');
w.DCUpdate.info = () => JSON.stringify({ bridge: 1, app: '6.6.0', appCode: 60600, site: '6.7.0', auto });
w.DCUpdateResult(
  JSON.stringify({ ok: true, site: '6.8.0', app: { version: '6.8.0', code: 60800 }, history: pre }),
);
assert(
  /预发布/.test(box.querySelector('.update-next').textContent) && /自动检查不会推送/.test(box.textContent),
);
assert(box.querySelector('#updateApp') && box.querySelector('#updateSite').disabled, 'the 6.8.0 app first');

// The release tool with --pre: release.json untouched, the entry marked; again without --pre makes it stable.
{
  const os = require('node:os'),
    { execFileSync } = require('node:child_process'),
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-release-'));
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.mkdirSync(path.join(tmp, 'android'));
  fs.copyFileSync(
    path.join(__dirname, '../tools/android-release.cjs'),
    path.join(tmp, 'tools/android-release.cjs'),
  );
  fs.writeFileSync(path.join(tmp, 'VERSION'), '9.1.0\n');
  fs.writeFileSync(path.join(tmp, 'android/release.json'), '{"version":"9.0.0"}\n');
  fs.writeFileSync(
    path.join(tmp, 'android/history.json'),
    JSON.stringify({
      format: 1,
      releases: [
        { version: '9.0.0', ref: 'v9.0.0-android', client: true, minApp: 90000, app: { code: 90000 } },
      ],
    }),
  );
  const apkFile = path.join(tmp, 'x-9.1.0.apk');
  fs.writeFileSync(apkFile, 'not really an apk');
  const run = (...a) =>
    execFileSync(process.execPath, [path.join(tmp, 'tools/android-release.cjs'), ...a], { stdio: 'pipe' });
  run('--pre', 'v9.1.0-android', apkFile);
  let h = JSON.parse(fs.readFileSync(path.join(tmp, 'android/history.json'), 'utf8'));
  assert(h.releases[0].prerelease === true && h.releases[0].minApp === 90100 && h.releases.length === 2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'android/release.json'), 'utf8')).version, '9.0.0');
  run('v9.1.0-android', apkFile);
  h = JSON.parse(fs.readFileSync(path.join(tmp, 'android/history.json'), 'utf8'));
  assert(!h.releases[0].prerelease && h.releases.length === 2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'android/release.json'), 'utf8')).version, '9.1.0');
  fs.rmSync(tmp, { recursive: true, force: true });
}

// The release tool: history entries in the shape the app reads (version, ref tag, minApp, app).
const file = JSON.parse(fs.readFileSync(path.join(__dirname, '../android/history.json'), 'utf8'));
assert.equal(file.format, 1);
for (const r of file.releases) {
  assert(/^\d+\.\d+\.\d+$/.test(r.version) && /^v\d+\.\d+\.\d+(-android)?$/.test(r.ref), r.ref);
  assert(
    Number.isInteger(r.minApp) &&
      /^[\w.-]+\/[\w.-]+\.apk$/.test(r.app.file) &&
      /^[0-9a-f]{64}$/.test(r.app.sha256),
  );
}
const release = JSON.parse(fs.readFileSync(path.join(__dirname, '../android/release.json'), 'utf8'));
assert(
  file.releases.some((r) => r.app.sha256 === release.sha256),
  'the published APK is in the history',
);

console.log(
  'PASS update page: versions, automatic checks, code-only and client updates, rolling back (6.8.0).',
);
