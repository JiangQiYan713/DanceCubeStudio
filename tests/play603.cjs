'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const v = { console, TextEncoder, TextDecoder, Blob, crypto: require('node:crypto').webcrypto };
vm.createContext(v);
for (const f of ['core', 'units', 'play-core', 'preview-shared'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), v);
const C = v.DCCore,
  P = v.DCPlayCore,
  V = v.DCPreview,
  hold = (id, time, end, lane = 0) => ({ id, lane, beat: time, end }),
  tap = (id, time, lane = 0) => ({ id, lane, beat: time, end: null });
function engine(notes, options = {}) {
  return new P.Engine(P.prepare(C.validateChart({ bpm: 60, offset: 0, notes }), { duration: 6, ...options }));
}
const near = (a, b, label) => assert(Math.abs(a - b) < 1e-8, `${label}: ${a} != ${b}`);
// User's two-long diagram: an accepted early press and a late retake belong to h1 only.
let e = engine([hold('h1', 1, 2), hold('h2', 2.6, 3.6)]);
e.setHeld(0, true, 0.95);
e.setHeld(0, false, 1.4);
e.setHeld(0, true, 1.55);
e.setHeld(0, false, 3.8);
let r = e.finish();
near(r.rows[0].held, 1, 'sum of press intervals clipped at tail +100ms');
near(r.rows[0].ratio, 1.2, 'denominator excludes margins; bonus added once');
assert.equal(r.rows[0].grade, 'perfect');
assert.equal(r.rows[1].held, 0, 'a retake of h1 cannot activate h2');
assert.equal(r.rows[1].grade, 'miss');
e = engine([hold('h1', 1, 2), hold('h2', 2.6, 3.6)]);
e.setHeld(0, true, 0.8);
e.setHeld(0, false, 1.4);
e.setHeld(0, true, 1.55);
e.setHeld(0, false, 3.8);
r = e.finish();
near(r.rows[0].ratio, 0.75, 'only accepted retake plus one bonus counts');
assert.equal(r.rows[0].grade, 'great');
assert.equal(r.rows[1].held, 0);
// No transfer at either a window opening, the previous tail or result completion.
e = engine([hold('h1', 1, 2), hold('h2', 2.05, 3.05)]);
e.setHeld(0, true, 0.9);
e.advance(3.1);
e.setHeld(0, true, 3.2);
r = e.finish();
near(r.rows[0].ratio, 1.4, 'coverage and bonus can exceed 100%');
assert.equal(r.rows[1].held, 0);
e = engine([hold('h1', 1, 2)]);
e.setHeld(0, true, 0.89);
e.advance(1.8);
e.setHeld(0, false, 1.8);
assert.equal(e.score, 0);
assert.equal(e.finish().rows[0].ratio, 0, 'preholding never starts a clock');
// Earliest eligible unfinished note consumes the only fresh down event, regardless of type.
e = engine([tap('tap', 0.95), hold('h', 1, 2)]);
e.setHeld(0, true, 0.96);
assert.equal(e.rows[0].id, 'tap');
e.advance(2.1);
assert.equal(e.rows.find((r) => r.id === 'h').ratio, 0, 'tap press must not also start a long');
e = engine([hold('h', 1, 2), tap('tap', 1.98)]);
e.setHeld(0, true, 1.93);
e.setHeld(0, false, 1.94);
e.finish();
assert.equal(e.rows.find((r) => r.id === 'tap').deltaMs, null, 'unfinished long wins over later tap');
e = engine([hold('h1', 1, 2), hold('h2', 2.05, 3.05)]);
e.setHeld(0, true, 1);
e.setHeld(0, false, 1.5);
e.setHeld(0, true, 1.97);
e.advance(2.6);
assert.equal(e.holding[0], null, 'ending first hold releases its assignment only');
e.setHeld(0, false, 2.6);
e.setHeld(0, true, 2.7);
e.setHeld(0, false, 3.05);
r = e.finish();
near(r.rows.find((r) => r.id === 'h2').held, 0.35, 'a new press can recover the second long');
// Early Perfect occurs on release, not while advancing or at exactly 80%.
e = engine([hold('h', 1, 2)]);
e.setHeld(0, true, 1);
e.advance(1.81);
assert.equal(e.rows.length, 0);
e.setHeld(0, false, 1.81);
assert.equal(e.rows[0].grade, 'perfect');
assert.equal(e.rows[0].early, true);
near(e.rows[0].judgedAt, 1.81, 'early result timestamp');
assert(!e.activeHolds.size);
assert.equal(e.holding[0], null);
const score = e.score;
e.advance(5);
e.finish();
assert.equal(e.score, score);
assert.equal(e.rows.length, 1, 'tail never scores early result again');
e = engine([hold('h', 1, 2)]);
e.setHeld(0, true, 1);
e.setHeld(0, false, 1.6);
assert.equal(e.rows.length, 0);
assert.equal(e.finish().rows[0].grade, 'great', 'exactly 80% remains Great');
for (const [ratio, grade] of [
  [0.049, 'miss'],
  [0.05, 'good'],
  [0.599, 'good'],
  [0.6, 'great'],
  [0.8, 'great'],
  [0.801, 'perfect'],
]) {
  e = engine([hold('h', 1, 11)]);
  e.setHeld(0, true, 11 - (ratio * 10 - 0.2));
  e.setHeld(0, false, 11);
  assert.equal(e.finish().rows[0].grade, grade);
}
// A second owner does not retrigger the lane; pause/release needs another down afterward.
e = engine([hold('h1', 1, 2), hold('h2', 2.1, 3.1)]);
let now = 1;
const inputs = new P.Inputs(e, () => now);
inputs.move('key', 0);
now = 1.7;
inputs.move('finger', 0);
now = 1.85;
inputs.move('key', null);
assert(!e.rows.length);
assert(e.pressed[0]);
now = 2.6;
inputs.move('finger', null);
assert.equal(
  e.rows.find((r) => r.id === 'h2'),
  undefined,
);
now = 2.7;
inputs.move('key', 0);
now = 3.1;
inputs.clear();
near(e.finish().rows.find((r) => r.id === 'h2').held, 0.4, 'multi-owner union and fresh press');
e = engine([hold('h', 1, 2)], { start: 1.5, end: 2.5 });
e.setHeld(0, true, 1.4);
e.advance(2);
assert.equal(e.finish().rows[0].ratio, 0, 'clipped practice also requires an accepted fresh press');
// Held feedback is tied to the assigned note, while all four result sprites are lane-local.
e = engine([hold('h1', 1, 2), hold('h2', 2.05, 3.05)]);
const fx = new P.Effects(),
  byId = new Map(e.items.map((n) => [n.id, n]));
