'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const v = { console, TextEncoder, TextDecoder, Blob, crypto: require('node:crypto').webcrypto };
vm.createContext(v);
for (const f of ['core', 'units', 'play-core', 'preview-shared', 'play-calibration'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), v);
const C = v.DCCore,
  P = v.DCPlayCore,
  A = v.DCPlayCalibration,
  V = v.DCPreview;
const ring = { at: 10, x: 0.3, y: 0.5, radius: 21, color: '#00ff00' };
assert.equal(A.ringState(ring, 10).alpha, 1);
assert.equal(A.ringState(ring, 10.25).alpha, 0.5);
assert.equal(A.ringState(ring, 10.5).visible, false);
assert.equal(A.ringState(ring, 9.9).visible, false);
const strokes = [],
  rc = {
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    arc(...args) {
      this.args = args;
    },
    stroke() {
      strokes.push({ alpha: this.globalAlpha, width: this.lineWidth, args: this.args });
    },
  };
assert.equal(A.drawGhosts(rc, [ring], 10.25, 600, 210), 1);
assert.equal(strokes[0].width, 3);
assert.equal(strokes[0].alpha, 0.5);
assert.equal(strokes[0].args[0], 180);
assert.equal(strokes[0].args[1], 105);
assert.equal(A.drawGhosts(rc, [ring], 10.5, 600, 210), 0);
let trial = new A.Trial(10, -20),
  sample = trial.tap(10.05);
assert(Math.abs(sample.rawResidual - 50) < 1e-8);
assert(Math.abs(sample.residual - 30) < 1e-8);
assert.equal(sample.time, 10.05, 'feedback is tied to acceptance time');
const chart = C.validateChart({
    bpm: 120,
    offset: 0,
    timings: [],
    effects: [],
    notes: [
      { id: 't', lane: 0, beat: 2, end: null },
      { id: 'h', lane: 1, beat: 2, end: 4 },
      { id: 'f', lane: 2, beat: 2, end: 2 },
    ],
  }),
  engine = new P.Engine(P.prepare(chart, { duration: 3 })),
  fx = new P.Effects(),
  byId = new Map(engine.items.map((n) => [n.id, n]));
let now = 0;
engine.onJudge = (r) => fx.hit(r, byId.get(r.id), now);
now = 1;
engine.hit(0, now);
assert.equal(fx.records(engine, 1).length, 1);
assert.equal(fx.records(engine, 1.28).length, 0, 'tap pulse expires');
engine.setHeld(1, true, 1.3);
let records = fx.records(engine, 1.3);
assert.equal(records.length, 1);
assert.equal(records[0].end, 2.1);
engine.setHeld(1, false, 1.4);
assert.equal(fx.records(engine, 1.4).length, 0, 'released hold stops effect');
engine.setHeld(1, true, 1.6);
records = fx.records(engine, 1.6);
assert.equal(records[0].time, 1.6, 'retake restarts pulse');
engine.advance(2.1);
assert.equal(fx.records(engine, 2.1).length, 0, 'tail ends effect');
fx.hit({ end: null, deltaMs: null }, byId.get('t'), 2);
assert.equal(fx.records(engine, 2).length, 0, 'automatic misses do not flash');
fx.hit({ lane: byId.get('f').lane, end: null, units: 0, grade: 'perfect', auto: true }, byId.get('f'), 2);
assert.equal(fx.records(engine, 2).length, 0, 'fake notes do not flash');
const draws = [],
  skin = {
    config(name) {
      return name.startsWith('hit')
        ? { frame: 'Tap/0-3', frame3: 'Chord/0-3', frame2: 'Hold/0-7', size: '100,100', interval: 18 }
        : name.startsWith('judge')
          ? { frame: 'Judge/0-3' }
          : { size: '52.8,52.8' };
    },
    position: (n, f) => f,
    animationFrame(pattern, i) {
      const m = pattern?.match(/^(.+)\/(\d+)-(\d+)$/);
      return m ? `${m[1]}-${Math.min(+m[3], +m[2] + i)}.png` : null;
    },
    draw(c, name, ...args) {
      draws.push({ name, alpha: args[5] });
      return true;
    },
  },
  l = V.layout(600, 600, skin),
  d = V.effectDescriptor(skin, l, '1'),
  ctx = {};
V.drawEffects(ctx, skin, l, d, { n: chart.notes[0], time: 1, end: null }, 1.01, {
  playing: true,
  hitFx: 50,
  judgement: false,
});
assert(draws.some((r) => r.name.startsWith('Tap')));
assert(draws.some((r) => r.name.startsWith('Chord')));
assert(!draws.some((r) => r.name.startsWith('Judge')), 'playtest judgement stays in external panel');
assert(Math.abs(draws[0].alpha - 0.425) < 1e-8);
draws.length = 0;
V.drawEffects(ctx, skin, l, d, { n: chart.notes[0], time: 1, end: null }, 1.01, {
  playing: true,
  hitFx: 0,
  judgement: false,
});
assert.equal(draws.length, 0);
V.drawEffects(ctx, skin, l, d, { n: chart.notes[1], time: 1, end: 2 }, 1.4, {
  playing: true,
  hitFx: 100,
  judgement: false,
});
assert(
  draws.some((r) => r.name.startsWith('Hold')),
  'held long uses loop texture',
);
console.log(
  'PASS accepted-time signed residuals, 3px/500ms fading rings, click-only pulses, held/released/retaken long effects, intensity and external-only judgement.',
);
