/* Beat-grid-aware local onset analysis, seeded random numbers, and preview indexing. */
(function (root) {
  'use strict';
  const C = root.DCCore;
  /** Peaks of the exact note starts inside the chosen frequency range. */
  function exactOnsets(a, low, high, sensitivity) {
    const { bands, centers, hop, start } = a.novelty,
      weights = [0.5, 0.35, 0.6, 0.9, 1.3, 0.9, 0.8, 0.45].map((w, b) =>
        centers[b] * 1.5 >= low && centers[b] / 1.5 <= high ? w : 0,
      ),
      total = weights.reduce((s, w) => s + w, 0) || 1,
      curve = new Float32Array(bands[0].length),
      out = [];
    bands.forEach((band, b) => {
      if (weights[b]) for (let i = 0; i < curve.length; i++) curve[i] += (band[i] * weights[b]) / total;
    });
    const sorted = curve.filter((v) => v > 0).sort(),
      loud = sorted[Math.floor(sorted.length * 0.97)] || 1,
      floor = loud * (0.62 - sensitivity * 0.0052),
      reach = Math.round(0.05 / hop);
    for (let i = 1; i < curve.length - 1; i++) {
      const value = curve[i];
      if (value < floor || value < curve[i - 1] || value <= curve[i + 1]) continue;
      let top = true;
      for (let j = Math.max(0, i - reach); top && j <= i + reach && j < curve.length; j++)
        if (curve[j] > value) top = false;
      const time = start + i * hop;
      if (!top || time < 0) continue;
      const frame = a.frames[Math.min(a.frames.length - 1, Math.round(time / a.hop))];
      if ((frame?.db ?? -20) < -53) continue;
      out.push({ time, strength: C.clamp(0.25 + (0.55 * value) / loud, 0.05, 1) });
    }
    return out;
  }
  function gridOnsets(chart, a, options = {}) {
    if (!a?.frames?.length) return [];
    const low = +options.freqLow || 0,
      high = +options.freqHigh || a.sampleRate / 2,
      sensitivity = +options.sensitivity || 50,
      bandIndices = (a.bandCenters || [])
        .map((f, i) => (f >= low && f <= high ? i : -1))
        .filter((i) => i >= 0),
      signal = a.frames.map((f) =>
        f.bandFlux && bandIndices.length
          ? bandIndices.reduce((sum, i) => sum + (f.bandFlux[i] || 0), 0)
          : (f.flux ?? f.onset ?? 0),
      ),
      sorted = signal.filter((x) => x > 0).sort((a, b) => a - b),
      scale = sorted[Math.floor(sorted.length * 0.9)] || 1,
      observed = [];
    for (let i = 1; i < signal.length - 1; i++) {
      const value = signal[i];
      if (
        value < signal[i - 1] ||
        value <= signal[i + 1] ||
        a.frames[i].db < -53 ||
        (a.frames[i].flux != null && a.frames[i].flux < Math.max(0.006, 0.017 - sensitivity * 0.0001))
      )
        continue;
      let avg = 0,
        sq = 0,
        n = 0;
      for (let j = Math.max(0, i - 12); j <= Math.min(signal.length - 1, i + 12); j++) {
        avg += signal[j];
        sq += signal[j] ** 2;
        n++;
      }
      avg /= n;
      const deviation = Math.sqrt(Math.max(0, sq / n - avg * avg)),
        threshold = avg + (1.35 - sensitivity * 0.009) * deviation;
      if (value < threshold || value < scale * (0.5 - sensitivity * 0.0035)) continue;
      const time = i * a.hop + (a.windowSize || 0) / (2 * (a.sampleRate || 44100)),
        strength = C.clamp((value - threshold) / (scale || 1) + 0.38, 0.05, 1);
      if (!observed.length || time - observed.at(-1).time > 0.055) observed.push({ time, strength });
      else if (strength > observed.at(-1).strength) observed[observed.length - 1] = { time, strength };
    }
    // Preserve precise worker peaks when band-flux data is unavailable (older caches).
    if (!a.frames[0].bandFlux && a.onsetTimes?.length) {
      observed.length = 0;
      observed.push(...a.onsetTimes.filter((o) => o.strength >= 0.64 - sensitivity * 0.004));
    }
    const exact = !!a.novelty?.bands?.length;
    if (exact) {
      observed.length = 0;
      observed.push(...exactOnsets(a, low, high, sensitivity));
    }
    const output = new Map(),
      triplets = [];
    for (const o of observed) {
      const beat = C.timeToBeat(chart, o.time);
      if (beat < 0) continue;
      let best = null;
      for (const d of [1, 2, 4, 8, 16, 32, 3, 6]) {
        const q = Math.round(beat * d) / d,
          t = C.beatToTime(chart, q),
          error = Math.abs(t - o.time),
          tolerance = exact ? 0.03 : Math.min(0.045, Math.max(0.016, (a.hop || 0.02) * 1.45));
        if (error > tolerance) continue;
        const uncommon = d === 3 || d === 6,
          score = error / tolerance + Math.log2(d) * 0.11 + (uncommon ? 0.24 : 0);
        if (!best || score < best.score)
          best = {
            gridBeat: q,
            division: d,
            time: t,
            observedTime: o.time,
            errorMs: (o.time - t) * 1000,
            strength: o.strength,
            score,
            uncommon,
          };
      }
      if (best) (best.uncommon ? triplets : []).push(best);
      if (best && !best.uncommon) {
        const key = best.gridBeat.toFixed(7),
          prior = output.get(key);
        if (!prior || best.strength > prior.strength) output.set(key, best);
      }
    }
    for (const o of triplets)
      if (triplets.filter((p) => Math.abs(p.gridBeat - o.gridBeat) < 4).length >= 3 && o.strength > 0.35) {
        const key = o.gridBeat.toFixed(7);
        if (!output.has(key)) output.set(key, o);
      }
    const points = [...output.values()].sort((a, b) => a.time - b.time);
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        parts = C.beatParts(p.gridBeat, p.division);
      p.beat = parts;
      p.label = '[' + parts.join(',') + ']';
      p.confidence = C.clamp(p.strength * (1 - Math.min(0.8, Math.abs(p.errorMs) / 80)), 0, 1);
      const near = points.filter((q) => Math.abs(q.time - p.time) < 0.3).length;
      p.dense = near >= 5;
      p.kind = p.dense ? '密集候选' : p.uncommon ? '三连音候选' : '鼓点候选';
    }
    return points;
  }
  function randomizer(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lowerBound(list, value, key) {
    let lo = 0,
      hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (key(list[mid]) < value) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  const BUCKET_LIMIT = 2400; // quarter seconds: ten minutes
  class PreviewIndex {
    constructor(items, nodes, speed) {
      this.items = items;
      this.nodes = nodes;
      this.speed = speed;
      this.byScroll = items.slice().sort((a, b) => a.scroll - b.scroll);
      this.real = items.filter((i) => !C.isFake(i.n));
      this.byLane = Array.from({ length: 6 }, (_, lane) => this.real.filter((i) => i.n.lane === lane));
      this.holds = this.real.filter((i) => i.end !== null);
      this.buckets = new Map();
    }
    summary(time) {
      const count = lowerBound(this.real, time + 1e-8, (i) => i.time),
        recent = this.byLane.map((l) => l[lowerBound(l, time + 1e-8, (i) => i.time) - 1] || null);
      return { count, recent };
    }
    uncached(time, until = time) {
      const values = [C.scrollIntegral(this.nodes, 0, time), C.scrollIntegral(this.nodes, 0, until)];
      for (const n of this.nodes)
        if (n.time > time && n.time < until) values.push(C.scrollIntegral(this.nodes, 0, n.time));
      const min = Math.min(...values) - 0.18 / this.speed,
        max = Math.max(...values) + 1 / this.speed,
        a = lowerBound(this.byScroll, min, (i) => i.scroll),
        b = lowerBound(this.byScroll, max + 1e-7, (i) => i.scroll),
        out = new Set(this.byScroll.slice(a, b));
      for (const i of this.holds) if (i.time <= until && i.end >= time) out.add(i);
      return [...out].sort((a, b) => a.time - b.time || a.n.lane - b.n.lane);
    }
    /*
     * 6.10.4: every quarter second is worked out once and kept, also without preloading. Before, a quarter
     * that was not preloaded was worked out again on every frame (all holds walked, a set, an array and a
     * sort each time); with no frame limit that made enough garbage for the page to stop now and then and
     * clean up. At most BUCKET_LIMIT quarters are kept; past that the oldest goes first.
     */
    query(time) {
      const key = Math.floor(time * 4);
      let bucket = this.buckets.get(key);
      if (!bucket) {
        bucket = this.uncached(key / 4, (key + 1) / 4);
        this.buckets.set(key, bucket);
        if (this.buckets.size > BUCKET_LIMIT) this.buckets.delete(this.buckets.keys().next().value);
      }
      return bucket;
    }
    async preload(start, end, checkpoint, onProgress) {
      const a = Math.floor(start * 4),
        b = Math.ceil(end * 4);
      for (let key = a; key <= b; key++) {
        // Quarters already worked out stay as they are: only the missing ones are added.
        if (!this.buckets.has(key)) this.buckets.set(key, this.uncached(key / 4, (key + 1) / 4));
        if ((key - a) % 16 === 0) {
          onProgress((key - a) / Math.max(1, b - a));
          await checkpoint();
        }
      }
      onProgress(1);
    }
  }
  root.DCRhythm = { gridOnsets, randomizer, PreviewIndex, lowerBound };
})(typeof window === 'undefined' ? globalThis : window);
