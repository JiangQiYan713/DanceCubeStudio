/*
 * 对线: gives a chart a new BPMList without moving its notes in time, then puts every note on a beat line.
 * Needed for charts written against a wrong tempo, e.g. a song with a ritardando charted at one fixed BPM:
 * there the notes were placed by ear and lie between the lines. By Claude (Anthropic), 6.5.0.
 *
 * All moments of the chart are decided together (Viterbi): a note may move to a nearby line, simple
 * divisions are preferred, neighbouring notes should move by about the same amount, and their order stays.
 */
(function (root) {
  'use strict';
  const C = root.DCCore;
  // How unusual a line of this division is.
  const LINES = [
      [1, 0],
      [2, 0.15],
      [4, 0.45],
      [3, 1.2],
      [8, 1.5],
      [6, 1.7],
      [12, 2.8],
      [16, 2.8],
    ],
    SPREAD = 0.024, // seconds a hand-placed note is usually off
    DRIFT = 0.012; // seconds by which that changes from note to note

  /** Beat lines near `beat`: [{ beat, cost, off }], off in seconds. The last one leaves the note as it is. */
  function candidates(chart, time, reach) {
    const beat = C.timeToBeat(chart, time),
      found = new Map();
    for (const [division, cost] of LINES)
      for (const step of [Math.floor(beat * division), Math.ceil(beat * division)]) {
        const line = step / division,
          key = Math.round(line * 48);
        if (line < 0 || (found.has(key) && found.get(key).cost <= cost)) continue;
        const off = C.beatToTime(chart, line) - time;
        if (Math.abs(off) <= reach) found.set(key, { beat: line, cost, off, division });
      }
    return [...found.values(), { beat: Math.max(0, beat), cost: 7, off: 0, division: 0 }];
  }

  /**
   * times: ascending, distinct. Returns one candidate per time, in rising order. Two moments may share a line
   * when `together(i)` says that moment i and the one before were meant to be simultaneous.
   */
  function decide(chart, times, reach, together) {
    let row = [];
    const rows = [];
    times.forEach((time, i) => {
      const before = row;
      row = candidates(chart, time, reach).map((c) => {
        const own = c.cost + (c.off / SPREAD) ** 2;
        let best = i ? Infinity : 0,
          from = -1;
        // After a pause the player's or charter's offset may have changed.
        const loose = i ? Math.min(3, 1 + (time - times[i - 1]) / 2) : 1;
        const same = i > 0 && together(i);
        before.forEach((p, k) => {
          if (p.beat >= c.beat - 1 / 64 && !(same && Math.abs(p.beat - c.beat) < 1e-9)) return;
          const value = p.total + Math.min(4, ((c.off - p.off) / (DRIFT * loose)) ** 2 * 0.5);
          if (value < best) [best, from] = [value, k];
        });
        return { ...c, total: best + own, from };
      });
      rows.push(row);
    });
    let at = row.reduce((best, c, k) => (c.total < row[best].total ? k : best), 0);
    const out = [];
    for (let i = rows.length - 1; i >= 0; i--) {
      out.push(rows[i][at]);
      at = rows[i][at].from;
    }
    return out.reverse();
  }

  /**
   * chart: a classic chart; timing: { bpm, offset, timings, method, confidence } or null to keep its BPMList.
   * Returns { chart, report: { notes, moved, aligned, kept, mean, largest } }; times in milliseconds.
   */
  function realign(chart, timing, { reach = 0.07 } = {}) {
    if (chart.mode === 'show') throw Error('秀谱暂不支持对线，请选择保留拍数');
    const next = timing ? C.applyTiming(chart, timing) : C.validateChart(C.clone(chart)),
      key = (beat) => Math.round(beat * 960),
      when = new Map(),
      lanes = new Map(),
      add = (beat, lane) => {
        when.set(key(beat), C.beatToTime(chart, beat));
        if (!lanes.has(key(beat))) lanes.set(key(beat), new Set());
        lanes.get(key(beat)).add(lane);
      };
    for (const n of chart.notes) {
      add(n.beat, n.lane);
      if (n.end !== null) add(n.end, n.lane);
    }
    // Moments closer than 4 ms are one moment, written a little differently.
    const moments = [...when].sort((a, b) => a[1] - b[1]),
      times = [],
      used = [],
      index = new Map();
    for (const [k, time] of moments) {
      if (!times.length || time - times.at(-1) > 0.004) {
        times.push(time);
        used.push(new Set());
      }
      for (const lane of lanes.get(k)) used.at(-1).add(lane);
      index.set(k, times.length - 1);
    }
    // A hold released, or a double struck, by ear a few milliseconds beside the other note.
    const together = (i) =>
        times[i] - times[i - 1] < 0.03 && ![...used[i]].some((lane) => used[i - 1].has(lane)),
      chosen = decide(next, times, reach, together),
      put = (beat) => +chosen[index.get(key(beat))].beat.toFixed(9);
    next.notes = chart.notes
      .map((n) => {
        const beat = put(n.beat);
        return { ...C.clone(n), beat, end: n.end === null ? null : Math.max(beat, put(n.end)) };
      })
      .sort((a, b) => a.beat - b.beat || a.lane - b.lane);
    next.effects = chart.effects.map((e) => {
      const time = C.beatToTime(chart, C.beatValue(e.beat)),
        near = candidates(next, time, reach).reduce((a, b) =>
          a.cost + (a.off / SPREAD) ** 2 <= b.cost + (b.off / SPREAD) ** 2 ? a : b,
        );
      return { ...C.clone(e), beat: C.beatArray(near.beat) };
    });
    const offs = chart.notes.map((n) => Math.abs(chosen[index.get(key(n.beat))].off) * 1000);
    return {
      chart: C.validateChart(next),
      report: {
        notes: chart.notes.length,
        moved: offs.filter((v) => v > 1).length,
        aligned: chart.notes.filter((n) => chosen[index.get(key(n.beat))].division).length,
        kept: chart.notes.filter((n) => !chosen[index.get(key(n.beat))].division).length,
        mean: offs.length ? offs.reduce((a, b) => a + b, 0) / offs.length : 0,
        largest: Math.max(0, ...offs),
      },
    };
  }
  root.DCRealign = { realign };
})(typeof window === 'undefined' ? globalThis : window);
