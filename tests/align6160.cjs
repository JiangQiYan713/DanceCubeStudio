// 6.16.0 DCAudioAlign: the parts two recordings share, and how far apart they sit.
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const ctx = {
  console,
  Float32Array,
  Float64Array,
  Int8Array,
  Int32Array,
  Uint32Array,
  Map,
  Math,
  setTimeout,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(distFile('audio-align'), 'utf8'), ctx);
const A = ctx.DCAudioAlign,
  SR = 22050;
// A made-up song: every half second a new chord over a beat, decided by a fixed random sequence.
function song(seconds, seed = 7) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647,
    out = new Float32Array(Math.round(seconds * SR));
  for (let bar = 0; bar * 0.5 < seconds; bar++) {
    const notes = [0, 1, 2].map(() => 110 * 2 ** (Math.floor(rnd() * 36) / 12)),
      hit = rnd() > 0.3,
      from = Math.round(bar * 0.5 * SR);
    for (let i = 0; i < 0.5 * SR && from + i < out.length; i++) {
      const t = i / SR;
      let v = 0;
      for (const f of notes) v += Math.sin(2 * Math.PI * f * t) * 0.2;
      if (hit && i < 0.05 * SR) v += (rnd() * 2 - 1) * Math.exp(-t * 60) * 0.6;
      out[from + i] = v;
    }
  }
  return out;
}
const join = (...parts) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const quiet = (seconds) => new Float32Array(Math.round(seconds * SR));
const cut = (x, a, b) => x.subarray(Math.round(a * SR), Math.round(b * SR));
// A different encoder: a little noise and a softer top.
function rough(x) {
  const out = new Float32Array(x.length);
  let last = 0,
    s = 3;
  for (let i = 0; i < x.length; i++) {
    last = last * 0.4 + x[i] * 0.6;
    s = (s * 16807) % 2147483647;
    out[i] = last * 0.8 + (s / 2147483647 - 0.5) * 0.01;
  }
  return out;
}

(async () => {
  const base = song(60),
    fx = (x) => A.features(x, SR);
  const fa = await fx(base);
  // The same music with 1.234 s more silence in front and the last 6 s missing, encoded differently.
  const shifted = await fx(rough(join(quiet(1.234), cut(base, 0, 54))));
  let r = await A.compare(fa, shifted);
  assert.equal(r.kind, 'shifted', JSON.stringify(r.pieces));
  assert.equal(r.pieces.length, 1);
  assert(Math.abs(r.pieces[0].shift - 1.234) < 0.01, 'shift to 10 ms: ' + r.pieces[0].shift);
  assert(Math.abs(A.mapBack(r, 11.234) - 10) < 0.01);
  assert.equal(A.mapForward(r, 58), null, 'the end only A has');
  assert(r.onlyA.length === 1 && r.onlyA[0][0] > 53 && r.onlyA[0][0] < 56, JSON.stringify(r.onlyA));

  // An edit: 10 s cut out of the middle and a new 8 s intro.
  const intro = song(8, 99),
    edit = await fx(join(intro, cut(base, 0, 20), cut(base, 30, 60)));
  r = await A.compare(fa, edit);
  assert.equal(r.kind, 'edited', JSON.stringify(r.pieces));
  assert.equal(r.pieces.length, 2, JSON.stringify(r.pieces));
  assert(Math.abs(r.pieces[0].shift - 8) < 0.01 && Math.abs(r.pieces[1].shift - -2) < 0.01);
  assert(
    r.pieces[0].a[1] > 19 && r.pieces[0].a[1] < 21.5,
    'first piece ends at the cut ' + JSON.stringify(r.pieces),
  );
  assert(r.pieces[1].a[0] > 28.5 && r.pieces[1].a[0] < 31, 'second piece starts after it');
  assert(
    r.onlyA.some((g) => g[0] > 19 && g[1] < 31),
    'the cut part is A only',
  );
  assert(
    r.onlyB.some((g) => g[0] < 1 && g[1] > 7),
    'the intro is B only',
  );
  assert(Math.abs(A.mainShift(r) - -2) < 0.01, 'the longer piece');

  // Another song shares nothing.
  r = await A.compare(fa, await fx(song(60, 12345)));
  assert.equal(r.kind, 'different', JSON.stringify(r.pieces));
  console.log('align6160 ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
