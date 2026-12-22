'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const x = { console, URL, Blob, Response, TextEncoder, TextDecoder };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'rec-core']) vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
const C = x.DCCore,
  R = x.DCRecCore,
  plain = (v) => JSON.parse(JSON.stringify(v)),
  near = (a, b, e = 1e-6) => assert(Math.abs(a - b) < e, `${a} != ${b}`);
const tempos = R.parseTempos('0,120\n5,180');
assert.throws(() => R.parseTempos('2,120'));
assert.throws(() => R.parseTempos('0,120\n0,130'));
assert.throws(() => R.parseTempos('0,Infinity'));
const mapping = R.timeline(tempos, 2);
assert.equal(mapping.bpm, 120);
assert.equal(mapping.offset, -2000);
assert.equal(mapping.timings[0].beat, 6);
near(C.beatToTime(mapping, 6), 5);
near(C.beatToTime(mapping, 9), 6);
const geometry = R.defaultGeometry(480, 480);
assert(R.validateGeometry(geometry, 480, 480));
assert.equal(R.boundary(geometry).length, 6);
assert.throws(() => R.validateGeometry({ ...geometry, center: [-1, 0] }, 480, 480));
const event = (time, lane = 0, extra = {}) => ({
  time,
  lane,
  type: 'head',
  confidence: 90,
  reasons: [],
  samples: 10,
  speed: 3.2,
  ...extra,
});
const original = [
  event(2),
  event(2.999, 1, { multi: true }),
  event(3.002, 4, { multi: true }),
  event(4, 2),
  event(5, 2, { type: 'tail', confidence: 52, reasons: ['遮挡'] }),
  event(5.208333, 5),
];
const source = JSON.stringify(original),
  ch = R.transcribe(original, {
    tempos: R.parseTempos('0,120'),
    firstAudio: 0.5,
    level: 17,
    tier: 3,
    fps: 60,
    audioName: 'test.wav',
  });
assert.equal(JSON.stringify(original), source, 'source evidence remains intact');
assert.equal(ch.notes[0].beat, 0);
assert.equal(ch.offset, -500);
assert.equal(ch.name, '大师17·REC');
const chord = ch.notes.filter((n) => n.lane === 1 || n.lane === 4);
assert.equal(chord[0].beat, chord[1].beat, 'one-frame chord fusion');
assert(C.chordHighlights(ch.notes).has(chord[0].id));
const hold = ch.notes.find((n) => n.lane === 2);
assert(hold.end > hold.beat);
assert.equal(hold.rec.confidence, 52);
assert(R.unresolved(ch).length >= 2, 'tail confidence and off-quarter phase require review');
assert.throws(() => R.finalize(ch), /校准/);
for (const n of ch.notes) if (n.rec.confidence < 60) n.rec.reviewed = true;
const done = R.finalize(ch);
assert.equal(done.name, '大师17');
assert.equal(done.rec.status, 'verified');
assert(ch.rec.status === 'pending', 'finalize is nonmutating');
const restored = C.fromMC(C.toMC(ch, { title: 'REC roundtrip', artist: '' }));
assert.equal(restored.rec.status, 'pending');
assert.equal(restored.notes.length, ch.notes.length);
assert.equal(restored.notes.find((n) => n.lane === 2).rec.videoTime, 4);
assert.deepEqual(plain(restored.notes.map((n) => n.rec.reasons)), plain(ch.notes.map((n) => n.rec.reasons)));
const malformed = C.validateChart({
  ...ch,
  rec: {},
  notes: [{ lane: 0, beat: 0, end: null, rec: { confidence: 'bad', videoTime: null, reasons: 42 } }],
});
assert.equal(malformed.notes[0].rec.confidence, 0);
assert.equal(malformed.notes[0].rec.videoTime, 0);
assert(R.unresolved(malformed).length === 1);
const tracker = new R.Tracker({ fps: 60, flight: 0.3125, threshold: 0.6 });
for (let i = 0; i < 120; i++) {
  const t = i / 60,
    q = 1 - (1 - t) / 0.3125;
  tracker.push(t, q >= 0.32 && q <= 1.1 ? [{ lane: 0, q, type: 0, body: 0, score: 0.95 }] : []);
}
const tracked = tracker.done();
assert.equal(tracked.length, 1);
near(tracked[0].time, 1, 0.01);
assert(tracked[0].confidence >= 60);
const stationary = new R.Tracker();
for (let i = 0; i < 90; i++) stationary.push(i / 60, [{ lane: 1, q: 0.7, type: 2, body: 0, score: 0.99 }]);
assert.equal(stationary.done().length, 0, 'static screen art never becomes a note');
const irregular = new R.Tracker({ fps: 60, flight: 0.3125 });
for (let i = 0; i < 180; i++) {
  const t = i / 60,
    q = 1 - (1.5 - t) * 1;
  irregular.push(t, q >= 0.32 && q <= 1.1 ? [{ lane: 1, q, type: 0, body: 0, score: 0.9 }] : []);
}
assert(
  irregular.done().every((e) => e.confidence < 60),
  'speed disagreement marked uncertain',
);
assert.throws(() => R.transcribe([], { tempos }), /未跟踪/);
console.log(
  'PASS REC tempo mapping, exact beat-zero, chord fusion, hold/tail confidence, unusual fractions, review gate, MC roundtrip, malformed metadata, motion/static discrimination and source immutability.',
);
