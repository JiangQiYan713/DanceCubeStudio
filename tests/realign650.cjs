'use strict';
const distFile = require('./dist-file.cjs');
/* 对线: a chart written at one fixed tempo over a song that slows down and speeds up again. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
for (const name of ['core', 'realign']) (0, eval)(fs.readFileSync(distFile(name), 'utf8'));
const C = globalThis.DCCore,
  { realign } = globalThis.DCRealign,
  timings = [];
// 200 → 120 over 16 beats, then back to 200 over 16 beats.
for (let i = 0; i < 16; i++) timings.push({ beat: 32 + i, bpm: 200 - i * 5 });
for (let i = 0; i < 16; i++) timings.push({ beat: 48 + i, bpm: 120 + i * 5 });
timings.push({ beat: 64, bpm: 200 });
const base = { name: 'QA', audioName: 'a.mp3', offset: 100 },
  truth = C.validateChart({
    ...base,
    bpm: 200,
    timings,
    notes: Array.from({ length: 180 }, (_, i) => ({
      id: 'n' + i,
      lane: i % 6,
      beat: 2 + i / 2,
      end: i % 12 === 0 ? 3 + i / 2 : null,
    })),
  }),
  flat = C.validateChart({ ...base, bpm: 200, notes: [] });
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2,
  // By ear: up to 12 ms off, written with whatever fraction of the wrong tempo was closest.
  byEar = (time) => Math.round(C.timeToBeat(flat, time + random() * 0.012) * 96) / 96;
flat.notes = truth.notes.map((n) => ({
  ...n,
  beat: byEar(C.beatToTime(truth, n.beat)),
  end: n.end === null ? null : byEar(C.beatToTime(truth, n.end)),
}));
const source = C.validateChart(flat),
  before = JSON.stringify(source),
  timing = { bpm: 200, offset: truth.offset, timings: C.clone(truth.timings), method: 'test', confidence: 1 },
  { chart, report } = realign(source, timing),
  wanted = new Map(truth.notes.map((n) => [n.id, n]));
assert.equal(JSON.stringify(source), before, 'the source chart is not changed');
assert.equal(chart.notes.length, truth.notes.length);
const right = chart.notes.filter((n) => Math.abs(n.beat - wanted.get(n.id).beat) < 1e-6).length;
assert(right / chart.notes.length > 0.99, `on the written beat: ${right} / ${chart.notes.length}`);
assert(
  report.aligned / report.notes > 0.98 && report.largest < 30 && report.mean < 14,
  JSON.stringify(report),
);
for (const n of chart.notes) {
  const from = source.notes.find((x) => x.id === n.id);
  assert.equal(n.lane, from.lane);
  assert.equal(n.end === null, from.end === null);
  assert(
    Math.abs(C.beatToTime(chart, n.beat) - C.beatToTime(source, from.beat)) < 0.03,
    'heard at the same time',
  );
}
// Without a new tempo list an exact chart stays as it is.
const same = realign(truth, null);
assert.equal(same.report.moved, 0);
assert.deepEqual(
  same.chart.notes.map((n) => n.beat),
  truth.notes.map((n) => n.beat),
);
assert.throws(() => realign({ ...truth, mode: 'show' }, null), /秀谱/);
console.log(
  `PASS realign: ${right}/${chart.notes.length} notes on the right line, mean move ${report.mean.toFixed(1)} ms.`,
);
