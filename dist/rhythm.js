/* Beat-grid-aware local onset analysis, two-hand generation, and preview indexing. */
(function (root) {
  'use strict';
  const C = root.DCCore;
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
          tolerance = Math.min(0.045, Math.max(0.016, (a.hop || 0.02) * 1.45));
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
  function generatePlan(chart, analysis, profiles, options) {
    const random = randomizer(options.seed || 7321),
      level = C.clamp(+options.level || 1, 1, 100),
      weights = options.weights || {},
      names = Object.keys(weights).filter((k) => weights[k] > 0);
    if (!names.length) throw Error('至少开启一种配置权重');
    const ref = profiles.reduce((a, b) => (Math.abs(a.level - level) < Math.abs(b.level - level) ? a : b)),
      multi = options.allowMulti === true,
      maxHands = multi ? C.clamp(+options.maxChord || 3, 2, 6) : 2;
    let events = analysis.gridOnsets || gridOnsets(chart, analysis, options);
    if (!events.length) throw Error('没有通过节拍网格校验的鼓点，请先校准 BPM / Offset 或调整频率区间');
    events = events.filter((o) => o.time >= 0 && o.time < analysis.duration - 0.12);
    const minInterval =
        level >= 100
          ? 0.012
          : level > 30
            ? 0.035
            : level >= 20
              ? 0.055
              : level >= 16
                ? 0.075
                : level >= 12
                  ? 0.095
                  : level >= 8
                    ? 0.13
                    : level >= 5
                      ? 0.18
                      : 0.25,
      maxPerSecond =
        level >= 100
          ? 160
          : level >= 25
            ? 15
            : level >= 20
              ? 11
              : level >= 16
                ? 8
                : level >= 12
                  ? 6
                  : level >= 8
                    ? 4
                    : level >= 5
                      ? 2.8
                      : 1.8,
      maxDivision =
        level >= 100 ? 64 : level >= 20 ? 32 : level >= 14 ? 16 : level >= 8 ? 8 : level >= 4 ? 4 : 2;
    const notes = [],
      patterns = {},
      laneEnd = Array(6).fill(-10),
      laneStart = Array(6).fill(-10),
      handEnd = [-10, -10],
      handLast = [null, null],
      ring = [3, 4, 5, 2, 1, 0];
    let prevTime = -10,
      lastLane = 0,
      pattern = '散点',
      block = -1,
      motif = [];
    function learnedLane(last) {
      const row = ref.transitions?.[last] || Array(6).fill(1);
      let value = random() * row.reduce((a, b) => a + b, 0);
      for (let i = 0; i < 6; i++) {
        value -= row[i];
        if (value <= 0) return i;
      }
      return 0;
    }
    function choose() {
      let v = random() * names.reduce((s, k) => s + weights[k], 0);
      for (const k of names) {
        v -= weights[k];
        if (v <= 0) return k;
      }
      return names.at(-1);
    }
    for (let i = 0; i < events.length; i++) {
      const e = events[i],
        beat = e.gridBeat,
        time = e.time;
      if (time - prevTime < minInterval || (e.division > maxDivision && !e.dense)) continue;
      if (Math.floor(beat / 8) !== block) {
        block = Math.floor(beat / 8);
        pattern = choose();
        motif = ref.blocks?.[Math.floor(random() * (ref.blocks?.length || 1))] || [];
      }
      const active = notes.filter((n) => n.end !== null && n.end > beat),
        recent = notes.filter((n) => time - C.beatToTime(chart, n.beat) < 1);
      if (recent.length >= maxPerSecond) continue;
      const skeleton = motif.some((n) => Math.abs(n.beat - (beat % 8)) < 0.045);
      const density =
          level >= 100
            ? 1
            : Math.min(0.99, (0.18 + level * 0.043) * C.clamp((ref.density || 1.5) / 1.5, 0.65, 1.35)),
        section = analysis.sections?.find((s) => time >= s.start && time < s.end);
      if (
        random() >
        density *
          (section?.kind === 'chorus' ? 1.15 : 0.9) *
          (e.strength > 0.75 ? 1.3 : 1) *
          (skeleton ? 1.15 : 0.92)
      )
        continue;
      let lane =
          pattern === '纵连'
            ? lastLane
            : pattern === '交互'
              ? (lastLane < 3 ? 3 : 0) + Math.floor(random() * 3)
              : pattern === '滑键'
                ? ring[(ring.indexOf(lastLane) + 1) % 6]
                : pattern === '协调'
                  ? (Math.floor(beat) + (Math.floor(beat * 2) % 2) * 3) % 6
                  : learnedLane(lastLane),
        lanes = [lane],
        end = null;
      if (pattern === '跳拍' && Number.isInteger(beat) && random() < 0.5) continue;
      if (
        pattern === '双押海' ||
        (pattern === '复合' && random() < 0.4) ||
        (pattern === '协调' && random() < 0.25)
      )
        lanes.push((lane + 3) % 6);
      if (multi && level >= 16 && random() < 0.25)
        for (let j = 1; j < maxHands; j++) lanes.push((lane + j) % 6);
      // Very dense detected passages become holds, instead of long bursts of tiny taps.
      if ((e.dense && level < 100) || (pattern === '锁手' && random() < 0.6)) {
        let last = i;
        while (
          last + 1 < events.length &&
          events[last + 1].time - events[last].time < 0.14 &&
          events[last + 1].time - time < 1.6
        )
          last++;
        const endTime = Math.max(time + 0.25, events[last].time),
          endCandidate = C.timeToBeat(chart, Math.min(analysis.duration - 0.1, endTime));
        end = Math.max(beat + 0.5, Math.round(endCandidate * 4) / 4);
        if (pattern === '锁手') end = Math.max(end, beat + 1);
      }
      if (level < 7) lanes = lanes.slice(0, 1);
      lanes = [...new Set(lanes)];
      const free = Math.max(0, Math.min(maxHands - active.length, Math.floor(maxPerSecond - recent.length)));
      let added = 0;
      for (const l of lanes) {
        if (added >= free) break;
        const hand = l < 3 ? 0 : 1;
        if (laneEnd[l] > time - 0.085 || time - laneStart[l] < minInterval) continue;
        if (
          !multi &&
          (active.some((n) => (n.lane < 3 ? 0 : 1) === hand) ||
            (handLast[hand] !== null && handLast[hand] !== l && time - handEnd[hand] < 0.12))
        )
          continue;
        const n = { id: C.uid(), lane: l, beat, end, configuration: pattern };
        if (notes.some((o) => C.overlaps(o, n))) continue;
        notes.push(n);
        laneStart[l] = time;
        laneEnd[l] = end === null ? time : C.beatToTime(chart, end);
        handEnd[hand] = laneEnd[l];
        handLast[hand] = l;
        added++;
        patterns[pattern] = (patterns[pattern] || 0) + 1;
        lastLane = l;
      }
      if (added) prevTime = time;
    }
    const effects = options.useEffects
      ? chart.effects.length
        ? C.clone(chart.effects)
        : analysis.sections?.map((s) => ({
            beat: C.beatArray(Math.max(0, C.timeToBeat(chart, s.start))),
            scroll: s.kind === 'chorus' ? 1.2 : 1,
          })) || []
      : [];
    return {
      notes: notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane),
      effects,
      patterns,
      referenceLevel: ref.level,
      targetCount: notes.length,
      policy: { maxHands, minInterval, maxPerSecond },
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
    query(time) {
      return this.buckets.get(Math.floor(time * 4)) || this.uncached(time);
    }
    async preload(start, end, checkpoint, onProgress) {
      const a = Math.floor(start * 4),
        b = Math.ceil(end * 4);
      for (let key = a; key <= b; key++) {
        this.buckets.set(key, this.uncached(key / 4, (key + 1) / 4));
        if ((key - a) % 16 === 0) {
          onProgress((key - a) / Math.max(1, b - a));
          await checkpoint();
        }
      }
      onProgress(1);
    }
  }
  root.DCRhythm = { gridOnsets, generatePlan, PreviewIndex, lowerBound };
})(typeof window === 'undefined' ? globalThis : window);
