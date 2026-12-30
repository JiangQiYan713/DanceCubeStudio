'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  ctx = { console, TextEncoder, TextDecoder };
ctx.window = ctx;
vm.createContext(ctx);
for (const file of ['core', 'units', 'settings-core', 'project', 'account-core', 'show', 'beat-sound'])
  vm.runInContext(fs.readFileSync(distFile(file), 'utf8'), ctx);
const C = ctx.DCCore,
  B = ctx.DCBeatSound,
  S = ctx.DCSettings,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  near = (a, b) => assert(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function buffer(duration = 1, sr = 1000) {
  const data = new Float32Array(duration * sr);
  return { duration, sampleRate: sr, length: data.length, numberOfChannels: 1, getChannelData: () => data };
}
const audio = {
    currentTime: 10,
    sampleRate: 48000,
    starts: [],
    stops: [],
    createBuffer: (channels, len, sr) => buffer(len / sr, sr),
    createBufferSource() {
      const node = {
        buffer: null,
        connect() {},
        disconnect() {},
        start: (when) => audio.starts.push({ when, buffer: node.buffer }),
        stop: () => audio.stops.push(node),
      };
      return node;
    },
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
    decodeAudioData: async () => audio.decoded,
    resume: async () => {},
  },
  timers = {
    setInterval(fn) {
      this.fn = fn;
      return 1;
    },
    clearInterval() {
      this.fn = null;
    },
  },
  player = new B.Player({ audio: () => audio, output: () => ({}), timers });
(async () => {
  const p = S.normalize({
    targetFps: 144,
    unitModel: 'grid',
    holdTickFrames: 28,
    unitGridFrames: 28,
  }).beatSound;
  assert.equal(S.normalize({ targetFps: 144 }).targetFps, 0);
  assert.equal(S.normalize({ targetFps: 120 }).targetFps, 0, 'the old default moves to no limit');
  assert.equal(S.normalize({ targetFps: 120, fpsRevision: 1 }).targetFps, 120, 'a later choice stays');
  assert.equal(S.normalize({ targetFps: 60 }).targetFps, 60);
  assert.equal(S.normalize({ unitModel: 'grid', holdTickFrames: 28 }).holdTickFrames, 12);
  assert.equal(S.normalize({ unitModel: 'grid' }).unitModel, 'duration');
  assert(!('unitGridFrames' in S.normalize({ unitGridFrames: 28 })));
  assert.deepEqual(plain(B.COUNT_IN), [-4, -3, -2, -1]); // 6.21.1: the last bar before beat 0
  assert.equal(B.TYPES.length, 14);
  assert.equal(new Set(B.TYPES.map(([id]) => id)).size, 14);
  const tones = [];
  for (const [type] of B.TYPES) {
    const sound = await player.prepare({ ...p, type });
    assert(sound.length > 0);
    assert(sound.getChannelData(0).some((x) => x !== 0));
    tones.push(Array.from(sound.getChannelData(0).slice(0, 200)).join(','));
  }
  assert.equal(new Set(tones).size, B.TYPES.length);
  const custom = buffer(0.25);
  custom.getChannelData(0).fill(0.6, 40, 90);
  near(B.onset(custom), 40);
  assert.throws(() => B.onset(buffer()), /静音/);
  audio.decoded = custom;
  const record = { name: 'click.wav', mime: 'audio/wav', data: new Uint8Array([1, 2, 3]) };
  player.setRecord(record);
  assert.equal(await player.analyze(record), 40);
  audio.decoded = buffer(11);
  await assert.rejects(player.decode({ ...record }), /10 秒/);
  await assert.rejects(player.decode({ data: new Uint8Array(10 * 1024 * 1024 + 1) }), /10 MB/);
  let ch = ctx.DCShow.rawChart(
    ctx.DCShow.parseTXT('1-0\nA-0\n2-1-2\nB-1-2\n3-3-3\n4L60-1-2\n0R60-4\n', {
      bpm: 60,
      slot: 105,
      beginSeconds: 0,
    }),
  );
  ch.shownotes.find((n) => n.kind === 'slide').stack = 100;
  const events = B.events(ch);
  assert.deepEqual(plain(events.map((e) => e.beat)), [-4, -3, -2, -1, 0, 1]);
  assert(!events.some((e) => [2, 3, 4].includes(e.beat)), 'no tail, continuation or fake click');
  // 6.21.1: 节拍音 is the count-in (or every beat), 正解音 the note heads (and hold tails when chosen)
  assert.deepEqual(plain(B.metronome(ch).map((e) => e.beat)), [-4, -3, -2, -1]);
  assert.deepEqual(
    plain(B.metronome(ch, { everyBeat: true }).map((e) => e.beat)).slice(0, 7),
    [-4, -3, -2, -1, 0, 1, 2],
  );
  assert.deepEqual(plain(B.metronome(ch, { from: 10.5 }).map((e) => e.beat)), [6, 7, 8, 9]);
  assert.deepEqual(plain(B.answers(ch).map((e) => e.beat)), [0, 1]);
  assert(B.answers(ch, { holdTails: true }).length > B.answers(ch).length, 'hold tails added');
  const tone = await player.prepare(p);
  const start = audio.starts.length;
  player.start(
    ch,
    { ...p, enabled: true, type: 'custom', delay1Ms: 40, delay2Ms: 20 },
    { epoch: 10.2, position: -4, rate: 2, buffer: tone },
  );
  near(audio.starts.at(-1).when, 10.14);
  assert.equal(audio.starts.length, start + 1);
  audio.currentTime = 10.6;
  timers.fn();
  near(audio.starts.at(-1).when, 10.64);
  audio.currentTime = 10.9;
  timers.fn();
  assert(
    audio.starts.every((e) => e.when >= 10.14 - 1e-8),
    'late callbacks never burst missed clicks',
  );
  const before = audio.starts.length;
  player.stop();
  assert.equal(timers.fn, null);
  assert.equal(player.voices.size, 0);
  assert(audio.stops.length > 0);
  player.pump();
  assert.equal(audio.starts.length, before, 'stop removes future events');
  near(B.delay({ ...p, type: 'clear', delay1Ms: 40, delay2Ms: 20 }), 20);
  near(B.delay({ ...p, type: 'custom', delay1Ms: 40, delay2Ms: -20 }), 20);
  audio.currentTime = 20;
  player.start(
    ch,
    { ...p, enabled: true, delay2Ms: -50 },
    { epoch: 20.04, position: 1, rate: 1, buffer: tone },
  );
  near(audio.starts.at(-1).when, 20.09);
  player.stop();
  const variable = C.validateChart({
    bpm: 120,
    timings: [{ beat: 4, bpm: 60 }],
    offset: 150,
    audioBeat: 1,
    notes: [
      { lane: 0, beat: 4, end: 6 },
      { lane: 1, beat: 4, end: null },
    ],
  });
  assert.equal(B.events(variable).length, 5);
  near(B.events(variable).at(-1).time, C.beatToTime(variable, 4));
  console.log(
    'PASS fixed 12/60 units and 60/120 FPS migration; four local tones, custom onset, count-in/head events, chord dedup, fake/tail exclusion, Web Audio clock, rate + two-level delay and complete cancellation.',
  );
})().catch((e) => {
  player.stop();
  console.error(e);
  process.exitCode = 1;
});
