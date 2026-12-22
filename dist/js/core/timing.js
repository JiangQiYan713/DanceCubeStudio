/*
 * Tempo, offset and note-start measurement. Runs in a worker on this computer; no upload, no model.
 * Rewritten by Claude (Anthropic) for 6.5.0.
 *
 *   novelty()  eight frequency bands, how much new sound starts every ~6 ms
 *   detect()   1. autocorrelation of all windows together names the tempo
 *              2. the whole song is held against that tempo at once, which gives the BPM to 0.01
 *              3. where the grid stops fitting, tempo and slope are followed second by second; steps and
 *                 linear ramps (ritardando, accelerando) are fitted and written as one BPM per beat
 *              4. beat and bar are chosen by bass, accents and repeated bars
 */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    TAU = 2 * Math.PI,
    median = (a) => {
      const b = Array.from(a).sort((x, y) => x - y);
      return b.length ? b[b.length >> 1] : 0;
    },
    quantile = (a, p) => {
      const b = Array.from(a).sort((x, y) => x - y);
      return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : 0;
    };
  // Lower edges of the bands in Hz: kick, bass, low mids, voice, melody, snare, bright, hats.
  const EDGES = [30, 110, 220, 440, 880, 1800, 4000, 8000, 20000];
  // A start is seen a little before the middle of the analysis window reaches it (measured with test tones).
  const LEAD = 0.004;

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
          const j = rev[i],
            a = re[i],
            b = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = a;
          im[j] = b;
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

  /** { hop, start, centers, bands: Float32Array[8], tone: Float32Array[12] every 8th frame, toneHop } */
  async function novelty(samples, sampleRate, checkpoint = async () => {}, progress = () => {}) {
    const n = 2 ** Math.round(Math.log2(sampleRate * 0.0232)),
      hop = Math.max(1, n >> 2),
      count = Math.max(1, Math.ceil(samples.length / hop)),
      fft = fftPlan(n),
      window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / n)),
      bandOf = Int8Array.from({ length: n / 2 }, (_, k) => {
        const f = (k * sampleRate) / n;
        if (f < EDGES[0]) return k ? 0 : -1;
        for (let b = 0; b < 8; b++) if (f < EDGES[b + 1]) return b;
        return -1;
      }),
      size = new Float64Array(8),
      bands = Array.from({ length: 8 }, () => new Float32Array(count)),
      re = new Float64Array(n),
      im = new Float64Array(n),
      half = n / 2,
      logs = [0, 1, 2].map(() => new Float64Array(half + 1));
    for (const b of bandOf) if (b >= 0) size[b]++;
    // Two frames share one transform: one in the real part, one in the imaginary part.
    const measure = (f, mags) => {
      const now = logs[f % 3],
        before = logs[(f + 1) % 3]; // two frames back, so slow attacks still rise clearly
      for (let k = 1; k < half; k++) now[k] = Math.log1p(mags(k) * 400);
      if (f < 2) return;
      for (let k = 1; k < half; k++) {
        const b = bandOf[k];
        if (b < 0) continue;
        // The strongest neighbour of the earlier frame: vibrato and slides are not new notes.
        const old = Math.max(before[k - 1], before[k], before[k + 1] || 0),
          rise = now[k] - old;
        if (rise > 0) bands[b][f] += rise / size[b];
      }
    };
    for (let f = 0; f < count; f += 2) {
      const at = f * hop - half; // frame f is centred on f × hop
      for (let i = 0; i < n; i++) {
        re[i] = (samples[at + i] || 0) * window[i];
        im[i] = (samples[at + hop + i] || 0) * window[i];
      }
      fft(re, im);
      const norm = 1 / n;
      measure(f, (k) => Math.hypot(re[k] + re[n - k], im[k] - im[n - k]) * norm);
      if (f + 1 < count) measure(f + 1, (k) => Math.hypot(im[k] + im[n - k], re[n - k] - re[k]) * norm);
      if (f % 2048 === 0) {
        progress(f / count);
        await checkpoint();
      }
    }
    return {
      hop: hop / sampleRate,
      // The rise is taken over two frames, so it belongs to the time between them.
      start: -hop / sampleRate + LEAD,
      centers: EDGES.slice(0, 8).map((low, i) => Math.sqrt(low * EDGES[i + 1])),
      bands,
    };
  }

  /** One curve out of several bands: each compared with its own surroundings, quiet passages lifted. */
  function combine(nov, weights) {
    const n = nov.bands[0].length,
      out = new Float32Array(n),
      reach = Math.max(2, Math.round(0.4 / nov.hop)),
      wide = Math.max(8, Math.round(4 / nov.hop));
    nov.bands.forEach((band, b) => {
      if (!weights[b]) return;
      const top = quantile(
        band.filter((_, i) => i % 3 === 0),
        0.98,
      );
      if (top < 1e-5) return;
      const mean = running(band, reach),
        loud = running(
          band.map((v) => v * v),
          wide,
        );
      for (let i = 0; i < n; i++) {
        const v = band[i] - mean[i] * 1.1;
        if (v > 0) out[i] += (weights[b] * v) / (Math.sqrt(loud[i]) * 2.5 + top * 0.12);
      }
    });
    return out;
  }
  /** Every band alone, compared with its surroundings; what the charting engine and the onset marks read. */
  function normalise(nov) {
    const only = (b) => nov.bands.map((_, i) => (i === b ? 1 : 0));
    return { ...nov, bands: nov.bands.map((_, b) => combine(nov, only(b))) };
  }
  function running(signal, reach) {
    const n = signal.length,
      out = new Float32Array(n);
    let sum = 0;
    for (let i = 0; i < Math.min(n, reach); i++) sum += signal[i];
    for (let i = 0; i < n; i++) {
      if (i + reach < n) sum += signal[i + reach];
      if (i - reach - 1 >= 0) sum -= signal[i - reach - 1];
      out[i] = Math.max(0, sum) / (Math.min(n - 1, i + reach) - Math.max(0, i - reach) + 1);
    }
    return out;
  }
  const BASS = [1, 0.7, 0, 0, 0, 0, 0, 0],
    ALL = [1, 0.7, 0.5, 0.5, 0.6, 0.8, 0.7, 0.5];

  /** Clear starts of sounds: [{ time, strength 0..1 }]. */
  function pulseEvents(nov, curve = combine(nov, ALL)) {
    const events = [],
      floor = Math.max(1e-6, quantile(curve, 0.98)) * 0.16;
    for (let i = 2; i < curve.length - 2; i++) {
      const v = curve[i];
      if (v < floor || v < curve[i - 1] || v <= curve[i + 1]) continue;
      const bend = curve[i - 1] - 2 * v + curve[i + 1],
        x = bend < 0 ? (0.5 * (curve[i - 1] - curve[i + 1])) / bend : 0,
        time = nov.start + (i + x) * nov.hop;
      if (events.length && time - events.at(-1).time < 0.03) {
        if (v > events.at(-1).strength) events[events.length - 1] = { time, strength: v };
      } else events.push({ time, strength: v });
    }
    const top =
      quantile(
        events.map((e) => e.strength),
        0.9,
      ) || 1;
    for (const e of events) e.strength = Math.min(1, e.strength / top);
    return events.filter((e) => e.time >= 0);
  }

  /** Autocorrelation of one window, normalised; index is the lag in frames. */
  function correlate(curve, from, to, lags) {
    const out = new Float32Array(lags + 1),
      length = to - from;
    let mean = 0;
    for (let i = from; i < to; i++) mean += curve[i];
    mean /= Math.max(1, length);
    let power = 0;
    for (let i = from; i < to; i++) power += (curve[i] - mean) ** 2;
    if (power < 1e-9) return out;
    for (let lag = 1; lag <= Math.min(lags, length - 1); lag++) {
      let sum = 0;
      for (let i = from; i < to - lag; i++) sum += (curve[i] - mean) * (curve[i + lag] - mean);
      out[lag] = sum / power / (1 - (lag / length) * 0.8);
    }
    return out;
  }
  const lookup = (a, x) => {
    const i = Math.floor(x);
    if (i < 0 || i + 1 >= a.length) return 0;
    // The peak may fall between two frames.
    return Math.max(a[i] * (1 - (x - i)) + a[i + 1] * (x - i), Math.min(a[i], a[i + 1]));
  };
  /** How well a beat of this length explains the correlation: beats agree, and halves carry structure. */
  function salience(ac, period) {
    let on = 0,
      weight = 0;
    for (let k = 1; k <= 8; k++) {
      const w = k === 4 || k === 8 ? 1.3 : k === 2 ? 1.1 : k === 1 ? 1 : 0.7;
      on += w * lookup(ac, k * period);
      weight += w;
    }
    return on / weight;
  }
  /** Listeners and charters agree on tempi around 150; a known BPM of the song counts a little as well. */
  const prior = (bpm, hint) =>
    Math.exp(-0.5 * (Math.log2(bpm / 155) / 0.75) ** 2) *
    (hint && hint !== 120 && Math.abs(bpm / hint - 1) < 0.006 ? 1.2 : 1);

  /** Strength and phase of a pulse of `rate` per second between two times, over the whole stretch at once. */
  function pulse(nov, curve, rate, from, to) {
    const a = Math.max(0, Math.floor((from - nov.start) / nov.hop)),
      b = Math.min(curve.length, Math.ceil((to - nov.start) / nov.hop)),
      step = TAU * rate * nov.hop,
      cs = Math.cos(step),
      sn = Math.sin(step);
    let c = Math.cos(TAU * rate * (nov.start + a * nov.hop)),
      s = Math.sin(TAU * rate * (nov.start + a * nov.hop)),
      re = 0,
      im = 0;
    for (let i = a; i < b; i++) {
      re += curve[i] * c;
      im += curve[i] * s;
      const t = c * cs - s * sn;
      s = c * sn + s * cs;
      c = t;
    }
    return { re, im, size: Math.hypot(re, im) };
  }
  /** Exact BPM and grid of one stretch. Quarter beats are used, so a break that is a quarter longer does no harm. */
  function refine(nov, curve, bpm, from, to) {
    const span = Math.max(4, to - from),
      strength = (b) =>
        pulse(nov, curve, b / 60, from, to).size * 0.5 +
        pulse(nov, curve, b / 30, from, to).size +
        pulse(nov, curve, b / 15, from, to).size;
    let best = bpm,
      top = -1,
      reach = bpm * 0.012,
      step = Math.max(0.004, 5 / span);
    while (step > 0.0008) {
      const centre = best;
      for (let b = centre - reach; b <= centre + reach + 1e-9; b += step) {
        const v = strength(b);
        if (v > top) [top, best] = [v, b];
      }
      reach = step * 1.5;
      step /= 5;
    }
    // Music is written in whole or half BPM. Keep that number when the song cannot tell the difference.
    for (const unit of [1, 0.5, 0.1]) {
      const round = Math.round(best / unit) * unit;
      if (Math.abs(round - best) < Math.min(0.12, 2.2 / span) && strength(round) > top * 0.985) {
        best = +round.toFixed(3);
        break;
      }
    }
    return { bpm: best, strength: top };
  }
  /** Mean of the curve at every beat of a grid. */
  function onGrid(nov, curve, bpm, first, from, to, every = 1, shift = 0) {
    const period = 60 / bpm;
    let sum = 0,
      count = 0;
    for (let k = Math.ceil((from - first) / period); ; k++) {
      const t = first + k * period;
      if (t > to) break;
      if ((((k - shift) % every) + every) % every) continue;
      const x = (t - nov.start) / nov.hop,
        i = Math.round(x);
      if (i < 1 || i + 1 >= curve.length) continue;
      sum += Math.max(curve[i - 1] * 0.7, curve[i], curve[i + 1] * 0.7);
      count++;
    }
    return count ? sum / count : 0;
  }
  function phaseOf(nov, all, bass, bpm, from, to) {
    const period = 60 / bpm,
      fine = pulse(nov, all, 4 / period, from, to),
      beat = pulse(nov, all, 2 / period, from, to),
      quarter = period / 4;
    // Fine position from the quarter pulse, or from the half-beat pulse when nothing plays in between.
    const p4 = (Math.atan2(fine.im, fine.re) / TAU) * quarter,
      p2 = (Math.atan2(beat.im, beat.re) / TAU) * quarter * 2,
      base = fine.size > beat.size * 0.35 ? p4 : p2;
    let best = 0,
      top = -1;
    for (let q = 0; q < 4; q++) {
      const first = base + q * quarter,
        score =
          onGrid(nov, bass, bpm, first, from, to) * 1.2 +
          onGrid(nov, all, bpm, first, from, to) +
          onGrid(nov, all, bpm, first + period / 2, from, to) * 0.35;
      if (score > top) [top, best] = [score, first];
    }
    // The pulse can lean towards long attacks. Settle on where the rises themselves gather.
    let sum = 0,
      weight = 0;
    const reach = Math.min(0.02, quarter * 0.45);
    for (let k = Math.ceil((from - best) / quarter); best + k * quarter < to; k++) {
      const t = best + k * quarter,
        a = Math.max(0, Math.ceil((t - reach - nov.start) / nov.hop)),
        b = Math.min(all.length - 1, Math.floor((t + reach - nov.start) / nov.hop));
      for (let i = a; i <= b; i++) {
        const w = all[i] * all[i];
        sum += w * (nov.start + i * nov.hop - t);
        weight += w;
      }
    }
    if (weight) best += sum / weight;
    return ((best % period) + period) % period;
  }
  /**
   * Half, same or double speed. Sixteenths of a fast song look like eighths of a slow one: charters write the
   * tempo whose beats are all played and whose sixteenths are really used, between about 90 and 230.
   */
  function octave(nov, all, bass, bpm, duration, min, max, hint) {
    if (hint && hint !== 120)
      for (const k of [0.5, 1, 2])
        if (Math.abs((bpm * k) / hint - 1) < 0.01 && bpm * k >= min && bpm * k <= max) return k;
    // Look where this tempo is clearest; another part of the song may have another one.
    let from = 0,
      most = -1;
    const length = Math.min(24, duration);
    for (let t = 0; t <= duration - length + 0.01; t += 6) {
      const size =
        pulse(nov, all, bpm / 60, t, t + length).size + pulse(nov, all, bpm / 30, t, t + length).size;
      if (size > most) [most, from] = [size, t];
    }
    const to = from + length,
      look = (tempo) => {
        const r = refine(nov, all, tempo, from, to),
          period = 60 / r.bpm,
          first = phaseOf(nov, all, bass, r.bpm, from, to),
          at = (shift, every, k) => onGrid(nov, all, r.bpm, first + shift * period, from, to, every, k),
          pair = [at(0, 2, 0), at(0, 2, 1)],
          top = Math.max(...pair) || 1;
        return {
          even: Math.min(...pair) / top, // 1 when every beat is played
          eighths: at(0.5, 1, 0) / top,
          sixteenths: (at(0.25, 1, 0) + at(0.75, 1, 0)) / 2 / top,
        };
      };
    if (bpm < 118 && bpm * 2 <= Math.min(max, 232)) {
      const fast = look(bpm * 2);
      if (fast.even > 0.6 && fast.sixteenths > (bpm < 85 ? 0.2 : 0.3)) return 2;
    }
    if (bpm > 180 && bpm / 2 >= min) {
      const here = look(bpm);
      if (here.sixteenths < 0.12 && (here.even < 0.75 || bpm > 215)) return 0.5;
    }
    return 1;
  }
  /** Which beat of four starts the bar. */
  function barOf(nov, all, bass, bpm, phase, from, to) {
    const score = [0, 1, 2, 3].map(
        (s) =>
          onGrid(nov, bass, bpm, phase, from, to, 4, s) * 1.2 +
          onGrid(nov, all, bpm, phase, from, to, 4, s) +
          onGrid(nov, all, bpm, phase, from, to, 16, s) * 0.3,
      ),
      best = score.indexOf(Math.max(...score));
    return { shift: best, sure: score[best] / (score.reduce((a, b) => a + b, 0) / 4 || 1) };
  }
  /** Share of the starts that a grid explains, 0..1. */
  function explained(events, bpm, phase, from, to) {
    const quarter = 15 / bpm;
    let hit = 0,
      total = 0;
    for (const e of events) {
      if (e.time < from || e.time >= to) continue;
      const x = (e.time - phase) / quarter,
        off = Math.abs(x - Math.round(x)) * quarter,
        chance = Math.min(1, 0.03 / quarter); // how often a random start would fit
      hit += e.strength * ((Math.exp(-0.5 * (off / 0.011) ** 2) - chance) / (1 - chance));
      total += e.strength;
    }
    return total ? clamp(hit / total, 0, 1) : 0;
  }

  async function detect(
    samples,
    sampleRate,
    { min = 70, max = 300, hint = 120, variable = true } = {},
    checkpoint = async () => {},
    progress = () => {},
  ) {
    if (!(min > 0 && max > min && max <= 600)) throw Error('BPM 范围无效');
    const duration = samples.length / sampleRate,
      nov = await novelty(samples, sampleRate, checkpoint, (v) =>
        progress(Math.round(v * 45), '分频段寻找起音'),
      ),
      all = combine(nov, ALL),
      bass = combine(nov, BASS),
      events = pulseEvents(nov, all);
    if (events.length < 8) throw Error('清晰鼓点不足，无法可靠测量；请手动填写 BPM 与 Offset');

    /* 1. Tempo of every window, and of all together. */
    const windows = [],
      lags = Math.ceil((8 * 60) / min / nov.hop) + 2,
      half = Math.min(8, duration / 2),
      total = new Float32Array(lags + 1);
    for (let center = half; ; center += 4) {
      const start = Math.max(0, center - half),
        end = Math.min(duration, center + half),
        ac = correlate(
          all,
          Math.floor(start / nov.hop),
          Math.min(all.length, Math.ceil(end / nov.hop)),
          lags,
        );
      windows.push({ start, end, center, ac });
      for (let i = 0; i <= lags; i++) total[i] += ac[i];
      progress(45 + Math.min(40, Math.round((center / duration) * 40)), '比较每个窗口的节拍周期');
      await checkpoint();
      if (end >= duration - 0.01) break;
    }
    for (let i = 0; i <= lags; i++) total[i] /= windows.length;
    const grid = [];
    for (let bpm = min; bpm <= max; bpm *= 1.0015) grid.push(bpm);
    const rank = (ac) => {
      const values = grid.map((bpm) => Math.max(0, salience(ac, 60 / bpm / nov.hop)) * prior(bpm, hint)),
        out = [];
      values.forEach((v, i) => {
        if (v > 0 && v >= (values[i - 1] ?? -1) && v > (values[i + 1] ?? -1))
          out.push({ bpm: grid[i], score: v });
      });
      return out.sort((a, b) => b.score - a.score);
    };
    const overall = rank(total).slice(0, 8);
    if (!overall.length) throw Error('未找到稳定节拍，请手动校准');
    for (const w of windows) w.cs = rank(w.ac).slice(0, 6);
    /* 2. One tempo for the whole song. */
    const measure = (bpm, from, to) => {
      const r = refine(nov, all, bpm, from, to),
        phase = phaseOf(nov, all, bass, r.bpm, from, to);
      return { start: from, end: to, bpm: r.bpm, phase, score: explained(events, r.bpm, phase, from, to) };
    };
    // Between tempi that are not multiples of each other the better grid decides; the octave comes after.
    const related = (a, b) => [0.5, 1, 2].some((k) => Math.abs(a / b / k - 1) < 0.012);
    let single = null;
    for (const c of overall.slice(0, 4)) {
      if (single && related(c.bpm, single.bpm)) continue;
      const m = { ...measure(c.bpm, 0, duration), rank: c.score };
      if (!single || m.score * Math.sqrt(m.rank) > single.score * Math.sqrt(single.rank) * 1.12) single = m;
    }
    const level = octave(nov, all, bass, single.bpm, duration, min, max, hint);
    if (level !== 1) single = { ...measure(single.bpm * level, 0, duration), rank: single.rank };
    progress(88, '用全曲校准 BPM 与相位');
    await checkpoint();

    /* 3. Follow the tempo where the grid does not fit. */
    let pieces = [{ ...single, kind: 'steady' }];
    if (variable && duration > 16) {
      const track = await follow(events, single, duration, checkpoint, (v) =>
        progress(88 + Math.round(v * 8), '跟踪变速：逐秒比较速度与加减速'),
      );
      pieces = split(track, single, duration, measure, events);
    }
    progress(97, '判断小节起点');
    await checkpoint();

    /* 4. Beat 0: the last start of a bar before the first sound. */
    const first = pieces[0],
      period = 60 / first.bpm,
      bar = barOf(nov, all, bass, first.bpm, first.phase, first.start, first.end),
      opening = events.find((e) => e.strength > 0.2) || events[0];
    let firstBeat = first.phase + bar.shift * period;
    firstBeat += Math.floor((opening.time + period * 0.2 - firstBeat) / (4 * period)) * 4 * period;
    const timings = layBeats(pieces, firstBeat, events),
      segments = pieces.map((p) => ({ ...p, score: p.score ?? single.score }));
    const confidence = clamp(
        (segments.reduce((sum, s) => sum + s.score * (s.end - s.start), 0) / duration) * 1.4,
        0,
        0.99,
      ),
      half2 = overall.find(
        (c) => Math.abs(c.bpm / first.bpm - 0.5) < 0.01 || Math.abs(c.bpm / first.bpm - 2) < 0.02,
      );
    return {
      version: 2,
      method: 'claude-tempo-2',
      duration,
      bpm: first.bpm,
      offset: +(-firstBeat * 1000).toFixed(2),
      audioBeat: 0,
      firstBeat,
      confidence,
      timings,
      segments: segments.map((s) => ({
        start: s.start,
        end: s.end,
        kind: s.kind,
        bpm: s.bpm,
        to: s.to,
        phase: s.phase,
        confidence: s.score,
        windows: Math.max(1, Math.round((s.end - s.start) / 4)),
      })),
      windows: windows.map((w) => ({
        start: w.start,
        end: w.end,
        center: w.center,
        bpm: +(w.cs[0]?.bpm || first.bpm).toFixed(2),
        confidence: clamp(w.cs[0]?.score || 0, 0, 1),
        alternatives: w.cs.slice(0, 3),
      })),
      candidates: overall.map((c) => ({ bpm: +c.bpm.toFixed(2), score: +c.score.toFixed(3) })),
      warnings: [
        ...(confidence < 0.35
          ? ['起音与节拍网格的吻合度低，BPM / 首拍未能可靠确认，请用节拍器试听后手动校准。']
          : []),
        ...(half2 && half2.score > 0.8 * overall[0].score
          ? [`也可能是 ${half2.bpm.toFixed(1)} BPM（半速 / 倍速关系），可用下方按钮切换。`]
          : []),
        segments.length > 1
          ? '检测到变速：' +
            segments
              .slice(1)
              .map((s) =>
                s.kind === 'ramp'
                  ? `${s.start.toFixed(1)}～${s.end.toFixed(1)} 秒 ${s.knots.map((k) => Math.round(k.bpm * 10) / 10).join(' → ')} BPM 渐变`
                  : `${s.start.toFixed(1)} 秒起 ${s.bpm} BPM`,
              )
              .join('；') +
            '。请重点试听这些位置。'
          : '全曲速度一致，没有加入变速节点。',
        '自动结果是候选，应用后请开启节拍器试听核对。',
      ],
    };
  }
  /* ---- Tempo changes ---- */
  const HARMONICS = [
    [4, 1],
    [2, 1],
    [1, 0.6],
  ];
  /** How well starts around one moment follow a tempo that changes by `slope` BPM per second. */
  function chirp(near, weight, bpm, slope) {
    let sum = 0;
    for (const [h, k] of HARMONICS) {
      let re = 0,
        im = 0;
      for (const e of near) {
        const x = (TAU * h * (bpm * e.u + (slope * e.u * e.u) / 2)) / 60;
        re += e.w * Math.cos(x);
        im += e.w * Math.sin(x);
      }
      sum += k * Math.hypot(re, im);
    }
    return sum / weight;
  }
  /** One entry per second: { time, bpm, slope, score, base } where base is the score of the main tempo. */
  async function follow(events, main, duration, checkpoint, progress) {
    const REACH = 2.6,
      frames = [];
    for (let time = 1; time < duration - 0.5; time++) {
      const near = events
          .filter((e) => Math.abs(e.time - time) < REACH)
          .map((e) => ({
            u: e.time - time,
            w: e.strength * (0.5 + 0.5 * Math.cos((Math.PI * (e.time - time)) / REACH)),
          })),
        weight = near.reduce((s, e) => s + e.w, 0) || 1,
        base = near.length < 5 ? 0 : chirp(near, weight, main.bpm, 0);
      frames.push({ time, near, weight, base });
    }
    // The main tempo is trusted wherever it reaches the strength it usually has in this song.
    const usual = quantile(
      frames.map((f) => f.base),
      0.6,
    );
    for (const [i, f] of frames.entries()) {
      f.list = [{ bpm: main.bpm, slope: 0, score: f.base * 1.06 }];
      if (f.base < usual * 0.92 && f.near.length >= 5) {
        const found = [];
        for (let k = -26; k <= 27; k++) {
          const bpm = main.bpm * 2 ** (k * 0.0225);
          for (let slope = -12; slope <= 12; slope += 3)
            found.push({ bpm, slope, score: chirp(f.near, f.weight, bpm, slope) });
        }
        found.sort((a, b) => b.score - a.score);
        const kept = [];
        for (const c of found) {
          if (kept.length >= 7) break;
          if (kept.some((o) => Math.abs(o.bpm / c.bpm - 1) < 0.024)) continue;
          kept.push(c);
        }
        for (const c of kept) {
          for (const [db, ds] of [
            [0.008, 1.5],
            [0.004, 0.8],
            [0.002, 0.4],
          ])
            for (let x = -2; x <= 2; x++)
              for (let y = -1; y <= 1; y++) {
                const bpm = c.bpm * (1 + x * db),
                  slope = c.slope + y * ds,
                  score = chirp(f.near, f.weight, bpm, slope);
                if (score > c.score) Object.assign(c, { bpm, slope, score });
              }
          f.list.push(c);
        }
      }
      if (i % 12 === 0) {
        progress(i / frames.length);
        await checkpoint();
      }
    }
    // Best path: a tempo goes on along its slope; a sudden change costs as much as a second of silence.
    let cost = frames[0].list.map((c) => -c.score);
    const back = [];
    for (let i = 1; i < frames.length; i++) {
      const before = frames[i - 1].list,
        from = [];
      const next = frames[i].list.map((c, j) => {
        let best = Infinity;
        before.forEach((p, k) => {
          const expected = p.bpm + (p.slope + c.slope) / 2,
            jump = Math.min(4, Math.abs(Math.log2(c.bpm / expected)) * 28),
            value = cost[k] + jump + Math.min(0.5, Math.abs(c.slope - p.slope) * 0.05);
          if (value < best) [best, from[j]] = [value, k];
        });
        return best - c.score;
      });
      back.push(from);
      cost = next;
    }
    let j = cost.indexOf(Math.min(...cost));
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i];
      Object.assign(f, f.list[j], { usual });
      if (i) j = back[i - 1][j];
    }
    return frames;
  }
  /** Cuts the track into steady pieces, steps and ramps. */
  function split(track, main, duration, measure, events) {
    const same = (f, bpm) => Math.abs(f.bpm / bpm - 1) < 0.007 && Math.abs(f.slope) < 1.6,
      runs = [];
    for (let i = 0; i < track.length;) {
      let j = i + 1;
      while (j < track.length && same(track[j], track[i].bpm) && same(track[i], track[i].bpm)) j++;
      if (j - i >= 5) runs.push({ from: i, to: j - 1, bpm: median(track.slice(i, j).map((f) => f.bpm)) });
      i = Math.max(i + 1, j);
    }
    // Neighbouring runs of one tempo belong together when only silence lies between them.
    const steady = [];
    for (const run of runs) {
      // Twice or half the main tempo is the same grid: keep to the number chosen for the song.
      if ([0.5, 2].some((k) => Math.abs(run.bpm / main.bpm / k - 1) < 0.012)) run.bpm = main.bpm;
      const last = steady.at(-1);
      if (last && Math.abs(last.bpm / run.bpm - 1) < 0.007) {
        const between = track.slice(last.to + 1, run.from);
        if (!moving(between, last.bpm)) {
          last.to = run.to;
          continue;
        }
      }
      steady.push({ ...run });
    }
    if (!steady.length) return [{ ...main, kind: 'steady' }];
    const out = [];
    steady.forEach((run, i) => {
      const start = i ? track[run.from].time : 0,
        end = i + 1 < steady.length ? track[run.to].time : duration;
      if (end - start < 4 && steady.length > 1) return;
      const piece =
        Math.abs(run.bpm / main.bpm - 1) < 0.007 && steady.length === 1
          ? { ...main }
          : measure(run.bpm, start, end);
      out.push({ ...piece, start, end, kind: 'steady' });
    });
    // The same BPM comes back after a break: the longest piece knows it best.
    for (const p of out.slice().sort((a, b) => b.end - b.start - a.end + a.start))
      for (const o of out) if (o !== p && Math.abs(o.bpm / p.bpm - 1) < 0.0015) o.bpm = p.bpm;
    const result = out.length ? [out[0]] : [{ ...main, kind: 'steady' }];
    for (const piece of out.slice(1)) {
      const before = result.at(-1),
        gap = track.filter((f) => f.time > before.end && f.time < piece.start);
      if (gap.length >= 3 && moving(gap, before.bpm)) {
        let ramp = fitRamp(events, before, piece, gap);
        // Half the speed may give a simple line where the doubled one zigzags.
        if (result.length === 1 && before.bpm > 150 && (!ramp || ramp.knots.length > 3)) {
          const slow = measure(before.bpm / 2, before.start, before.end),
            other = fitRamp(events, slow, piece, gap, true);
          if (
            other &&
            (!ramp || other.score - other.knots.length * 0.04 > ramp.score - ramp.knots.length * 0.04)
          ) {
            Object.assign(before, { ...slow, start: before.start, end: before.end });
            ramp = other;
          }
        }
        if (ramp) {
          before.end = ramp.start;
          piece.start = ramp.end;
          result.push(ramp, piece);
          continue;
        }
      }
      const at = boundary(
        events,
        before,
        piece,
        Math.max(before.start + 2, before.end - 4),
        Math.min(piece.end - 2, piece.start + 4),
      );
      before.end = piece.start = at;
      result.push(piece);
    }
    return result;
  }
  /** True when the tempo clearly goes elsewhere, and not just because nothing is heard. */
  function moving(frames, bpm) {
    const away = frames.filter(
      (f) => Math.abs(f.bpm / bpm - 1) > 0.015 && f.score > f.usual * 0.55 && f.score > f.base * 1.35,
    );
    return away.length >= 3 && away.length > frames.length * 0.4;
  }
  /** Beats passed since `knots[0].time` on a tempo that is linear between knots. */
  function beatsAt(knots, time) {
    let sum = 0;
    for (let i = 1; i < knots.length; i++) {
      const a = knots[i - 1],
        b = knots[i],
        length = b.time - a.time,
        t = Math.min(time, b.time) - a.time;
      if (t <= 0) return sum;
      sum += (a.bpm * t + ((b.bpm - a.bpm) * t * t) / (2 * length)) / 60;
    }
    const last = knots.at(-1);
    return time > last.time ? sum + ((time - last.time) * last.bpm) / 60 : sum;
  }
  /** Straight lines through the tempo track, moved until the starts of the sounds fit best. */
  function fitRamp(events, before, after, seen, unify = false) {
    // The track may have followed the double or the half; bring every second to the side of the straight line.
    const gap = seen.map((f, i) => {
      if (!unify) return f;
      const line = before.bpm + ((after.bpm - before.bpm) * i) / seen.length,
        k = [0.5, 1, 2].reduce((a, b) =>
          Math.abs(Math.log2((f.bpm * b) / line)) < Math.abs(Math.log2((f.bpm * a) / line)) - 0.02 ? b : a,
        );
      return { ...f, bpm: f.bpm * k };
    });
    // Few knots: ends plus the turning points of the track.
    let knots = [
      { time: gap[0].time - 1, bpm: before.bpm },
      { time: gap.at(-1).time + 1, bpm: after.bpm },
    ];
    const line = (t) => {
      let i = 1;
      while (i < knots.length - 1 && knots[i].time < t) i++;
      const a = knots[i - 1],
        b = knots[i];
      return a.bpm + ((b.bpm - a.bpm) * (t - a.time)) / (b.time - a.time || 1);
    };
    while (knots.length < 6) {
      let worst = null,
        most = 0.03;
      for (const f of gap) {
        if (f.score < f.usual * 0.5) continue;
        const off = Math.abs(f.bpm / line(f.time) - 1);
        if (off > most && knots.every((k) => Math.abs(k.time - f.time) > 1.5)) [most, worst] = [off, f];
      }
      if (!worst) break;
      knots.push({ time: worst.time, bpm: worst.bpm });
      knots.sort((a, b) => a.time - b.time);
    }
    const from = before.phase,
      near = events.filter(
        (e) => e.time > knots[0].time - 3 && e.time < Math.min(after.end, knots.at(-1).time + 8),
      ),
      weight = near.reduce((s, e) => s + e.strength, 0) || 1,
      quality = (list) => {
        // Beat position runs on from the steady part before, so the ramp has to arrive in phase as well.
        const start = ((list[0].time - from) * before.bpm) / 60;
        let sum = 0;
        for (const e of near) {
          const beat =
            e.time < list[0].time ? ((e.time - from) * before.bpm) / 60 : start + beatsAt(list, e.time);
          sum +=
            e.strength * (Math.cos(TAU * 4 * beat) + Math.cos(TAU * 2 * beat) + 0.5 * Math.cos(TAU * beat));
        }
        return sum / weight;
      };
    let best = quality(knots);
    const tune = (list, score, steps) => {
      let step = steps;
      for (let round = 0; round < 60 && step[0] > 0.002; round++) {
        let better = false;
        for (let i = 0; i < list.length; i++)
          for (const [key, size] of [
            ['time', step[0]],
            ['bpm', step[1]],
          ]) {
            if (key === 'bpm' && (i === 0 || i === list.length - 1)) continue;
            for (const d of [-size, size]) {
              const next = list.map((k, n) => (n === i ? { ...k, [key]: k[key] + d } : k));
              if (next.some((k, n) => n && k.time - next[n - 1].time < 0.4)) continue;
              const q = quality(next);
              if (q > score) [list, score, better] = [next, q, true];
            }
          }
        if (!better) step = step.map((x) => x / 1.7);
      }
      return [list, score];
    };
    // The landscape has many small hills: start from several nearby curves and keep the best.
    let list = knots;
    const tries = [];
    for (const shift of [-1, -0.5, 0, 0.5, 1])
      for (const stretch of [-1, -0.5, 0, 0.5, 1])
        for (const drop of [-10, -8, -6, -4, -2, 0, 2, 4, 6])
          tries.push(
            knots.map((k, i) => ({
              time: k.time + (i === 0 ? shift : i === knots.length - 1 ? stretch : 0),
              bpm: i && i < knots.length - 1 ? k.bpm + drop : k.bpm,
            })),
          );
    const ranked = tries.map((t) => [t, quality(t)]).sort((a, b) => b[1] - a[1]);
    for (const [t, q] of ranked.slice(0, 24)) {
      const [l, v] = tune(t, q, [0.25, 1.5]);
      if (v > best) [list, best] = [l, v];
    }
    // A composer writes round numbers. Take them when they fit as well.
    for (let i = 1; i < list.length - 1; i++)
      for (const unit of [10, 5, 1]) {
        const round = Math.round(list[i].bpm / unit) * unit;
        if (Math.abs(round - list[i].bpm) > unit * 0.35) continue;
        const [l, v] = tune(
          list.map((k, n) => (n === i ? { ...k, bpm: round } : k)),
          -9,
          [0.06, 0],
        );
        if (v > best * 0.97) {
          list = l;
          break;
        }
      }
    if (best < 0.35) return null;
    return {
      kind: 'ramp',
      start: list[0].time,
      end: list.at(-1).time,
      bpm: before.bpm,
      to: after.bpm,
      phase: from,
      knots: list.map((k) => ({ time: +k.time.toFixed(4), bpm: +k.bpm.toFixed(3) })),
      score: clamp(best / 2.2, 0, 1),
    };
  }
  /** BPMList nodes on whole beats, so that every beat of every piece lies where it is heard. */
  function layBeats(pieces, firstBeat) {
    const nodes = [];
    let beat = 0,
      time = firstBeat,
      bpm = pieces[0].bpm;
    const add = (at, value, clock, confidence) => {
      if (Math.abs(value - bpm) < 1e-4) return;
      nodes.push({ beat: at, bpm: +value.toFixed(4), time: clock, confidence });
      bpm = value;
    };
    // Whole beats up to a moment at the present tempo.
    const walk = (until) => {
      const count = Math.max(0, Math.floor(((until - time) * bpm) / 60 + 1e-6));
      beat += count;
      time += (count * 60) / bpm;
    };
    for (let i = 1; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.kind === 'ramp') {
        walk(p.start);
        const next = pieces[i + 1],
          total = (t) =>
            t < p.start ? ((t - time) * p.bpm) / 60 : ((p.start - time) * p.bpm) / 60 + beatsAt(p.knots, t);
        // Times of the whole beats through the ramp.
        const times = [time];
        for (let k = 1; times.at(-1) < p.end && k < 4000; k++) {
          let lo = times.at(-1),
            hi = lo + 4;
          for (let n = 0; n < 50; n++) {
            const mid = (lo + hi) / 2;
            if (total(mid) < k) lo = mid;
            else hi = mid;
          }
          times.push(hi);
        }
        // Land exactly on the grid of the next piece; the few milliseconds are shared by all beats.
        if (next) {
          const quarter = 15 / next.bpm,
            last = times.at(-1),
            target = next.phase + Math.round((last - next.phase) / quarter) * quarter,
            miss = Math.abs(target - last) < quarter * 0.4 ? target - last : 0;
          times.forEach((t, k) => (times[k] = t + (miss * k) / (times.length - 1)));
        }
        for (let k = 1; k < times.length; k++) {
          add(beat, 60 / (times[k] - times[k - 1]), times[k - 1], p.score);
          beat++;
        }
        time = times.at(-1);
        if (next) add(beat, next.bpm, time, next.score);
        i++;
        continue;
      }
      walk(p.start);
      const length = 60 / p.bpm,
        own = p.phase + Math.ceil((time - p.phase) / length - 1e-3) * length;
      // The first beat of the new grid follows after one beat of whatever length fits.
      if (own - time > 0.004) {
        const rest = own - time < Math.min(length, 60 / bpm) * 0.4 ? own + length - time : own - time;
        add(beat, 60 / rest, time, p.score);
        beat++;
        time += rest;
      }
      add(beat, p.bpm, time, p.score);
    }
    return nodes;
  }
  /** The moment where the starts stop following one grid and follow the next. */
  function boundary(events, a, b, from, to) {
    const near = events.filter((e) => e.time >= from && e.time <= to),
      fits = (e, s) => {
        const quarter = 15 / s.bpm,
          x = (e.time - s.phase) / quarter;
        return e.strength * Math.exp(-0.5 * (((x - Math.round(x)) * quarter) / 0.011) ** 2);
      };
    let sum = near.reduce((s, e) => s + fits(e, b), 0),
      best = sum,
      at = from;
    for (const e of near) {
      sum += fits(e, a) - fits(e, b);
      if (sum > best) [best, at] = [sum, e.time + 0.01];
    }
    return at;
  }
  root.DCTiming = { detect, novelty, combine, normalise, octave, pulseEvents, refine, fftPlan, ALL, BASS };
})(typeof self !== 'undefined' ? self : globalThis);
