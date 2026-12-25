/* Ghost tolerant radial colour profiles and rhythm priors. Local and deterministic. */
'use strict';
(function (root) {
  const R = root.DCRecCore,
    C = root.DCCore,
    clamp = C.clamp,
    median = (a) => {
      const s = a.slice().sort((a, b) => a - b);
      return s.length ? s[Math.floor(s.length / 2)] : 0;
    };
  function scanGhost(frame, g, templates, { threshold = 0.58, background = null } = {}) {
    const out = [],
      w = frame.width,
      h = frame.height,
      p = frame.data,
      bg = background?.data;
    for (let lane = 0; lane < 6; lane++) {
      const dx = g.points[lane][0] - g.center[0],
        dy = g.points[lane][1] - g.center[1],
        radius = Math.hypot(dx, dy),
        nx = dx / radius,
        ny = dy / radius,
        step = 1 / radius,
        half = Math.max(3, g.size * 0.55),
        profiles = [[], [], []],
        positions = [];
      for (let q = 0.22; q <= 1.2; q += step) {
        const x = g.center[0] + dx * q,
          y = g.center[1] + dy * q,
          values = [0, 0, 0];
        let total = 0;
        for (let cross = -half; cross <= half; cross += 1.5) {
          const sx = Math.round(x - ny * cross),
            sy = Math.round(y + nx * cross);
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          const k = (sy * w + sx) * 4,
            r = p[k] / 255,
            green = p[k + 1] / 255,
            b = p[k + 2] / 255,
            max = Math.max(r, green, b),
            min = Math.min(r, green, b),
            sat = (max - min) / (max || 1),
            change = bg
              ? clamp(
                  (Math.abs(r - bg[k] / 255) +
                    Math.abs(green - bg[k + 1] / 255) +
                    Math.abs(b - bg[k + 2] / 255) -
                    0.1) *
                    3,
                  0,
                  1,
                )
              : 1;
          total++;
          if (max < 0.34 || change <= 0) continue;
          const blue = sat > 0.24 && b > r * 1.17 && green > r * 1.1 && b > green * 0.72,
            warm = sat > 0.24 && r > b * 1.18 && green > b * 0.65 && r > green * 0.78;
          if (blue) values[0] += sat * change * max;
          if (warm) values[1] += sat * change * max;
          if (sat < 0.25 && max > 0.48) values[2] += change * max * 0.65;
        }
        positions.push({ x, y, q });
        for (let kind = 0; kind < 3; kind++) profiles[kind].push(values[kind] / Math.max(1, total));
      }
      for (let kind = 0; kind < 3; kind++) {
        const raw = profiles[kind],
          smooth = raw.map((v, i) => (v * 2 + (raw[i - 1] || 0) + (raw[i + 1] || 0)) / 4),
          cut = Math.max(kind === 2 ? 0.075 : 0.055, Math.max(...smooth) * 0.24),
          segments = [];
        let start = -1,
          last = -1;
        for (let i = 0; i <= smooth.length; i++) {
          if (i < smooth.length && smooth[i] >= cut) {
            if (start < 0) start = i;
            last = i;
          }
          if (start >= 0 && (i === smooth.length || i - last > Math.max(2, g.size * 0.26))) {
            segments.push([start, last]);
            start = last = -1;
          }
        }
        for (const [a, b] of segments) {
          if (b - a < 2) continue;
          const width = b - a + 1,
            peaks = [];
          if (width > g.size * 1.9) {
            for (let i = a + 1; i < b; i++)
              if (smooth[i] >= smooth[i - 1] && smooth[i] > smooth[i + 1] && smooth[i] > cut * 1.45)
                peaks.push(i);
          } else peaks.push(Math.round((a + b) / 2));
          const accepted = [];
          for (const peak of peaks.sort((a, b) => smooth[b] - smooth[a])) {
            if (accepted.some((i) => Math.abs(i - peak) < g.size * 0.8)) continue;
            accepted.push(peak);
            const lo = Math.max(a, Math.round(peak - g.size * 0.62)),
              hi = Math.min(b, Math.round(peak + g.size * 0.62));
            let sum = 0;
            for (let i = lo; i <= hi; i++) sum += smooth[i];
            let acc = 0,
              k = lo;
            for (; k < hi; k++) {
              acc += smooth[k];
              if (acc >= sum * 0.64) break;
            }
            const center = clamp(k - g.size * 0.16, 0, positions.length - 1),
              at = positions[Math.round(center)];
            if (!at || at.q < 0.28) continue;
            if (kind === 2) {
              let chromatic = 0;
              for (let i = lo; i <= hi; i++) chromatic += profiles[0][i] + profiles[1][i];
              if (chromatic > sum * 0.4) continue;
            }
            const models = templates.filter((t) => t.type === kind),
              appearance = Math.max(0, ...models.map((t) => R.match(frame, t, at.x, at.y, g.size))),
              strength = sum / Math.max(1, hi - lo + 1),
              score = clamp(0.4 + Math.min(0.4, strength * 0.95) + appearance * 0.2, 0, 0.98);
            if (score < threshold || (kind === 2 && appearance < 0.32)) continue;
            out.push({
              ...at,
              size: g.size,
              lane,
              type: kind,
              score,
              body: root.DCRecCore.holdRails ? root.DCRecCore.holdRails(frame, g, lane, at.q) : 0,
              ghostSpread: width / g.size,
              source: 'colour-profile',
              appearance,
            });
          }
        }
      }
    }
    return out
      .sort((a, b) => b.score - a.score)
      .filter(
        (d, i, list) =>
          !list
            .slice(0, i)
            .some(
              (e) =>
                e.lane === d.lane &&
                e.type === d.type &&
                Math.abs(e.q - d.q) *
                  Math.hypot(g.points[d.lane][0] - g.center[0], g.points[d.lane][1] - g.center[1]) <
                  g.size * 0.7,
            ),
      );
  }
  function resolveHolds(events) {
    const result = events.map((e) => ({ ...e, reasons: e.reasons.slice() })).sort((a, b) => a.time - b.time);
    let inferred = 0;
    for (let lane = 0; lane < 6; lane++) {
      let open = null;
      for (const e of result.filter((e) => e.lane === lane)) {
        if (e.type === 'tail') {
          open = null;
          continue;
        }
        if (e.type !== 'head') continue;
        if (open && e.time - open.time >= 0.1 && e.time - open.time < 8) {
          e.originalType = e.type;
          e.type = 'tail';
          e.confidence = Math.min(59, e.confidence);
          e.reasons.push('蓝色长条尾由连续主体证据推断，请核对起止');
          open.confidence = Math.min(59, open.confidence);
          open.reasons.push('连续长条主体已配对，请核对蓝色尾端');
          open = null;
          inferred++;
        } else open = e.hold ? e : null;
      }
    }
    return { events: result, inferred };
  }
  function speedEstimate(events, limit = 10) {
    const heads = events
        .filter(
          (e) => e.type === 'head' && e.samples >= 2 && e.speed > 0.25 && e.speed < 25 && e.residual < 0.12,
        )
        .sort((a, b) => a.time - b.time),
      unique = [];
    for (const e of heads) {
      if (unique.some((u) => u.lane === e.lane && Math.abs(u.time - e.time) < 0.08)) continue;
      unique.push(e);
    }
    const mid = median(unique.map((e) => e.speed)),
      mad = median(unique.map((e) => Math.abs(e.speed - mid))),
      selected = unique
        .filter((e) => Math.abs(e.speed - mid) <= Math.max(mid * 0.45, mad * 3))
        .slice(0, limit);
    if (!selected.length) return { count: 0, reliable: false, notes: [] };
    const flight = selected.reduce((s, e) => s + 1 / e.speed, 0) / selected.length,
      speed = 3 / flight,
      spread =
        Math.sqrt(selected.reduce((s, e) => s + (1 / e.speed - flight) ** 2, 0) / selected.length) / flight;
    return {
      count: selected.length,
      reliable: selected.length === limit,
      flight,
      speed,
      spread,
      notes: selected.map((e) => ({
        lane: e.lane,
        videoTime: e.time,
        flight: 1 / e.speed,
        rate: e.speed,
        confidence: e.confidence,
      })),
    };
  }
  function snapBeat(raw, { bpm = 120, fps = 30, confidence = 70, dense = false, maxError = 0.055 } = {}) {
    const sigma = (0.18 + (100 - clamp(confidence, 0, 100)) * 0.006) / fps,
      divisions = [2, 4, 8, 3, 6, 12, 16],
      penalty = { 2: 0, 4: 0.08, 8: 0.24, 3: 1.5, 6: 1.65, 12: 2, 16: dense || bpm < 90 ? 0.55 : 2.2 };
    let best = null;
    for (const div of divisions) {
      const beat = Math.round(raw * div) / div,
        error = (Math.abs(beat - raw) * 60) / bpm,
        cost = (error / Math.max(0.003, sigma)) ** 2 + penalty[div];
      if (error > Math.min(maxError, 1.5 / fps)) continue;
      if (!best || cost < best.cost) best = { beat, div, error, cost };
    }
    return best || { beat: raw, div: null, error: 0, cost: Infinity };
  }
  function applyRhythm(chart) {
    const c = C.clone(chart),
      fps = c.rec.fps || 30,
      bpmAt = (b) => {
        let v = c.bpm;
        for (const t of c.timings) if (t.beat <= b) v = t.bpm;
        return v;
      },
      ordered = c.notes.slice().sort((a, b) => a.beat - b.beat),
      notes = [],
      seen = new Map(),
      distinct = [...new Set(ordered.map((n) => n.beat))],
      indices = new Map(distinct.map((b, i) => [b, i]));
    let merged = 0;
    for (let i = 0; i < ordered.length; i++) {
      const n = ordered[i],
        bpm = bpmAt(n.beat),
        index = indices.get(n.beat),
        dense =
          Math.min(
            index ? n.beat - distinct[index - 1] : Infinity,
            index < distinct.length - 1 ? distinct[index + 1] - n.beat : Infinity,
          ) < 0.14,
        head = snapBeat(n.beat, { bpm, fps, confidence: n.rec.confidence, dense });
      n.rec.rawBeat = n.beat;
      n.rec.snapDivision = head.div;
      n.rec.snapErrorMs = head.error * 1000;
      n.beat = i === 0 ? 0 : Math.max(0, head.beat);
      if (n.end !== null) {
        n.rec.rawEnd = n.end;
        const tail = snapBeat(n.end, { bpm: bpmAt(n.end), fps, confidence: n.rec.confidence, dense });
        n.end = Math.max(n.beat + 1 / 64, tail.beat);
      }
      if (head.div && [2, 4, 8].includes(head.div)) {
        n.rec.reasons = n.rec.reasons.filter((r) => !r.startsWith('非常规节拍位置'));
      } else if (head.div && [3, 6, 12, 16].includes(head.div)) {
        n.rec.confidence = Math.min(59, n.rec.confidence);
        n.rec.reasons.push('较少见分拍 1/' + head.div + '，请核对原视频');
      }
      const noteKey = n.lane + ':' + n.beat.toFixed(7),
        duplicate = seen.get(noteKey);
      if (duplicate) {
        merged++;
        if (duplicate.end === null && n.end !== null) duplicate.end = n.end;
        duplicate.rec.confidence = Math.min(59, duplicate.rec.confidence, n.rec.confidence);
        duplicate.rec.reasons.push('同拍残影候选已合并，请核对是否为连续音符');
      } else {
        notes.push(n);
        seen.set(noteKey, n);
      }
    }
    c.notes = notes;
    c.rec.rhythmPrior = '1/2 > 1/4 > 1/8; rare 1/3,1/6,1/12,1/16';
    c.rec.mergedGhosts = merged;
    return C.validateChart(c);
  }
  function snapshot(frame, d, size = 48) {
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const sx = clamp(Math.round(d.x + ((x + 0.5) / size - 0.5) * d.size), 0, frame.width - 1),
          sy = clamp(Math.round(d.y + ((y + 0.5) / size - 0.5) * d.size), 0, frame.height - 1),
          from = (sy * frame.width + sx) * 4;
        data.set(frame.data.subarray(from, from + 4), (y * size + x) * 4);
      }
    return { width: size, height: size, data };
  }
  Object.assign(R, { scanGhost, resolveHolds, speedEstimate, snapBeat, applyRhythm, snapshot });
})(typeof self === 'undefined' ? globalThis : self);
