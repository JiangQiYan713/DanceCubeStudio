'use strict';
/* 6.18.20 全身打法: in a 多押 chart (three keys and more down at ≥ 20 % of moments), a double on one arm's pair
   inside a dense run (notes under 0.2 s before and after) is that arm's — hand and elbow, or the forearm
   across both — and the other hand takes the singles; a chart for two hands keeps its two-hand doubles. */
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const ctx = {
  console,
  Math,
  Map,
  Set,
  Object,
  Array,
  Number,
  String,
  JSON,
  Date,
  Promise,
  setTimeout,
  Error,
  TypeError,
};
vm.createContext(ctx);
ctx.globalThis = ctx;
for (const f of ['core', 'fenglv-hands', 'hands-config', 'hands-patterns', 'hands']) {
  const src = fs.readFileSync(distFile(f), 'utf8');
  if (f === 'fenglv-hands') {
    const module = { exports: {} };
    vm.runInContext('(function (module, exports) {' + src + '\n})', ctx)(module, module.exports);
    ctx.FenglvHands = module.exports;
  } else vm.runInContext(src, ctx);
}
const H = ctx.DCHands;
// a run at 200 BPM: 12 guard, 4, 12 guard, 3 … every half beat (Burn combo 1024)
const run = [];
for (let b = 0; b < 8; b += 1) {
  run.push({ lane: 0, beat: 100 + b, end: 100.5 + b }, { lane: 1, beat: 100 + b, end: 100.5 + b });
  run.push({ lane: b % 2 ? 2 : 3, beat: 100.5 + b, end: null });
}
// three-key chords elsewhere make it a 多押 chart
const chords = [];
for (let b = 0; b < 40; b += 2) chords.push(...[0, 2, 4].map((lane) => ({ lane, beat: b, end: null })));
const limbsAt = (r, beat) =>
  r.notes
    .filter((n) => n.beat === beat)
    .map((n) => n.limb)
    .sort()
    .join('');
const flagged = (r) => r.notes.filter((n) => n.reason.includes('多押谱双手分接同侧双押')).length;
const multi2 = H.analyze({ bpm: 200, notes: [...chords, ...run] });
// the pair split between the hands costs in the 多押 chart (the real passages: hands-cases burn-1116 / 1134 / 1199)
assert.ok(flagged(multi2) > 0 || [101, 102, 103, 104, 105, 106].some((b) => /LE/.test(limbsAt(multi2, b))));
assert.ok(
  [101, 102, 103, 104, 105, 106].some((b) => /LE/.test(limbsAt(multi2, b))),
  'the elbow joins in',
);
const hands = H.analyze({ bpm: 200, notes: run });
assert.equal(flagged(hands), 0, 'a chart for two hands: no 全身打法');
assert.ok(![101, 102, 103, 104, 105, 106].some((b) => /LE|RE/.test(limbsAt(hands, b))), 'and no elbows');
// slower runs (notes 0.3 s apart) keep the hands even in a 多押 chart
const slow = H.analyze({ bpm: 100, notes: [...chords, ...run] });
assert.equal(flagged(slow), 0);
const cfg = fs.readFileSync(distFile('hands-config'), 'utf8');
assert.match(cfg, /armPair: 4/);
console.log('6.18.20 batch: 全身打法 arm pairs in dense runs of 多押 charts');
