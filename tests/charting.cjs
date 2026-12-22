'use strict';
const distFile = require('./dist-file.cjs');
/* The automatic charting engine on synthetic music with a known answer. */
const fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const x = { console, crypto: require('node:crypto').webcrypto, TextEncoder, TextDecoder, Blob, URL, Intl };
x.window = x;
vm.createContext(x);
for (const name of ['core', 'rhythm', 'charting'])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), x);
const C = x.DCCore,
  weights = { 双押海: 40, 交互: 45, 纵连: 25, 滑键: 35, 散点: 50, 锁手: 20, 跳拍: 25, 复合: 35, 协调: 30 };

/** Kick on every beat, hat on every half beat; from `shiftAt` on, everything a quarter beat late. */
function song({ bpm = 150, seconds = 64, shiftAt = Infinity, quiet = [Infinity, Infinity] } = {}) {
  const hop = 0.02,
    beat = 60 / bpm,
    frames = Array.from({ length: Math.round(seconds / hop) }, () => ({
      rms: 0.18,
      db: -15,
      flux: 0.004,
      bandFlux: Array(24).fill(0.02),
    }));
  for (let k = 0; k * 0.5 * beat < seconds - 0.1; k++) {
    let time = k * 0.5 * beat;
    if (time >= shiftAt) time += beat / 4;
    const frame = frames[Math.round(time / hop)];
    if (!frame) continue;
    if (k % 2 === 0) for (let i = 0; i < 8; i++) frame.bandFlux[i] = 2;
    else for (let i = 16; i < 24; i++) frame.bandFlux[i] = 1.4;
    frame.flux = 0.5;
  }
  frames.forEach((f, i) => {
    const time = i * hop;
    if (time >= quiet[0] && time < quiet[1])
      Object.assign(f, { rms: 0, db: -90, flux: 0, bandFlux: Array(24).fill(0) });
  });
  return {
    duration: seconds,
    hop,
    frames,
    bandCenters: Array.from({ length: 24 }, (_, i) => 20 * 1102.5 ** ((i + 0.5) / 24)),
    sections: [{ start: 0, end: seconds, kind: 'verse' }],
  };
}
const chart = C.validateChart({
    name: 'Fixture',
    bpm: 150,
    offset: 0,
    level: 13,
    notes: [{ id: 'a', beat: 0, lane: 0, end: null }],
  }),
  timed = (plan) =>
    plan.notes.map((n) => ({
      ...n,
      time: C.beatToTime(chart, n.beat),
      stop: C.beatToTime(chart, n.end ?? n.beat),
    })),
  make = (analysis, options) =>
    C.generatePlan(chart, analysis, [], { seed: 7, weights, useEffects: false, ...options });

const music = song();
const rates = [];
for (const level of [1, 5, 9, 13, 17, 22]) {
  const plan = make(music, { level }),
    notes = timed(plan);
  C.validateChart({ ...chart, notes: plan.notes });
  rates.push(plan.report.rate);
  assert.equal(plan.report.shifted, 0, 'music on the grid keeps the grid');
  const onSound = notes.filter((n) => Number.isInteger(+(n.beat * 2).toFixed(5))).length;
  assert(onSound / notes.length > 0.98, `level ${level}: notes sit on sounds that exist`);
  for (const h of [0, 1]) {
    const mine = notes.filter((n) => n.lane < 3 === (h === 0)).sort((a, b) => a.time - b.time);
    for (let i = 1; i < mine.length; i++) {
      if (mine[i].beat === mine[i - 1].beat) {
        assert.equal(Math.abs(mine[i].lane - mine[i - 1].lane), 1, 'one hand covers two neighbours at most');
        assert.notEqual(mine[i].beat, mine[i - 2]?.beat);
        continue;
      }
      assert(mine[i].time >= mine[i - 1].stop - 1e-6, 'one hand never has two things at once');
      assert(mine[i].time - mine[i - 1].time > 0.085, 'one hand is never asked to move faster than it can');
    }
  }
  for (const n of notes)
    assert(notes.filter((m) => m.time > n.time - 1 && m.time <= n.time).length <= plan.policy.maxPerSecond);
}
for (let i = 1; i < rates.length; i++)
  // The song has only so many sounds: the top levels may end up equal.
  assert(rates[i] >= rates[i - 1] * 0.97, 'a higher level is not sparser: ' + rates);
assert(rates.at(-1) > rates[0] * 3, 'levels differ clearly: ' + rates);

