'use strict';
/* 6.18.23 Burn 23 全谱: no weight named twice in hands-config (6.18.22's W.lock was overridden by the 锁手
   weight of that name), the 全身打法 rules and their weights, the Burn cases (whole chart to combo 1380, the
   散点 交互 at combo 1536) confirmed. The answers themselves are checked by handscases.cjs. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const cfg = fs.readFileSync(path.join(__dirname, '../dist/js/chart/hands-config.js'), 'utf8'),
  hands = fs.readFileSync(path.join(__dirname, '../dist/js/chart/hands.js'), 'utf8'),
  patterns = fs.readFileSync(path.join(__dirname, '../dist/js/chart/hands-patterns.js'), 'utf8');
// the weights object: one key per name
const body = cfg.slice(
  cfg.indexOf('const W = Object.freeze({'),
  cfg.indexOf('};', cfg.indexOf('const W = Object.freeze({')),
);
const names = [...body.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]),
  twice = names.filter((n, i) => names.indexOf(n) !== i);
assert.ok(names.length > 50, 'weights found: ' + names.length);
assert.deepEqual(twice, [], 'weights named twice: ' + twice.join(', '));
for (const w of [
  'guardArm: 12',
  'guardFocus: 12',
  'kneeElbow: 8',
  'kneeCrossHold: 6',
  'crossDouble: 8',
  'elbowLift: 8',
  'kneeLight: 8',
])
  assert.ok(cfg.includes(w), w);
for (const w of [
  'W.guardArm',
  'W.guardFocus',
  'W.kneeElbow',
  'W.kneeCrossHold',
  'W.crossDouble',
  'W.elbowLift',
  'g.sideArm',
  'g.fourArms',
  'g.fullBody = fullBody',
  '(fullBody ? 40 : 24)',
  'W.oneArm * (group.fullBody ? 2 : 1)',
])
  assert.ok(hands.includes(w), w);
assert.ok(
  patterns.includes('j - i >= 15 && groups[i].fullBody'),
  '散点 slides dropped in 全身打法 charts only',
);
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '../hands-cases/cases.json'), 'utf8')).cases;
for (const id of ['burn-整曲', 'burn-1536', 'burn-1193', 'burn-1244', 'burn-1330']) {
  const c = cases.find((c) => c.id === id);
  assert.ok(c, id);
  assert.equal(c.status, 'confirmed', id);
  assert.equal(c.multi, true, id);
}
// 交互: no hand twice in a row in the 散点 answer
const sc = cases
  .find((c) => c.id === 'burn-1536')
  .answer.split(' ')
  .map((x) => x.match(/[A-Z]+$/)[0]);
assert.ok(sc.length > 90 && sc.every((l, i) => !i || l !== sc[i - 1]), '散点 交互');
console.log('6.18.23 batch: weights named once, 全身打法 rules, Burn cases');
