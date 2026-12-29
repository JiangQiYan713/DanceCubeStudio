'use strict';
/* 6.18.22 一肘压保护套: hands-cases answers may accept several limbs (4L/LE); the guard-pair lock and the
   cross-side hold + tap price exist with their weights. The real passages are hands-cases burn-1029 / 1053
   (confirmed) and burn-1193 / 1244 / 1330 (confirmed in 6.18.23). */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const tool = fs.readFileSync(path.join(__dirname, '../tools/hands-cases.cjs'), 'utf8');
assert.match(tool, /\[A-Z\]\+\(\?:\\\/\[A-Z\]\+\)\*/, 'answers may list limbs with /');
assert.match(tool, /x\.want\.split\('\/'\)\.includes\(x\.got\)/);
const hands = fs.readFileSync(path.join(__dirname, '../dist/js/chart/hands.js'), 'utf8'),
  cfg = fs.readFileSync(path.join(__dirname, '../dist/js/chart/hands-config.js'), 'utf8');
assert.match(cfg, /guardArm: 12,/); // (6.18.23: was W.lock, overridden by the 锁手 weight of that name)
assert.match(cfg, /crossUneven: 20,/);
for (const word of ['保护套由一侧手臂压住', '压保护套的手臂不接单点', 'g.focusAway = arm', 'n.locked ||'])
  assert.ok(hands.includes(word), word);
// the 6.18.20 rule is for side pairs only now
assert.match(hands, /sideOf\(keys\[0\]\) === sideOf\(keys\[1\]\) &&\s*near\(groups\[i - 1\]\)/);
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '../hands-cases/cases.json'), 'utf8')).cases;
for (const id of ['burn-1029', 'burn-1053'])
  assert.equal(cases.find((c) => c.id === id).status, 'confirmed', id);
for (const id of ['burn-1193', 'burn-1244', 'burn-1330'])
  assert.equal(cases.find((c) => c.id === id).status, 'confirmed', id); // (6.18.23)
console.log('6.18.22 batch: guard-pair lock, cross-side hold + tap, answers with several limbs');
