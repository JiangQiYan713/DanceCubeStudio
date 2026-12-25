/*
 * Automatic charting engine.
 * Designed and written by Claude (Anthropic), 2026. Runs locally; no model or network is involved.
 *
 * The chart is planned the way a charter works, one decision per stage:
 *   1. evidence()   which sounds start on every slot of the beat grid, and how likely a charter uses it
 *   2. planBars()   loudness and repeats of each bar decide how many notes it may hold
 *   3. planStyles() two-bar phrases share the requested pattern weights, each going where it fits
 *   4. pickRhythm() the best slots of a bar, favouring a steady pulse and rhythms already heard
 *   5. shape()      accents become chords, sustained sounds become holds
 *   6. assign()     beam search over two hands: travel, jacks, alternation, melody and motifs
 *      (6.17.14: or, with options.writer === 'hands', DCHandsWriter in hands-writer.js — the lanes after
 *      the 手序分析's templates, reviewed bar by bar in app/generator.js)
 * The numbers in "Learned" are statistics of 400 featured community charts by 83 charters; no chart or
 * part of one is included. See docs/AUTO-CHARTING.md for the reasoning and the measured results.
 */
(function (root) {
  'use strict';
  const C = root.DCCore;
  const BAR = 4;
  const RING = [3, 4, 5, 2, 1, 0]; // lanes in clockwise order, used by slides
  const HANDS = [
    [0, 1, 2],
    [3, 4, 5],
  ];
  const hand = (lane) => (lane < 3 ? 0 : 1);
  const row = (lane) => lane % 3;
  const mirror = (lane) => (lane + 3) % 6;

  /** Piecewise linear lookup in [[x, y], …]. */
  function curve(points, x) {
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++)
      if (x <= points[i][0]) {
        const [x0, y0] = points[i - 1],
          [x1, y1] = points[i];
        return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      }
    return points.at(-1)[1];
  }
  /* ---- Learned ---- */
  // Median notes per second, share of doubles among all moments, share of holds among all notes.
  const RATE = [[1, 1], [2, 1.5], [4, 2.3], [6, 2.8], [8, 3.7], [10, 4.7], [12, 5.6], [14, 6.2], [16, 7.3], [18, 8.3], [19, 9], [20, 9.8], [25, 13], [30, 16], [50, 22], [100, 34]]; // prettier-ignore
  const CHORDS = [[1, 0], [3, 0.1], [5, 0.26], [8, 0.33], [12, 0.37], [20, 0.37], [100, 0.5]]; // prettier-ignore
  const HOLDS = [[1, 0.08], [4, 0.11], [7, 0.17], [12, 0.17], [20, 0.15], [100, 0.12]]; // prettier-ignore
  /* Will a charter put a note here? Logistic weights: the eight bands (kick … hats), on the beat, on the
     half beat, constant, stronger neighbour, same place one bar away. For levels 6, 12 and 17. */
  const NOTE_MODEL = [
    [6, [0.27, 0.24, 0.43, 0.42, 0.3, 0.7, -0.4, 0.3, 2.2, 0.3, -2.7, -1.4, 0.6]],
    [12, [0.23, 0, 0.43, 0.92, 1.06, 0.95, 0, 0.31, 1.45, 0.7, -2.7, -0.8, 0.6]],
    [17, [0.32, 0.22, 0.59, 1.07, 1.7, 0.8, 0.83, 0.42, 0.9, 0.88, -3.3, -1.1, 0.85]],
  ];
  // And if there is a note, will it be a double? Bands, on the beat, on the half beat.
  const CHORD_MODEL = [
    [6, [0, 0.2, 0.2, 0.15, 0.05, 0.3, 0, 0, 0.3, 0]],
    [12, [0.08, 0.1, 0.23, 0.19, 0.2, 0.11, 0, 0.32, 1.29, 0.43]],
    [17, [0, 0.08, 0.21, 0.38, 0.5, 0, 0.18, 1.09, 1.56, 0.53]],
  ];
  function modelFor(models, level) {
    return models[0][1].map((_, k) =>
      curve(
        models.map(([at, weights]) => [at, weights[k]]),
        level,
      ),
    );
  }
  const GAP = [[1, 0.34], [4, 0.25], [7, 0.16], [10, 0.12], [13, 0.068], [17, 0.06], [20, 0.05], [30, 0.035], [100, 0.02]]; // prettier-ignore

  /** Limits for one level. `profiles` may carry the measured rate of the user's own reference charts. */
  function policyFor(level, profiles, options) {
    const near = (profiles || [])
        .filter((p) => p.rate > 0)
        .sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level))[0],
      learned = near ? C.clamp(near.rate / curve(RATE, near.level), 0.95, 1.12) : 1,
      distance = near ? Math.max(0, 1 - Math.abs(near.level - level) / 6) : 0,
      rate = curve(RATE, level) * (1 + (learned - 1) * distance),
      multi = options.allowMulti === true;
    return {
      reference: near?.level,
      rate,
      minInterval: curve(GAP, level),
      maxPerSecond: Math.ceil(rate * 1.9 + 1),
      chordRate: curve(CHORDS, level),
      holdRate: curve(HOLDS, level),
      level,
      maxHands: multi ? C.clamp(+options.maxChord || 3, 2, 6) : 2,
      multi,
    };
  }

  /* ---- 1. Evidence on the beat grid ---- */
  /** From the exact note starts (6 ms, eight bands); analyses without them use the coarse frames below. */
  function exactSignals(analysis, options) {
    const nov = analysis.novelty;
    if (!nov?.bands?.length || !nov.bands[0].length) return null;
    const low = +options.freqLow || 0,
      high = +options.freqHigh || Infinity,
      // A band counts when the chosen range touches it (each spans about an octave).
      inside = nov.centers.map((f) => f * 1.5 >= low && f / 1.5 <= high),
      curves = nov.bands.map((band, b) => (inside[b] || !inside.some(Boolean) ? band : null)),
      blank = new Float32Array(nov.bands[0].length),
      mix = (weights) => {
        const out = new Float32Array(blank.length);
        weights.forEach((w, b) => {
          if (w && curves[b]) for (let i = 0; i < out.length; i++) out[i] += curves[b][i] * w;
        });
        return out;
      },
      at = (signal, time) => {
        const x = (time - nov.start) / nov.hop;
        let best = 0;
        for (let i = Math.max(0, Math.ceil(x - 2.2)); i <= x + 2.2 && i < signal.length; i++)
          best = Math.max(best, signal[i] * (1 - Math.abs(i - x) * 0.1));
        return best;
      };
    return {
      at,
      curves: curves.map((c) => c || blank),
      bands: [
        mix([0.65, 0.45, 0, 0, 0, 0, 0, 0]),
        mix([0, 0, 0.3, 0.4, 0.45, 0, 0, 0]),
        mix([0, 0, 0, 0, 0, 0.45, 0.4, 0.3]),
      ],
      total: mix([0.22, 0.16, 0.14, 0.18, 0.2, 0.2, 0.14, 0.1]),
    };
  }
  function coarseSignals(analysis, options) {
    const bands = novelty(analysis, options),
      hop = analysis.hop || 0.02,
      centre = (analysis.windowSize || 0) / (2 * (analysis.sampleRate || 44100));
    return {
      bands,
      total: bands[0].map((_, i) => bands[0][i] * 0.4 + bands[1][i] * 0.35 + bands[2][i] * 0.25),
      at: (signal, time) => {
        const x = (time - centre) / hop,
          first = Math.ceil(x - 1.3),
          last = Math.floor(x + 1.3);
        let best = 0;
        for (let i = Math.max(0, first); i <= last && i < signal.length; i++)
          best = Math.max(best, signal[i] * (1 - Math.abs(i - x) * 0.25));
        return best;
      },
    };
  }
  function novelty(analysis, options) {
    const frames = analysis.frames,
      low = +options.freqLow || 0,
      high = +options.freqHigh || Infinity,
      centers = analysis.bandCenters || [],
      groups = [[], [], []];
    centers.forEach((f, i) => {
      if (f >= low && f <= high) groups[f < 180 ? 0 : f < 2200 ? 1 : 2].push(i);
    });
    const banded = !!frames[0]?.bandFlux && groups.some((g) => g.length);
    const signals = groups.map((bands) =>
        Float64Array.from(frames, (f) =>
          banded ? bands.reduce((sum, i) => sum + (f.bandFlux[i] || 0), 0) : (f.flux ?? f.onset ?? 0),
        ),
      ),
      ascending = (part) => Array.from(part).sort((a, b) => a - b),
      tops = signals.map((raw) => {
        const sorted = ascending(raw.filter((v) => v > 0));
        return sorted[Math.floor(sorted.length * 0.96)] || 0;
      }),
      loudest = Math.max(...tops) || 1,
      reach = Math.max(1, Math.round(3 / (analysis.hop || 0.02))),
      step = Math.max(1, Math.round(reach / 6));
    return signals.map((raw, g) => {
      // Compare with the usual level and the loudest starts nearby: quiet passages are read as well as
      // loud ones, and a band with nothing but even noise stays at zero.
      const local = [];
      for (let i = 0; i < raw.length; i += step) {
        const part = ascending(raw.subarray(Math.max(0, i - reach), i + reach)),
          usual = part[part.length >> 1] || 0,
          top = part[Math.floor(part.length * 0.96)] || 0;
        local.push([usual * 0.6, Math.max(top - usual * 0.6, tops[g] * 0.3, loudest * 0.06)]);
      }
      return raw.map((v, i) => {
        const [usual, span] = local[Math.min(local.length - 1, Math.round(i / step))];
        return C.clamp((v - usual) / span, 0, 1.25);
      });
    });
  }
  /**
   * Songs drift: a break may be a quarter beat longer than the tempo says, and a rounded BPM slowly slips.
   * For every bar, find where the beat is really heard: a quarter-beat phase plus a small time shift.
   * The grid itself is untouched; the phase only tells which slots count as "on the beat".
   */
  function alignment(chart, power, firstBeat, lastBeat, stop) {
    const PHASES = [0, 0.25, 0.5, 0.75],
      SHIFTS = Array.from({ length: 13 }, (_, i) => (i - 6) * 0.005),
      first = Math.floor(firstBeat / BAR),
      count = Math.max(1, Math.ceil(lastBeat / BAR) - first),
      table = Array.from({ length: count }, (_, i) =>
        PHASES.map((phase) =>
          SHIFTS.map((shift) => {
            let sum = 0;
            for (let k = 0; k < BAR; k++) {
              const beat = (first + i) * BAR + k + phase,
                time = C.beatToTime(chart, beat),
                half = C.beatToTime(chart, beat + 0.5);
              if (time >= 0 && time < stop) sum += power(time + shift);
              if (half >= 0 && half < stop) sum += power(half + shift) * 0.8;
            }
            return sum * (1 - Math.abs(shift) * 1.5) * (phase === 0 ? 1.04 : phase === 0.5 ? 1.02 : 1);
          }),
        ),
      ),
      phases = new Map(),
      lags = new Map();
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const score = PHASES.map((_, p) =>
          SHIFTS.map((_, s) => {
            let sum = 0;
            for (let j = Math.max(0, i - 5); j <= Math.min(count - 1, i + 5); j++) sum += table[j][p][s];
            return sum;
          }),
        ),
        best = score.map((row) => Math.max(...row)),
        top = best.indexOf(Math.max(...best));
      // Off-beat bass is common and is not a moved beat, so half a beat needs clear proof; going home is easy.
      if (best[top] > best[phase] * (top === 0 ? 1 : top === 2 ? 1.28 : 1.1)) phase = top;
      phases.set(first + i, PHASES[phase]);
      lags.set(first + i, SHIFTS[score[phase].indexOf(best[phase])]);
    }
    return { phases, lags };
  }
  function evidence(chart, analysis, options, policy) {
    const exact = exactSignals(analysis, options),
      { bands, total, at } = exact || coarseSignals(analysis, options),
      hop = analysis.hop || 0.02,
      noteModel = modelFor(NOTE_MODEL, policy.level),
      chordModel = modelFor(CHORD_MODEL, policy.level),
      stop = analysis.duration - 0.12,
      lastBeat = C.timeToBeat(chart, stop),
      firstBeat = Math.max(0, Math.ceil(C.timeToBeat(chart, 0)));
    const { phases, lags } = alignment(chart, (time) => at(total, time), firstBeat, lastBeat, stop),
      detected = new Map((analysis.gridOnsets || []).map((o) => [Math.round(o.gridBeat * 48), o.strength])),
      bars = [];
    for (let b = Math.floor(firstBeat / BAR); b * BAR < lastBeat; b++) {
      const lag = lags.get(b) ?? 0,
        phase = phases.get(b) ?? 0,
        slot = (beat, division) => {
          const time = C.beatToTime(chart, beat);
          if (beat < 0 || time < 0 || time >= stop) return null;
          const frame = analysis.frames[C.clamp(Math.round(time / hop), 0, analysis.frames.length - 1)],
            [low, mid, high] = bands.map((s) => at(s, time + lag)),
            power = at(total, time + lag) + 0.25 * (detected.get(Math.round(beat * 48)) || 0);
          return {
            beat,
            time,
            division,
            low: Math.min(1.25, low),
            mid: Math.min(1.25, mid),
            high: Math.min(1.25, high),
            power: Math.min(1.5, power),
            db: frame.db ?? -20,
            sounds: exact && exact.curves.map((c) => at(c, time + lag)),
          };
        },
        grid = (division) =>
          Array.from({ length: BAR * division }, (_, i) => slot(b * BAR + i / division, division)).filter(
            Boolean,
          ),
        beatLength = C.beatToTime(chart, b * BAR + 1) - C.beatToTime(chart, b * BAR),
        fine = policy.minInterval <= beatLength / 8 + 0.002 ? 8 : 4;
      let slots = grid(fine);
      // Triplets only when the sounds between the beats clearly sit on thirds.
      const mean = (list) => list.reduce((s, x) => s + x.power, 0) / (list.length || 1),
        thirds = grid(3),
        off = (list) => list.filter((s) => !Number.isInteger(+s.beat.toFixed(6))),
        straight = Math.max(
          mean(slots.filter((s) => s.beat % 1 === 0.5)),
          mean(slots.filter((s) => s.beat % 1 === 0.25 || s.beat % 1 === 0.75)),
        );
      if (mean(off(thirds)) > (exact ? 0.12 : 0.42) && mean(off(thirds)) > straight * 1.45) slots = thirds;
      for (const s of slots)
        s.within = +((s.beat - b * BAR - (s.division === 3 ? 0 : phase) + BAR) % BAR).toFixed(6);
      bars.push({ index: b, slots, beatLength, phase, lag });
    }
    if (exact) judge(bars, noteModel, chordModel);
    return bars;
  }

  /** How likely a charter plays each slot, and plays it as a double, with the learned weights. */
  function judge(bars, noteModel, chordModel) {
    const slots = bars.flatMap((bar) => bar.slots),
      body = (s) => (s ? s.sounds.slice(2).reduce((a, b) => a + b, 0) / 6 : 0),
      places = new Map(slots.map((s) => [Math.round(s.beat * 48), s])),
      far = (s, beats) => body(places.get(Math.round((s.beat + beats) * 48)));
    for (const s of slots) {
      const on = Number.isInteger(s.within) ? 1 : 0,
        half = +(s.within % 1).toFixed(4) === 0.5 ? 1 : 0,
        between = s.division === 8 && !Number.isInteger(+(s.within * 4).toFixed(4)) ? 1 : 0,
        facts = [
          ...s.sounds,
          on,
          half,
          1,
          Math.max(far(s, -0.25), far(s, 0.25)),
          (far(s, -BAR) + far(s, BAR)) / 2,
        ],
        value = facts.reduce((sum, x, k) => sum + x * noteModel[k], 0) - between * 2.2;
      s.likely = 1 / (1 + Math.exp(-value));
      s.accent = [...s.sounds, on, half].reduce((sum, x, k) => sum + x * chordModel[k], 0);
    }
  }

  /* ---- 2. Budgets and repeats ---- */
  function planBars(bars, analysis, policy) {
    const hop = analysis.hop || 0.02;
    for (const bar of bars) {
      const start = bar.slots[0]?.time ?? 0,
        end = start + bar.beatLength * BAR,
        frames = analysis.frames.slice(Math.floor(start / hop), Math.max(1, Math.ceil(end / hop)));
      bar.energy = frames.reduce((s, f) => s + (f.rms || 0), 0) / (frames.length || 1);
      const powers = bar.slots.map((s) => s.power).sort((a, b) => b - a);
      bar.activity = powers.slice(0, 8).reduce((s, x) => s + x, 0) / 8;
      bar.silent = !frames.some((f) => (f.db ?? -20) > -50) || !bar.slots.length;
    }
    const heard = bars.filter((b) => !b.silent),
      rank = heard.map((b) => b.energy).sort((a, b) => a - b),
      level = (v) => rank.findIndex((x) => x >= v) / Math.max(1, rank.length - 1),
      loud = rank[Math.floor(rank.length * 0.75)] || 1;
    for (const bar of heard) {
      const near = heard.filter((b) => Math.abs(b.index - bar.index) <= 1),
        energy = near.reduce((s, b) => s + b.energy, 0) / near.length;
      bar.intensity =
        C.clamp(energy / loud, 0.1, 1) * 0.5 + C.clamp(level(bar.energy), 0, 1) * 0.2 + bar.activity * 0.3;
      bar.factor = 0.3 + bar.intensity;
    }
    // With learned likelihoods, a bar holds about as many notes as charters would find in it.
    if (heard.some((b) => b.slots[0]?.likely !== undefined)) {
      for (const bar of heard) bar.expected = bar.slots.reduce((s, x) => s + x.likely, 0);
      const average = (key) => heard.reduce((s, b) => s + b[key], 0) / heard.length || 1,
        expected = average('expected'),
        factor = average('factor');
      for (const bar of heard) bar.factor = (bar.factor / factor) * 0.3 + (bar.expected / expected) * 0.7;
    }
    const mean = heard.reduce((s, b) => s + b.factor, 0) / (heard.length || 1);
    for (const bar of heard)
      bar.budget = ((policy.rate * bar.factor) / mean / (1 + policy.chordRate)) * bar.beatLength * BAR;
    // Point every bar at the most similar earlier one: same sound, same rhythm.
    const unit = (bar) => {
      const v = bar.slots.flatMap((s) => [s.low, s.mid, s.high]),
        avg = v.reduce((a, b) => a + b, 0) / (v.length || 1),
        centred = v.map((x) => x - avg),
        size = Math.hypot(...centred) || 1;
      return centred.map((x) => x / size);
    };
    heard.forEach((bar) => (bar.vector = unit(bar)));
    heard.forEach((bar, i) => {
      let best = 0.55;
      for (let j = Math.max(0, i - 64); j < i; j++) {
        const other = heard[j];
        if (other.vector.length !== bar.vector.length) continue;
        const distance = bar.index - other.index,
          near = [1, 2, 4, 8, 16, 32].includes(distance) ? 0.06 : 0,
          same = bar.vector.reduce((s, x, k) => s + x * other.vector[k], 0) + near;
        if (same > best) [best, bar.source] = [same, other];
      }
      bar.similarity = bar.source ? Math.min(1, best) : 0;
    });
    return heard;
  }

  /* ---- 3. Pattern of every two-bar phrase ---- */
  function planStyles(bars, weights, random) {
    const names = Object.keys(weights).filter((k) => weights[k] > 0),
      total = names.reduce((s, k) => s + weights[k], 0),
      used = Object.fromEntries(names.map((k) => [k, 0])),
      phrases = new Map();
    for (const bar of bars) {
      const key = Math.floor(bar.index / 2);
      phrases.has(key) ? phrases.get(key).push(bar) : phrases.set(key, [bar]);
    }
    let done = 0,
      last = null;
    for (const list of phrases.values()) {
      const slots = list.flatMap((b) => b.slots),
        mean = (pick) => slots.reduce((s, x) => s + pick(x), 0) / (slots.length || 1),
        intensity = list.reduce((s, b) => s + b.intensity, 0) / list.length,
        onBeat = mean((s) => (s.within % 1 === 0 ? s.power * 4 : 0)),
        offBeat = mean((s) => (s.within % 1 === 0.5 ? s.power * 4 : 0)),
        steady = 1 - Math.min(1, Math.abs(onBeat - offBeat)),
        mid = mean((s) => s.mid),
        low = mean((s) => s.low),
        fit = {
          双押海: 0.4 + intensity,
          交互: 0.5 + steady * 0.7,
          纵连: 0.4 + low * 1.4,
          滑键: 0.5 + mid * 1.2,
          散点: 0.9,
          锁手: 1.3 - intensity * 0.7,
          跳拍: 0.5 + Math.max(0, offBeat - onBeat * 0.7) * 1.2,
          复合: 0.3 + intensity * 1.1,
          协调: 0.9,
        };
      let style = null;
      // A repeated phrase keeps its pattern, as long as that pattern has not overrun its share.
      const source = list[0].similarity > 0.8 && list[0].source?.style;
      if (source && used[source] < ((weights[source] / total) * (done + 1) + 1) * 1.25) style = source;
      else {
        let best = -Infinity;
        for (const name of names) {
          const owed = (weights[name] / total) * (done + 1) - used[name],
            score = owed + Math.log(fit[name] || 0.8) * 0.9 + random() * 0.5 - (name === last ? 0.25 : 0);
          if (score > best) [best, style] = [score, name];
        }
      }
      used[style]++;
      done++;
      last = style;
      for (const bar of list) bar.style = style;
    }
  }

  /* ---- 4. Rhythm ---- */
  function pickRhythm(bars, policy, options, random) {
    const floor = 0.62 - C.clamp(+options.sensitivity || 50, 0, 100) * 0.0034;
    let previous = -10;
    for (const bar of bars) {
      const style = bar.style,
        spacing = (bar.beatLength * BAR) / Math.max(0.5, bar.budget),
        // The steady pulse: the subdivision whose spacing is closest to what the budget asks for.
        pulse = [1, 2, 4]
          .filter((d) => bar.beatLength / d >= policy.minInterval)
          .sort(
            (a, b) =>
              Math.abs(Math.log(bar.beatLength / a / spacing)) -
              Math.abs(Math.log(bar.beatLength / b / spacing)),
          )[0],
        repeated = new Set(
          bar.similarity > 0.62 ? (bar.source.picked || []).map((s) => Math.round(s.within * 48)) : [],
        ),
        scored = bar.slots
          .map((slot, i) => {
            const within = slot.within,
              onBeat = Number.isInteger(within),
              half = Number.isInteger(+(within * 2).toFixed(6)),
              around = Math.max(bar.slots[i - 1]?.power || 0, bar.slots[i + 1]?.power || 0);
            let score;
            if (slot.likely === undefined) {
              score = slot.power + 0.2 * Math.max(0, slot.power - around);
              score += within === 0 ? 0.22 : onBeat ? 0.16 : half ? 0.08 : 0;
              if (pulse && Number.isInteger(+(within * pulse).toFixed(6))) score += 0.26;
            } else {
              // The learned likelihood already knows about the beat; a steady pulse needs less help.
              score = floor + 0.02 + slot.likely * 0.9;
              if (pulse && Number.isInteger(+(within * pulse).toFixed(6))) score += 0.1;
              if (slot.power < 0.05) score -= 0.3;
            }
            if (repeated.has(Math.round(within * 48)))
              score += (slot.likely === undefined ? 0.45 : 0.3) * bar.similarity;
            if (style === '跳拍') score += onBeat && within !== 0 ? -0.3 : half ? 0.25 : 0;
            if (slot.db < -48) score = 0;
            return { slot, score: score + random() * 0.03 };
          })
          .filter(
            (x) =>
              x.slot.power > (x.slot.likely === undefined ? floor * 0.42 : floor * 0.1) && x.score > floor,
          )
          .sort((a, b) => b.score - a.score),
        chordy = style === '双押海' ? 0.85 : 1,
        count = Math.max(1, Math.round(bar.budget * chordy)),
        picked = [];
      for (const { slot } of scored) {
        if (picked.length >= count) break;
        if (slot.time - previous < policy.minInterval - 1e-4) continue;
        const gap = Math.min(...picked.map((s) => Math.abs(s.time - slot.time)), 10);
        if (gap < policy.minInterval - 1e-4) continue;
        picked.push(slot);
      }
      picked.sort((a, b) => a.beat - b.beat);
      bar.picked = picked;
      if (picked.length) previous = picked.at(-1).time;
    }
  }

  /* ---- 5. Chords and holds ---- */
  function shape(bars, analysis, policy, level) {
    const hop = analysis.hop || 0.02,
      groups = bars.flatMap((bar) => bar.picked.map((slot) => ({ slot, bar, size: 1, length: 0 }))),
      rms = (time) =>
        analysis.frames[C.clamp(Math.round(time / hop), 0, analysis.frames.length - 1)].rms || 0,
      share = (list, rate, rank) => {
        const count = Math.round(list.length * C.clamp(rate, 0, 1));
        return list
          .slice()
          .sort((a, b) => rank(b) - rank(a))
          .slice(0, count);
      },
      joined = level >= 11,
      phrases = new Map();
    groups.forEach((g, i) => {
      g.next = groups[i + 1]?.slot || null;
      g.room = Math.min(
        g.next ? g.next.time - g.slot.time : 1,
        i ? g.slot.time - groups[i - 1].slot.time : 1,
      );
      const key = Math.floor(g.bar.index / 2);
      phrases.has(key) ? phrases.get(key).push(g) : phrases.set(key, [g]);
    });
    const chordStyle = { 双押海: 1.6, 复合: 1.2, 协调: 1.2, 交互: 0.7, 滑键: 0.75, 纵连: 0.85, 锁手: 0.75, 散点: 0.85 },
      holdStyle = { 锁手: 2.6, 复合: 1, 纵连: 0.7, 双押海: 0.7, 协调: 1.4, 滑键: 0.7 }; // prettier-ignore
    for (const list of phrases.values()) {
      const style = list[0].bar.style,
        intensity = list[0].bar.intensity || 0.5,
        accent = (g) =>
          (g.slot.accent ??
            g.slot.low * 0.7 + g.slot.high * 0.45 + g.slot.mid * 0.2 + (g.slot.within % 1 === 0 ? 0.25 : 0)) +
          (g.slot.within === 0 ? 0.15 : 0) -
          // Players dislike a double squeezed into a fast run.
          (g.room < 0.11 ? 0.9 : g.room < 0.14 ? 0.35 : 0);
      let chords = policy.chordRate * (chordStyle[style] ?? 1) * (0.55 + intensity * 0.65);
      if (style === '双押海' && level >= 7) chords = Math.max(chords, 0.3);
      for (const g of share(list, Math.min(0.95, chords), accent)) g.size = 2;
      if (policy.multi && level >= 16)
        for (const g of share(
          list.filter((g) => g.size === 2),
          0.3,
          accent,
        ))
          g.size = policy.maxHands;
      // How well the sound is carried after its start, and up to where.
      for (const g of list) {
        const beat = g.bar.beatLength,
          limit = 4,
          peak = Math.max(rms(g.slot.time + 0.03), rms(g.slot.time + 0.06), 1e-6);
        let length = 0,
          kept = 0;
        for (let step = 0.5; step <= limit; step += 0.5) {
          const value = Math.min(1, rms(g.slot.time + step * beat) / peak);
          if (value < 0.62) break;
          kept += value;
          length = step;
        }
        const until = g.next ? g.next.beat - g.slot.beat : length;
        g.carried = length;
        g.sustain = kept / limit + g.slot.mid * 0.5 + Math.min(1, until) * 0.5;
      }
      const holds = share(
        list.filter(
          (g) =>
            g.carried > 0 &&
            (!g.next ||
              (g.next.beat - g.slot.beat - (joined ? 0 : 0.25)) * g.bar.beatLength > (joined ? 0.17 : 0.115)),
        ),
        1.25 * policy.holdRate * (1 + policy.chordRate) * (holdStyle[style] ?? 1),
        (g) => g.sustain,
      );
      for (const g of holds) {
        const beat = g.bar.beatLength,
          until = g.next ? g.next.beat - g.slot.beat : g.carried,
          quarter = (x) => Math.floor(x * 4 + 1e-6) / 4,
          // Charters release half a beat before the next note. Only 锁手 holds one hand through notes.
          // From level 11 on, a short hold lasts until the other hand plays the next note.
          alone =
            joined && until <= 1 && until * beat < 0.45
              ? until
              : until > 0.75
                ? quarter(until - (until * beat < 0.45 ? 0.25 : 0.5))
                : quarter(until - 0.25),
          through = style === '锁手' && level >= 9 && (until <= 1 || level >= 13) ? 2.5 : 0;
        g.length = Math.min(g.carried, Math.max(alone, through));
        if (g.length * beat < 0.115) g.length = 0;
      }
    }
    // Sliding one-second limit over the finished counts.
    const window = [];
    return groups.filter((g) => {
      while (window.length && window[0].slot.time <= g.slot.time - 1) window.shift();
      const now = window.reduce((s, x) => s + x.size, 0);
      if (now + g.size > policy.maxPerSecond) g.size = policy.maxPerSecond - now;
      if (g.size < 1) return false;
      window.push(g);
      return true;
    });
  }

  /* ---- 6. Lanes ---- */
  const BEAM = 24,
    // Two neighbouring lanes under one hand: about 30 % of all doubles in featured charts.
    CLOSE = [
      [0, 1],
      [1, 2],
      [3, 4],
      [4, 5],
    ];
  function assign(chart, groups, profiles, policy, level, random) {
    const reference = (profiles || []).reduce(
        (a, b) => (!a || Math.abs(b.level - level) < Math.abs(a.level - level) ? b : a),
        null,
      ),
      habit = Array.from({ length: 6 }, (_, a) => {
        const line = reference?.transitions?.[a] || Array(6).fill(1),
          sum = line.reduce((x, y) => x + y, 0);
        return line.map((x) => -Math.log((x + 1) / (sum + 6)) - Math.log(6));
      }),
      pairs = HANDS[0].flatMap((a) => HANDS[1].map((b) => [a, b])),
      ease = C.clamp(1.25 - level * 0.022, 0.45, 1.2);
    let states = [
        { cost: 0, last: [null, null], at: [-10, -10], free: [-10, -10], lanes: [], before: [], count: Array(6).fill(0), path: null },
      ], // prettier-ignore
      previous = null,
      bar = null,
      direction = 1;
    const commit = () => {
      const best = states[0],
        chosen = [];
      for (let p = best.path; p && p.group.bar === bar; p = p.parent) chosen.push(p);
      if (bar) bar.lanes = new Map(chosen.map((p) => [Math.round(p.group.slot.within * 48), p.lanes]));
      states = [best];
    };
    for (const group of groups) {
      const { slot, size } = group;
      if (group.bar !== bar) {
        commit();
        bar = group.bar;
        direction = random() < 0.5 ? -1 : 1;
        // Repeats alternate between the same hands and mirrored hands.
        bar.mirrored = !!bar.source && !bar.source.mirrored && bar.index % 4 >= 2;
      }
      const style = bar.style,
        brightness = (s) => (s.high + s.mid * 0.4) / (s.low + s.mid + s.high + 0.05),
        rise = previous ? brightness(slot) - brightness(previous.slot) : 0,
        copy = bar.similarity > 0.7 ? bar.source.lanes?.get(Math.round(slot.within * 48)) : null,
        motif = copy && (bar.mirrored ? copy.map(mirror) : copy),
        end = group.length ? C.beatToTime(chart, slot.beat + group.length) : null,
        nextTime = group.next?.time ?? Infinity,
        grown = [];
      for (const state of states) {
        const open = [0, 1].filter((h) => state.free[h] <= slot.time - 0.03),
          close =
            // While the other hand holds, two more lanes would make three.
            size === 2 && level >= 5 && group.room > 0.13 && open.length === 2 ? CLOSE : [],
          choices =
            size >= 2 && open.length === 2
              ? [...pairs, ...close]
              : open.flatMap((h) => HANDS[h].map((lane) => [lane]));
        for (const lanes of choices) {
          const together = lanes.length === 2 && hand(lanes[0]) === hand(lanes[1]);
          let cost = random() * (lanes.length === 2 ? 0.7 : 0.3) + (together ? 0.42 : 0);
          for (const lane of lanes) {
            const h = hand(lane),
              wait = Math.max(0.02, slot.time - Math.max(state.at[h], state.free[h] - 0.03)),
              from = state.last[h],
              move = from === null ? 0 : Math.abs(from - lane);
            if (together && lane === lanes[1]) {
              cost += (state.count[lane] - Math.min(...state.count)) * 0.012;
              continue; // one movement for both
            }
            if (move) {
              cost += 0.17 * ease * move * Math.pow(0.17 / wait, 1.5);
              if (wait < 0.085) cost += 5;
              else if (wait < 0.12 && move > 1) cost += 2.2;
            } else if (from !== null && wait < 0.24) {
              const pressed = Math.pow(0.2 / wait, 2);
              cost += style === '纵连' && wait >= 0.105 ? -0.9 : 0.7 * ease * pressed;
              if (wait < 0.09) cost += 3;
            }
            cost += (state.count[lane] - Math.min(...state.count)) * 0.012;
          }
          const lead = lanes[0],
            last = state.lanes[0];
          // Alternating goes on across a double in between.
          if (
            style === '交互' &&
            lanes.length === 1 &&
            state.lanes.length === 2 &&
            state.single !== undefined
          )
            cost += hand(lead) === hand(state.single) ? 0.6 : 0;
          if (lanes.length === 1 && state.lanes.length === 1) {
            const sameHand = hand(lead) === hand(last),
              near = previous ? slot.time - previous.slot.time : 1;
            if (sameHand && lead !== last)
              cost += (style === '交互' ? 0.5 : near < 0.105 ? 0.4 : 0.04) * Math.min(1.6, 0.2 / near);
            if (style === '交互' && sameHand) cost += 0.95;
            // Rolling over neighbouring lanes with one hand is as common as alternating.
            else if (sameHand && Math.abs(lead - last) === 1 && near > 0.1) cost -= 0.2;
            if (style === '滑键') {
              const step = (RING.indexOf(lead) - RING.indexOf(last) + 6) % 6;
              cost += step === (direction + 6) % 6 ? -1.7 : step === 1 || step === 5 ? -0.3 : 0.5;
            }
            if (style === '协调') cost += lead === mirror(last) ? -0.9 : sameHand ? 0.3 : 0;
            if (style === '散点' || style === '复合' || style === '跳拍') {
              cost += habit[last][lead] * 0.4;
              if (state.before.includes(lead)) cost += 0.25;
            }
            // Brighter sound: move up. Darker sound: move down.
            if (Math.abs(rise) > 0.08) cost += 0.45 * Math.sign(rise) * Math.sign(row(lead) - row(last));
          } else if (lanes.length === 2) {
            // Charters use all shapes about equally often, so only the same double again costs extra.
            const shape = together ? 0 : Math.abs(row(lanes[0]) - row(lanes[1]));
            if (style === '协调') cost += shape * 0.2;
            if (state.double?.every((l) => lanes.includes(l))) cost += 0.5;
          }
          if (motif) {
            const same = lanes.filter((l) => motif.includes(l)).length;
            cost -= (1.5 * same) / Math.max(lanes.length, motif.length);
          }
          // Holds: one hand may hold on while the other plays; both only when nothing follows.
          const holds = lanes.map((lane, i) => {
            if (end === null) return null;
            if (together && end > nextTime + 1e-6) return null;
            const other = 1 - hand(lane),
              otherBusy = lanes.length === 1 || together ? state.free[other] > slot.time : i > 0;
            if (end > nextTime - 0.06 && otherBusy) return null;
            return slot.beat + group.length;
          });
          const next = {
            cost: state.cost + cost,
            last: state.last.slice(),
            at: state.at.slice(),
            free: state.free.slice(),
            lanes,
            before: state.lanes,
            double: lanes.length === 2 ? lanes : state.double,
            single: lanes.length === 1 ? lead : state.single,
            count: state.count.slice(),
            path: { group, lanes, holds, parent: state.path },
          };
          lanes.forEach((lane, i) => {
            const h = hand(lane);
            next.last[h] = lane;
            next.at[h] = slot.time;
            next.free[h] = holds[i] === null ? slot.time : end + 0.05;
            next.count[lane]++;
          });
          grown.push(next);
        }
      }
      if (!grown.length) continue; // both hands are holding
      grown.sort((a, b) => a.cost - b.cost);
      states = grown.slice(0, BEAM);
      previous = group;
    }
    const steps = [];
    for (let p = states[0].path; p; p = p.parent) steps.push(p);
    return steps.reverse();
  }

  function generatePlan(chart, analysis, profiles, options) {
    const level = C.clamp(+options.level || 1, 1, 100),
      weights = options.weights || {};
    if (!Object.values(weights).some((w) => w > 0)) throw Error('至少开启一种配置权重');
    if (!analysis?.frames?.length) throw Error('没有可用的音频分析结果，请先分析音频');
    const random = root.DCRhythm.randomizer(options.seed || 7321),
      policy = policyFor(level, profiles, options),
      bars = evidence(chart, analysis, options, policy),
      heard = planBars(bars, analysis, policy);
    planStyles(heard, weights, random);
    let groups = [];
    // Slots that fail the evidence or spacing rules leave the budget unspent; raise it a little and retry.
    for (let round = 0; round < 4; round++) {
      pickRhythm(heard, policy, options, random);
      groups = shape(heard, analysis, policy, level);
      if (!groups.length) break;
      const span = groups.at(-1).slot.time - groups[0].slot.time,
        rate = groups.reduce((s, g) => s + g.size, 0) / Math.max(1, span),
        missing = policy.rate / rate;
      if ((missing > 0.96 && missing < 1.05) || round === 3) break;
      for (const bar of heard) bar.budget *= C.clamp(missing, 0.7, 1.2);
    }
    if (!groups.length) throw Error('没有找到落在节拍网格上的鼓点，请先校准 BPM / Offset 或调整频率区间');
    const notes = [],
      patterns = {};
    const writer = options.writer === 'hands' && root.DCHandsWriter,
      steps = writer
        ? writer.assign(chart, groups, { seed: options.seed, attempts: options.attempts, level })
        : assign(chart, groups, profiles, policy, level, random);
    for (const { group, lanes, holds } of steps) {
      const configuration = group.bar.style,
        all = lanes.slice(),
        beat = +group.slot.beat.toFixed(7);
      // Chords beyond two hands (only when allowed) add the neighbouring lanes of a free hand.
      for (const lane of [1, 4, 0, 3, 2, 5])
        if (
          all.length < group.size &&
          lanes.length === 2 &&
          holds.every((h) => h === null) &&
          !all.includes(lane)
        )
          all.push(lane);
      all.forEach((lane, i) => {
        const end = holds[i] ?? null;
        notes.push({
          id: C.uid(),
          lane,
          beat,
          end: end === null ? null : +end.toFixed(7),
          configuration,
          // (the bar, for the 手序 review; app/generator.js takes it off again)
          ...(writer ? { bar: group.bar.index } : {}),
        });
        patterns[configuration] = (patterns[configuration] || 0) + 1;
      });
    }
    notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
    const effects = !options.useEffects
        ? []
        : chart.effects.length
          ? C.clone(chart.effects)
          : (analysis.sections || []).map((s) => ({
              beat: C.beatArray(Math.max(0, C.timeToBeat(chart, s.start))),
              scroll: s.kind === 'chorus' ? 1.2 : 1,
            })),
      first = C.beatToTime(chart, notes[0].beat),
      span = Math.max(1, C.beatToTime(chart, notes.at(-1).beat) - first),
      rate = notes.length / span;
    return {
      notes,
      effects,
      patterns,
      referenceLevel: policy.reference ?? level,
      writer: writer ? 'hands' : 'charting-3',
      targetCount: notes.length,
      policy: {
        maxHands: policy.maxHands,
        minInterval: policy.minInterval,
        maxPerSecond: policy.maxPerSecond,
      },
      report: {
        rate: +rate.toFixed(2),
        targetRate: +policy.rate.toFixed(2),
        chords: +(groups.filter((g) => g.size > 1).length / groups.length).toFixed(3),
        holds: +(notes.filter((n) => n.end !== null).length / notes.length).toFixed(3),
        clear: +(groups.filter((g) => g.slot.power >= 0.4).length / groups.length).toFixed(3),
        shifted: heard.filter((b) => b.phase).length,
        bars: heard.length,
      },
    };
  }
  root.DCCharting = { generatePlan, policyFor };
})(typeof window === 'undefined' ? globalThis : window);
