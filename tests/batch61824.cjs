'use strict';
/* 6.18.24: new built-in themes with their own launcher / tab icon, the team member list's sorting, the user
   guide in chapters, the stamina model's static holding, and Burn 23 confirmed as a whole chart. */
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const distFile = require('./dist-file.cjs'),
  dist = path.join(__dirname, '../dist'),
  read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = { console, localStorage: null };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['settings-core', 'app-icon', 'account-core', 'account-team'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
const { DCSettings: S, DCAppIcon: I, DCAccountTeam: T } = ctx;

// Themes: 13 built in (7 new), each with its colours in base.css and its launcher icon
const css = fs.readFileSync(path.join(dist, 'css/base.css'), 'utf8'),
  built = S.THEMES.filter(([, , c]) => c);
assert.equal(built.length, 13);
for (const id of ['sakura', 'mint', 'mono', 'sunset', 'forest', 'gold', 'arcade']) {
  assert.ok(
    built.some(([t]) => t === id),
    id,
  );
  assert.ok(css.includes(`:root[data-theme='${id}'] {`), id + ' colours');
  assert.ok(read('dist/css/pages.css').includes(`html[data-theme='${id}']`), id + ' home effect');
}
// the neon icon is the 6.x launcher icon exactly; the others are made from their theme
assert.equal(I.palette('neon', built[2][2]).ring, '#8E6BE0');
const sakura = I.palette('sakura', built.find(([t]) => t === 'sakura')[2]);
assert.notEqual(sakura.left, '#BFA0FF');
assert.match(I.svg(sakura), /^<svg [^>]*viewBox="18 18 72 72"/);
const manifest = read('android/AndroidManifest.xml');
assert.equal((manifest.match(/<activity-alias/g) || []).length, built.length);
assert.equal((manifest.match(/android:enabled="true"/g) || []).length, 1, 'one launcher entry on (neon)');
assert.ok(
  !/MainActivity"[^>]*>\s*<intent-filter>/.test(manifest),
  'MainActivity is no launcher entry itself',
);
for (const [id] of built) {
  assert.ok(
    fs.existsSync(path.join(__dirname, '../android/res/mipmap-anydpi-v26/ic_launcher_' + id + '.xml')),
    id,
  );
  assert.ok(manifest.includes(`android:name=".Icon_${id}"`), id);
}
assert.match(read('android/src/studio/dancecube/android/IconThemes.java'), /"sakura"/);
assert.match(
  read('android/src/studio/dancecube/android/MainActivity.java'),
  /addJavascriptInterface\(icons, "DCIcon"\)/,
);
assert.match(read('dist/app/display.js'), /DCAppIcon\?\.apply\(settings\(\)\)/);
// low power: loops pause while hidden
assert.match(read('dist/css/motion.css'), /html\.app-hidden \*/);

// Team members: 身份 (队长 → 副队长 → 精英 → 普通), then 战力值, then 总积分, highest first
const m = (name, type, power, total) => ({
  UserName: name,
  MemberType: type,
  LvRatio: power,
  PointTotal: total,
});
const list = [
  m('a', 3, 900, 5),
  m('b', 4, 100, 1),
  m('c', 1, 50, 0),
  m('d', 3, 900, 9),
  m('e', 2, 70, 3),
  m('f', 3, 1200, 0),
];
assert.equal(
  T.sorted(list)
    .map((x) => x.UserName)
    .join(''),
  'cebfda',
);
assert.equal(
  T.sorted(list, [
    ['total', 'desc'],
    ['role', 'desc'],
    ['power', 'desc'],
  ])
    .map((x) => x.UserName)
    .join(''),
  'daebcf',
);
assert.equal(
  T.sorted(list, [
    ['power', 'asc'],
    ['role', 'desc'],
    ['total', 'desc'],
  ])[0].UserName,
  'c',
);

// The user guide: chapters with a table of contents
const guide = read('dist/README.md');
assert.match(guide, /^## 目录$/m);
assert.equal((guide.match(/^## 第 \d 章 · /gm) || []).length, 7);
// 3D stage: holding still costs (静力)
assert.match(read('dist/js/chart/hands-stage.js'), /STATIC_LEG = 3/);
// Burn 23 级: the whole chart is a confirmed case
const burn = JSON.parse(read('hands-cases/cases.json')).cases.find((c) => c.id === 'burn-整曲');
assert.equal(burn.status, 'confirmed');
assert.equal(burn.combo, '全曲');
assert.ok(burn.answer.split(' ').length > 1000);
console.log('6.18.24 batch: themes and icons, team sorting, guide chapters, static effort, Burn whole chart');
