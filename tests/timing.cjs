const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const ctx = { console, Float32Array, Float64Array, crypto: require('node:crypto').webcrypto };
vm.createContext(ctx);
for (const name of ['timing', 'core', 'mui']) vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
function make(segments, offset = 0.237) {
  const sr = 22050,
    duration = segments.at(-1).end,
    a = new Float32Array(Math.ceil(duration * sr));
  let start = offset;
  for (const seg of segments) {
    start = Math.max(start, seg.start || 0);
    for (let t = start; t < seg.end; t += 60 / seg.bpm)
      for (let k = 0; k < sr * 0.06; k++) {
        const idx = Math.round(t * sr) + k;
        if (idx < a.length) a[idx] += Math.sin((2 * Math.PI * 110 * k) / sr) * Math.exp((-k / sr) * 90) * 0.8;
      }
    start = seg.end;
  }
  return { a, sr };
}
(async () => {
  for (const segments of [
    [{ bpm: 120, end: 36 }],
    [
      { bpm: 120, end: 24 },
      { start: 24, bpm: 180, end: 48 },
    ],
    [{ bpm: 215, end: 36 }],
  ]) {
    const { a, sr } = make(segments),
      result = await ctx.DCTiming.detect(a, sr, { hint: 120 });
    console.log(
      'Detected',
      segments,
      '=>',
      result.bpm,
      result.offset,
      result.segments.map((s) => [s.start, s.end, s.bpm, s.confidence]),
    );
    assert(Math.abs(result.bpm - segments[0].bpm) < 0.4, 'initial BPM from audio');
    // Bar one may start before the first sound; what counts is that the clicks lie on beats.
    const beat = 60 / result.bpm,
      phase = (((0.237 - result.firstBeat) % beat) + beat) % beat;
    assert(Math.min(phase, beat - phase) < 0.006, 'beats meet the clicks within 6 ms');
    if (segments.length === 2) {
      assert(
        result.segments.some((s) => Math.abs(s.bpm - 180) < 0.5),
        'variable BPM identified',
      );
      const change = result.segments.find((s) => Math.abs(s.bpm - 180) < 0.5);
      assert(Math.abs(change.start - 24) < 1, 'tempo boundary localized');
    } else assert.equal(result.segments.length, 1, 'steady tempo is not oversplit');
    const ch = ctx.DCCore.applyTiming({ bpm: 100, timings: [], notes: [], effects: [], offset: 0 }, result);
    for (let time = 0; time < result.duration; time += 0.05)
      assert(Math.abs(ctx.DCCore.beatToTime(ch, ctx.DCCore.timeToBeat(ch, time)) - time) < 1e-7);
  }
  await assert.rejects(() => ctx.DCTiming.detect(new Float32Array(44100 * 5), 44100), /鼓点不足/);
  const C = ctx.DCCore;
  let ids = 0;
  function chord(types) {
    return types.map((end) => ({ id: String(++ids), beat: 2, lane: ids % 6, end }));
  }
  assert.equal(C.chordHighlights(chord([null, null])).size, 2);
  assert.equal(C.chordHighlights(chord([3, 3])).size, 2);
  assert.equal(C.chordHighlights(chord([null, 3])).size, 0);
  assert.equal(C.chordHighlights(chord([3, 4])).size, 0);
  assert.equal(C.chordHighlights(chord([null, null, 3])).size, 0);
  const M = ctx.DCMui,
    source = fs.readFileSync(path.join(__dirname, '../dist/assets/skin/script-key-6K.mui'), 'utf8'),
    doc = M.parse(source);
  assert.deepEqual(
    JSON.parse(JSON.stringify(M.sections(M.parse(M.serialize(doc))))),
    JSON.parse(JSON.stringify(M.sections(doc))),
  );
  assert.equal(M.validate(doc).length, 0);
  doc.comments.unshift('# midway');
  doc.web = { hue: 20, brightness: 80, opacity: 50 };
  const output = M.serialize(doc);
  assert(output.indexOf('# midway') > output.indexOf('touch'));
  assert.equal(M.parse(output).web.hue, 20);
  assert(!M.serialize(doc, { includeWeb: false }).includes('#@dc-studio-preview'));
  assert(M.validateValue('anchor', 'abc'));
  assert(M.validateValue('size', '12,abc'));
  assert(M.validateValue('frame', 'combo/0-9') === null);
  assert(M.validateValue('pos', 'press-1 0,0') === null);
  assert(M.validateValue('pos', '50%-140.5,50%+247.5') === null);
  assert(M.validateValue('opacity', '500'));
  console.log(
    'PASS audio BPM/phase and tempo boundaries, silence rejection, timing inversion, strict chord rules, real MUI typed validation and comments/export roundtrip',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