let t = 1;
e.onJudge = (row) => fx.hit(row, byId.get(row.id), t);
e.setHeld(0, true, 1);
assert.equal(fx.records(e, 1).length, 1);
t = 2.1;
e.advance(t);
assert.equal(fx.records(e, t).length, 0, 'inactive second long has no hit effect');
assert.equal(fx.judgeRecords(t)[0].grade, 'perfect');
assert.equal(fx.judgeRecords(2.4).length, 0);
const draws = [],
  skin = {
    config: (name) =>
      name.startsWith('judge') ? { size: '87,24', frame: 'CustomJudge/0-3' } : { size: '100,100' },
    position: (n, f) => f,
    animationFrame: (pattern, index) => pattern.replace('/0-3', '-' + index + '.png'),
    draw(c, name, ...args) {
      draws.push({ name, args });
      return true;
    },
  },
  l = V.layout(600, 600, skin),
  d = V.effectDescriptor(skin, l, '4');
for (const [i, grade] of ['perfect', 'great', 'good', 'miss'].entries()) {
  assert(V.drawJudgement({}, skin, l, d, grade, { hitFx: 50 }));
  const draw = draws.at(-1);
  assert.equal(draw.name, `CustomJudge-${i}.png`);
  near(draw.args[0], l.cx + d.jp[0] * l.scale, 'preview judge x');
  near(draw.args[1], l.cy + d.jp[1] * l.scale, 'preview judge y');
  assert.equal(draw.args[5], 0.5);
}
const count = draws.length;
V.drawJudgement({}, skin, l, d, 'perfect', { hitFx: 0 });
assert.equal(draws.length, count);
console.log(
  'PASS diagram interval formulas, fresh press ownership, no automatic carry-over, earliest-note priority, strict >80% release completion, clipped practice, multi-owner union, score conservation and four lane-local grade sprites.',
);
