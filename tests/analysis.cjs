const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const sampleRate = 22050,
  duration = 12,
  audio = new Float32Array(sampleRate * duration);
for (let i = 0; i < audio.length; i++) {
  const t = i / sampleRate;
  if (t < 4 || t >= 8) audio[i] = Math.sin(2 * Math.PI * 440 * t) * 0.18;
  const phase = t % 0.5;
  if (t < 4 || t >= 8) audio[i] += Math.sin(2 * Math.PI * 70 * phase) * Math.exp(-phase * 50) * 0.5;
}
let messages = [],
  pausedAt = -1,
  resumed = false,
  resolveDone,
  rejectDone;
const done = new Promise((r, j) => {
    resolveDone = r;
    rejectDone = j;
  }),
  context = {
    Float32Array,
    Float64Array,
    console,
    setTimeout,
    postMessage: (m) => {
      messages.push(m);
      if (m.type === 'progress' && pausedAt < 0) {
        pausedAt = messages.length;
        context.onmessage({ data: { type: 'pause', value: true } });
        setTimeout(() => {
          assert.equal(messages.length, pausedAt, 'paused worker must not advance');
          resumed = true;
          context.onmessage({ data: { type: 'pause', value: false } });
        }, 80);
      }
      if (m.type === 'done') resolveDone(m.analysis);
      if (m.type === 'error') rejectDone(Error(m.message));
    },
  };
vm.createContext(context);
context.importScripts = () =>
  vm.runInContext(
    fs.readFileSync(require('node:path').join(__dirname, '../dist/timing.js'), 'utf8'),
    context,
  );
vm.runInContext(
  fs.readFileSync(require('node:path').join(__dirname, '../dist/analysis-worker.js'), 'utf8'),
  context,
);
context.onmessage({ data: { type: 'analyze', samples: audio.buffer, sampleRate, bpm: 120 } });
done
  .then((a) => {
    assert(resumed);
    assert.equal(a.version, 4);
    assert(a.novelty.bands.length === 8 && a.novelty.hop < 0.012, 'exact note starts');
    assert(a.frequencyBounds.min < a.frequencyBounds.max && a.frequencyBounds.max <= sampleRate / 2);
    assert(a.frames.every((f) => f.bandFlux.length === 24));
    assert(Math.abs(a.duration - duration) < 0.001);
    assert(a.onsetTimes.length > 10);
    const active = a.frames[Math.floor(2 / a.hop)],
      silent = a.frames[Math.floor(6 / a.hop)];
    assert(active.db > -25 && silent.db < -80, 'RMS distinguishes music from silence');
    const dominant = active.bands.indexOf(Math.max(...active.bands));
    assert(Math.abs(a.bandCenters[dominant] - 440) < 130, 'FFT locates 440 Hz band');
    assert(a.sections.length >= 1);
    assert(messages.some((m) => m.value === 99));
    console.log(
      'PASS worker FFT frequency bands, true dB RMS, onset extraction, segment analysis and pause/resume. Onsets:',
      a.onsetTimes.length,
    );
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
