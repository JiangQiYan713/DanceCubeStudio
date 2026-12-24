/*
 * 6.16.0: which parts of two recordings of a song are the same music, and how far apart they sit in time.
 * Written by Claude (Anthropic). Runs on this device; nothing is uploaded.
 *
 *   features()  every 50 ms the shape of the spectrum (24 bands, 80 Hz – 8 kHz, level removed), so a
 *               different bitrate, volume or encoder still compares as the same sound
 *   compare()   1. a similarity grid of 0.2 s blocks; equal music lies on diagonals
 *               2. runs along each diagonal are candidate pieces; the longest chain that keeps the order
 *                  in both recordings is taken, so a repeated chorus cannot be matched to the wrong place
 *               3. each piece's shift is refined on note starts every ~6 ms
 *
 * The result lists the pieces both recordings share (time in A, time in B, shift) and what lies between
 * them, which is music only one of them has: a cut, an added intro, a different ending.
 */
(function (root) {
  'use strict';
  const BANDS = 24,
    LOW = 80,
    HIGH = 8000,
    STEP = 0.05, // seconds per feature frame
    BLOCK = 4, // frames per block of the grid (0.2 s)
    SAME = 0.86, // smallest similarity (smoothed over 1 s) of a seed: surely the same music
    WEAK = 0.5, // smallest similarity of the notes (fine bands) over 2 s where a seed is followed
    CONTRAST = 0.2, // ...and by this much above the similarity a little off that shift
    NEAR = [-0.8, -0.55, -0.3, 0.3, 0.55, 0.8],
    MIN_RUN = 3, // seconds: shorter shared pieces are not reported
    FINE = 64, // bands of about 0.8 semitone, 300 Hz – 6 kHz: which notes sound, not only which instruments
    FINE_LOW = 300,
    FINE_HIGH = 6000,
    TAU = 2 * Math.PI;

  function fftPlan(n) {
    const cos = new Float64Array(n / 2),
      sin = new Float64Array(n / 2),
      rev = new Uint32Array(n),
      bits = Math.log2(n);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((TAU * i) / n);
      sin[i] = -Math.sin((TAU * i) / n);
    }
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      rev[i] = r;
    }
    return (re, im) => {
      for (let i = 0; i < n; i++)
        if (rev[i] > i) {
          const j = rev[i];
          [re[i], re[j]] = [re[j], re[i]];
          [im[i], im[j]] = [im[j], im[i]];
        }
      for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1,
          step = n / len;
        for (let i = 0; i < n; i += len)
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const p = i + j,
              q = p + half,
              tr = re[q] * cos[k] - im[q] * sin[k],
              ti = re[q] * sin[k] + im[q] * cos[k];
            re[q] = re[p] - tr;
            im[q] = im[p] - ti;
            re[p] += tr;
            im[p] += ti;
          }
      }
    };
  }

  function flatten(data, bands, count, loud, quiet) {
    const mean = new Float64Array(bands),
      row = new Float64Array(bands);
    let heard = 0;
    for (let f = 0; f < count; f++)
      if (loud[f] >= quiet) {
        heard++;
        for (let b = 0; b < bands; b++) mean[b] += data[f * bands + b];
      }
    for (let b = 0; b < bands; b++) mean[b] /= Math.max(1, heard);
    for (let f = 0; f < count; f++) {
      let level = 0;
      for (let b = 0; b < bands; b++) level += row[b] = data[f * bands + b] - mean[b];
      level /= bands;
      let norm = 0;
      for (let b = 0; b < bands; b++) norm += (row[b] - level) ** 2;
      norm = Math.sqrt(norm) || 1;
      for (let b = 0; b < bands; b++) data[f * bands + b] = (row[b] - level) / norm;
    }
  }

  /** { step, count, shape: Float32Array(count × 24), fine: (count × 64, about a semitone each),
        loud: Float32Array(count) in dB, onset, onsetStep } */
  async function features(samples, rate, checkpoint = async () => {}) {
    const hop = Math.round(rate * STEP),
      n = 2 ** Math.round(Math.log2(rate * 0.09)),
      count = Math.max(1, Math.floor(samples.length / hop)),
      fft = fftPlan(n),
      win = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / n)),
      bandOf = Int8Array.from({ length: n / 2 }, (_, k) => {
        const f = (k * rate) / n;
        if (f < LOW || f >= HIGH) return -1;
        return Math.min(BANDS - 1, Math.floor((Math.log(f / LOW) / Math.log(HIGH / LOW)) * BANDS));
      }),
      fineOf = Int8Array.from({ length: n / 2 }, (_, k) => {
        const f = (k * rate) / n;
        if (f < FINE_LOW || f >= FINE_HIGH) return -1;
        return Math.min(
          FINE - 1,
          Math.floor((Math.log(f / FINE_LOW) / Math.log(FINE_HIGH / FINE_LOW)) * FINE),
        );
      }),
      shape = new Float32Array(count * BANDS),
      fine = new Float32Array(count * FINE),
      fineBand = new Float64Array(FINE),
      loud = new Float32Array(count),
      re = new Float64Array(n),
      im = new Float64Array(n),
      band = new Float64Array(BANDS);
    for (let f = 0; f < count; f++) {
      const at = f * hop + (hop >> 1) - (n >> 1);
      let power = 0;
      for (let i = 0; i < n; i++) {
        const v = samples[at + i] || 0;
        re[i] = v * win[i];
        im[i] = 0;
        power += v * v;
      }
      fft(re, im);
      band.fill(0);
      fineBand.fill(0);
      for (let k = 1; k < n / 2; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        if (bandOf[k] >= 0) band[bandOf[k]] += p;
        if (fineOf[k] >= 0) fineBand[fineOf[k]] += p;
      }
      loud[f] = 10 * Math.log10(power / n + 1e-12);
      for (let b = 0; b < BANDS; b++) shape[f * BANDS + b] = Math.log(band[b] + 1e-9);
      for (let b = 0; b < FINE; b++) fine[f * FINE + b] = Math.log(fineBand[b] + 1e-9);
      if (f % 512 === 0) await checkpoint(f / count);
    }
    // Each band less its mean over the song: a different EQ, mastering or encoder low-pass is a steady
    // tilt of the spectrum and drops out. Then each frame less its own level, at unit length.
    const quiet = floor(loud);
    flatten(shape, BANDS, count, loud, quiet);
    flatten(fine, FINE, count, loud, quiet);
    // Note starts every 256 samples (~6 ms at 44.1 kHz), for the exact shift of each piece.
    const small = 512,
      sh = 128 * Math.max(1, Math.round(rate / 22050)),
      sFft = fftPlan(small),
      sWin = Float64Array.from({ length: small }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / small)),
      sCount = Math.max(1, Math.floor(samples.length / sh)),
      onset = new Float32Array(sCount),
      prev = new Float64Array(small / 2);
    for (let f = 0; f < sCount; f++) {
      const at = f * sh - small / 2;
      for (let i = 0; i < small; i++) {
        re[i] = (samples[at + i] || 0) * sWin[i];
        im[i] = 0;
      }
      sFft(re.subarray(0, small), im.subarray(0, small));
      let rise = 0;
      for (let k = 2; k < small / 2; k++) {
        const v = Math.log1p(Math.hypot(re[k], im[k]) * 50);
        if (v > prev[k]) rise += v - prev[k];
        prev[k] = v;
      }
      onset[f] = rise;
      if (f % 4096 === 0) await checkpoint(1);
    }
    return {
      step: hop / rate,
      count,
      shape,
      fine,
      loud,
      onset,
      onsetStep: sh / rate,
      duration: samples.length / rate,
    };
  }

  function blocks(fx) {
    const count = Math.floor(fx.count / BLOCK),
      out = new Float32Array(count * BANDS),
      loud = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let norm = 0;
      for (let b = 0; b < BANDS; b++) {
        let v = 0;
        for (let k = 0; k < BLOCK; k++) v += fx.shape[(i * BLOCK + k) * BANDS + b];
        out[i * BANDS + b] = v;
        norm += v * v;
      }
      norm = Math.sqrt(norm) || 1;
      for (let b = 0; b < BANDS; b++) out[i * BANDS + b] /= norm;
      let l = -120;
      for (let k = 0; k < BLOCK; k++) l = Math.max(l, fx.loud[i * BLOCK + k]);
      loud[i] = l;
    }
    return { count, v: out, loud };
  }
  const dot = (a, i, b, j) => {
    let s = 0;
    for (let k = 0; k < BANDS; k++) s += a[i * BANDS + k] * b[j * BANDS + k];
    return s;
  };

  /** The level below which a block counts as silence: far under the loud part of the song. */
  function floor(loud) {
    const sorted = Array.from(loud).sort((x, y) => x - y);
    return Math.max(-70, (sorted[Math.floor(sorted.length * 0.9)] ?? 0) - 40);
  }
  /** Seconds where sound starts and ends. */
  function sounding(fx) {
    const min = floor(fx.loud);
    let a = 0,
      b = fx.count - 1;
    while (a < b && fx.loud[a] < min) a++;
    while (b > a && fx.loud[b] < min) b--;
    return { start: a * fx.step, end: (b + 1) * fx.step };
  }

  /** Candidate pieces: runs of high similarity along each diagonal of the block grid. */
  function runs(A, B, quietA, quietB) {
    const out = [],
      span = Math.round(1 / (BLOCK * STEP)), // 1 s of blocks for smoothing
      minLen = Math.round(MIN_RUN / (BLOCK * STEP)),
      gap = Math.round(0.6 / (BLOCK * STEP));
    for (let d = -(A.count - 1); d < B.count; d++) {
      const i0 = Math.max(0, -d),
        i1 = Math.min(A.count, B.count - d),
        len = i1 - i0;
      if (len < minLen) continue;
      const sim = new Float32Array(len);
      for (let i = i0; i < i1; i++) {
        const j = i + d;
        // Silence on both sides says nothing about the music; it neither joins nor breaks a piece.
        sim[i - i0] = A.loud[i] < quietA && B.loud[j] < quietB ? NaN : dot(A.v, i, B.v, j);
      }
      // A mean over about 1 s, so a single odd block (a drum fill, a click) does not break a piece.
      let start = -1,
        last = -1,
        total = 0,
        n = 0;
      const smooth = (k) => {
        let s = 0,
          m = 0;
        for (let t = Math.max(0, k - (span >> 1)); t <= Math.min(len - 1, k + (span >> 1)); t++)
          if (!Number.isNaN(sim[t])) {
            s += sim[t];
            m++;
          }
        return m ? s / m : NaN;
      };
      const close = () => {
        if (start >= 0 && last - start + 1 >= minLen)
          out.push({
            a: i0 + start,
            b: i0 + start + d,
            len: last - start + 1,
            d,
            score: total / Math.max(1, n),
          });
        start = -1;
        total = n = 0;
      };
      for (let k = 0; k < len; k++) {
        const s = smooth(k);
        if (s >= SAME || (Number.isNaN(s) && start >= 0)) {
          if (start < 0) start = k;
          last = k;
          if (!Number.isNaN(s)) {
            total += s;
            n++;
          }
        } else if (start >= 0 && k - last > gap) close();
      }
      close();
    }
    return out;
  }

  /** The heaviest chain of pieces in the same order in both recordings, without overlaps. */
  function chain(pieces) {
    const tol = 2; // blocks a piece may overlap the one before (edges are blurred by the smoothing)
    pieces.sort((x, y) => x.a - y.a);
    const best = new Float64Array(pieces.length),
      from = new Int32Array(pieces.length).fill(-1);
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i],
        own = p.len * (p.score - SAME + 0.05);
      best[i] = own;
      for (let j = 0; j < i; j++) {
        const q = pieces[j];
        if (q.a + q.len - tol > p.a || q.b + q.len - tol > p.b) continue;
        if (best[j] + own > best[i]) {
          best[i] = best[j] + own;
          from[i] = j;
        }
      }
    }
    let at = best.length ? best.indexOf(Math.max(...best)) : -1;
    const out = [];
    for (; at >= 0; at = from[at]) out.unshift({ ...pieces[at] });
    // Trim overlaps in the middle.
    for (let i = 1; i < out.length; i++) {
      const p = out[i - 1],
        q = out[i],
        over = Math.max(p.a + p.len - q.a, p.b + p.len - q.b);
      if (over > 0) {
        const cut = Math.ceil(over / 2);
        p.len -= cut;
        q.a += over - cut;
        q.b += over - cut;
        q.len -= over - cut;
      }
    }
    return out.filter((p) => p.len > 0);
  }

  /** The exact shift of a piece: note starts of both recordings held against each other within ±0.15 s. */
  function refine(fa, fb, a0, a1, shift) {
    const st = fa.onsetStep,
      reach = Math.round(0.15 / st),
      base = Math.round(shift / st),
      i0 = Math.max(0, Math.floor(a0 / st)),
      i1 = Math.min(fa.onset.length, Math.floor(a1 / st));
    const score = (lag) => {
      let s = 0;
      for (let i = i0; i < i1; i++) {
        const j = i + lag;
        if (j >= 0 && j < fb.onset.length) s += fa.onset[i] * fb.onset[j];
      }
      return s;
    };
    let top = base,
      topScore = -1;
    const all = new Map();
    for (let lag = base - reach; lag <= base + reach; lag++) {
      const s = score(lag);
      all.set(lag, s);
      if (s > topScore) {
        topScore = s;
        top = lag;
      }
    }
    // Between two steps: the top of a parabola through the best one and its neighbours.
    const l = all.get(top - 1) ?? topScore,
      r = all.get(top + 1) ?? topScore,
      bend = l - 2 * topScore + r,
      frac = bend < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / bend)) : 0;
    let sum = 0,
      sq = 0;
    for (const v of all.values()) {
      sum += v;
      sq += v * v;
    }
    const mean = sum / all.size,
      spread = Math.sqrt(Math.max(1e-12, sq / all.size - mean * mean));
    return { shift: (top + frac) * st, sharp: (topScore - mean) / spread };
  }

  /** How alike the frames of a piece are at their refined shift: 0–1. */
  function likeness(fa, fb, a0, a1, shift, key = 'shape') {
    const off = Math.round(shift / fa.step),
      x = fa[key],
      y = fb[key],
      bands = key === 'fine' ? FINE : BANDS;
    let s = 0,
      n = 0;
    for (let i = Math.max(0, Math.floor(a0 / fa.step)); i < Math.min(fa.count, a1 / fa.step); i++) {
      const j = i + off;
      if (j < 0 || j >= fb.count) continue;
      let d = 0;
      for (let k = 0; k < bands; k++) d += x[i * bands + k] * y[j * bands + k];
      s += d;
      n++;
    }
    return n ? s / n : 0;
  }

  /**
   * The pieces found at a strict level are only seeds. Seeds with one shift (within 30 ms) are one
   * stretch of the same music; it is followed second by second at a looser level (WEAK), outward and
   * across the gaps, so a low bitrate or a different master is still recognised, and split again
   * only where at least 3 s in a row do not match.
   */
  function grow(fa, fb, pieces, sound) {
    const groups = [];
    for (const p of pieces) {
      const g = groups.at(-1);
      if (g && Math.abs(g.shift - p.shift) < 0.03) {
        const wa = g.a[1] - g.a[0],
          wb = p.a[1] - p.a[0];
        g.shift = (g.shift * wa + p.shift * wb) / (wa + wb);
        g.sharp = Math.max(g.sharp, p.sharp);
        g.a[1] = p.a[1];
      } else groups.push({ a: [...p.a], shift: p.shift, sharp: p.sharp });
    }
    const out = [];
    groups.forEach((g, k) => {
      const lo = Math.max(sound.a.start, out.length ? out.at(-1).a[1] : 0, sound.b.start - g.shift),
        hi = Math.min(
          sound.a.end,
          k + 1 < groups.length ? groups[k + 1].a[0] : Infinity,
          sound.b.end - g.shift,
        ),
        // Same music matches at its exact shift and clearly worse a few hundred ms away; music that
        // only sounds alike (the same instruments, a similar part) matches about as well everywhere.
        at = (t) => {
          const here = likeness(fa, fb, t - 0.5, t + 1.5, g.shift, 'fine');
          if (here < WEAK) return false;
          let near = 0;
          for (const d of NEAR) near += likeness(fa, fb, t - 0.5, t + 1.5, g.shift + d, 'fine');
          return here - near / NEAR.length >= CONTRAST;
        },
        good = [];
      for (let t = Math.floor(lo); t < hi; t++) good.push(t + 1 > g.a[0] && t < g.a[1] ? true : at(t));
      // Only from the seed outward: music before or after a mismatch at this shift is not claimed.
      const first = Math.max(0, Math.floor(g.a[0] - Math.floor(lo))),
        last = Math.min(good.length - 1, Math.ceil(g.a[1] - Math.floor(lo)) - 1);
      let from = first,
        to = last;
      const miss = (i0, dir) => {
        let n = 0;
        for (let i = i0; i >= 0 && i < good.length && !good[i]; i += dir) n++;
        return n;
      };
      while (
        from > 0 &&
        (good[from - 1] ||
          (miss(from - 1, -1) < 3 &&
            from - 1 - miss(from - 1, -1) >= 0 &&
            good[from - 1 - miss(from - 1, -1)]))
      )
        from--;
      while (
        to < good.length - 1 &&
        (good[to + 1] ||
          (miss(to + 1, 1) < 3 && to + 1 + miss(to + 1, 1) < good.length && good[to + 1 + miss(to + 1, 1)]))
      )
        to++;
      // Inside: 3 s or more in a row that differ split the stretch.
      let start = from;
      for (let i = from; i <= to + 1; i++) {
        if (i <= to && (good[i] || miss(i, 1) < 3)) continue;
        if (i > start) {
          const a0 = Math.max(lo, Math.floor(lo) + start),
            a1 = Math.min(hi, Math.floor(lo) + i);
          if (a1 - a0 >= MIN_RUN)
            out.push({
              a: [a0, a1],
              b: [a0 + g.shift, a1 + g.shift],
              shift: g.shift,
              sharp: g.sharp,
              likeness: likeness(fa, fb, a0, a1, g.shift),
            });
        }
        i += Math.max(0, miss(i, 1) - 1);
        start = i + 1;
      }
    });
    // The edges are whole seconds; the sound itself may start or end inside one.
    if (out.length) {
      out[0].a[0] = Math.max(out[0].a[0], sound.a.start);
      out.at(-1).a[1] = Math.min(out.at(-1).a[1], sound.a.end);
      for (const p of out) p.b = [p.a[0] + p.shift, p.a[1] + p.shift];
    }
    return out;
  }

  /**
   * Compares two recordings (features of each). Times in seconds; shift = time in B − time in A.
   * { pieces: [{ a: [start, end], b: [start, end], shift, likeness, sharp }], onlyA, onlyB,
   *   sound: { a, b }, kind: 'same' | 'shifted' | 'edited' | 'different', shared }
   */
  async function compare(fa, fb, checkpoint = async () => {}) {
    const A = blocks(fa),
      B = blocks(fb),
      bs = BLOCK * STEP;
    await checkpoint();
    const found = chain(runs(A, B, floor(A.loud), floor(B.loud)));
    await checkpoint();
    const pieces = found.map((p) => {
      const a0 = p.a * bs,
        a1 = (p.a + p.len) * bs,
        fine = refine(fa, fb, a0, a1, p.d * bs);
      return {
        a: [a0, a1],
        b: [a0 + fine.shift, a1 + fine.shift],
        shift: fine.shift,
        sharp: fine.sharp,
        likeness: likeness(fa, fb, a0, a1, fine.shift),
      };
    });
    const sound = { a: sounding(fa), b: sounding(fb) },
      merged = grow(fa, fb, pieces, sound);
    const gaps = (list, side, s) => {
        const out = [];
        let at = s.start;
        for (const p of list) {
          if (p[side][0] - at > 1) out.push([at, p[side][0]]);
          at = Math.max(at, p[side][1]);
        }
        if (s.end - at > 1) out.push([at, s.end]);
        return out;
      },
      onlyA = gaps(merged, 'a', sound.a),
      onlyB = gaps(merged, 'b', sound.b),
      covered = (side) => merged.reduce((s, p) => s + p[side][1] - p[side][0], 0),
      shared = Math.min(
        covered('a') / Math.max(1, sound.a.end - sound.a.start),
        covered('b') / Math.max(1, sound.b.end - sound.b.start),
      );
    // One piece: one offset change lines up all the music both have (the rest is a longer or shorter
    // start or end). Several pieces with their own shifts: something was cut or added in between.
    const kind =
      !merged.length || shared < 0.25
        ? 'different'
        : merged.length === 1
          ? Math.abs(merged[0].shift) < 0.005 && !onlyA.length && !onlyB.length
            ? 'same'
            : 'shifted'
          : 'edited';
    return { pieces: merged, onlyA, onlyB, sound, kind, shared };
  }

  /** The time in A for a time in B, or null where B has music A lacks. */
  function mapBack(result, tb) {
    for (const p of result.pieces) if (tb >= p.b[0] - 0.05 && tb <= p.b[1] + 0.05) return tb - p.shift;
    return null;
  }

  /** The time in B for a time in A, or null where A has music B lacks. */
  function mapForward(result, ta) {
    for (const p of result.pieces) if (ta >= p.a[0] - 0.05 && ta <= p.a[1] + 0.05) return ta + p.shift;
    return null;
  }
  /** The shift of the longest shared piece (what one offset change can fix), or null. */
  function mainShift(result) {
    let best = null;
    for (const p of result.pieces) if (!best || p.a[1] - p.a[0] > best.a[1] - best.a[0]) best = p;
    return best ? best.shift : null;
  }

  root.DCAudioAlign = { features, compare, mapBack, mapForward, mainShift, likeness, STEP };
})(globalThis);