// Same seed, same chart. Another seed, another chart.
const strip = (plan) => JSON.stringify(plan.notes.map((n) => [n.lane, n.beat, n.end]));
assert.equal(strip(make(music, { level: 13 })), strip(make(music, { level: 13 })));
assert.notEqual(strip(make(music, { level: 13 })), strip(make(music, { level: 13, seed: 8 })));

// A drift of a quarter beat is followed; silence stays empty.
const moved = make(song({ shiftAt: 32 }), { level: 13 }),
  late = timed(moved).filter((n) => n.time > 40);
assert(late.length > 40);
assert(
  late.filter((n) => Math.abs((n.beat % 0.5) - 0.25) < 1e-5).length / late.length > 0.95,
  'follows the drift',
);
assert.equal(
  timed(make(song({ quiet: [20, 30] }), { level: 13 })).filter((n) => n.time > 20.5 && n.time < 29.5).length,
  0,
);

// Weights: a pattern with weight 0 never appears, and one pattern alone shapes the chart.
const only = (name) =>
  make(music, {
    level: 14,
    weights: { ...Object.fromEntries(Object.keys(weights).map((k) => [k, 0])), [name]: 50 },
  });
const same = (plan) => {
  const singles = timed(plan).filter((n, _, all) => all.filter((m) => m.beat === n.beat).length === 1);
  return singles.slice(1).filter((n, i) => n.lane === singles[i].lane).length / singles.length;
};
const swaps = (plan) => {
  const singles = timed(plan).filter((n, _, all) => all.filter((m) => m.beat === n.beat).length === 1);
  return singles.slice(1).filter((n, i) => n.lane < 3 !== singles[i].lane < 3).length / singles.length;
};
assert.deepEqual(Object.keys(only('交互').patterns), ['交互']);
assert(only('双押海').report.chords > only('滑键').report.chords + 0.2, 'chord pattern has more chords');
assert(same(only('纵连')) > same(only('交互')) + 0.3, 'jack pattern repeats lanes');
assert(swaps(only('交互')) > 0.8, 'alternating pattern alternates hands');

// The exact note starts (eight bands, 6 ms) lead to the same grid and to the learned habits.
const exact = (() => {
  const hop = 256 / 44100,
    count = Math.round(64 / hop),
    bands = Array.from({ length: 8 }, () => new Float32Array(count)),
    centers = [57, 156, 311, 622, 1259, 2683, 5657, 12649];
  for (let k = 0; k * 0.2 < 63.9; k++)
    for (const b of k % 2 ? [6, 7] : k % 8 === 4 ? [0, 5, 6] : [0, 1])
      bands[b][Math.round((k * 0.2) / hop)] = 1.4;
  // A melody on quarter beats in every second bar.
  for (let k = 0; k * 0.1 < 63.9; k++)
    if (Math.floor(k / 16) % 2) for (const b of [3, 4]) bands[b][Math.round((k * 0.1) / hop)] = 1.3;
  return { ...music, novelty: { hop, start: 0, centers, bands } };
})();
const learned = make(exact, { level: 16 }),
  moments = new Map();
for (const n of learned.notes) moments.set(n.beat, [...(moments.get(n.beat) || []), n.lane]);
const doubles = [...moments.values()].filter((v) => v.length === 2);
assert([...moments.keys()].every((b) => Number.isInteger(+(b * 4).toFixed(5))));
assert(doubles.length / moments.size > 0.2 && doubles.length / moments.size < 0.55);
assert(
  doubles.some((v) => v[0] < 3 === v[1] < 3),
  'some doubles lie under one hand',
);
const melody = [...moments.keys()].filter((b) => b % 0.5 !== 0);
assert(melody.length > 40 && melody.every((b) => Math.floor(b / 4) % 2 === 1), 'quarters follow the melody');

const many = make(music, { level: 20, allowMulti: true, maxChord: 4 });
assert(Math.max(...many.notes.map((n) => many.notes.filter((m) => m.beat === n.beat).length)) > 2);
assert.throws(() => make(music, { level: 13, weights: { 散点: 0 } }), /权重/);
assert.throws(() => make({ ...music, frames: [] }, { level: 13 }), /音频分析/);
assert.throws(() => make(song({ quiet: [0, 99] }), { level: 13 }), /鼓点/);
console.log(
  'PASS charting engine: grid match, hand limits, level density, drift, silence, weights, seeds and multi. Notes/s:',
  rates.join(' '),
);
