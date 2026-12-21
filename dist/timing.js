/* Browser-local tempo/phase estimation. No fetch, model download or network calls. */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    median = (a) => {
      const b = a.slice().sort((x, y) => x - y);
      return b.length ? b[Math.floor(b.length / 2)] : 0;
    };
  function pulseEvents(samples, sr) {
    const hop = Math.max(1, Math.round(sr * 0.005)),
      dt = hop / sr,
      env = [];
    let low = 0,
      old = 0;
    for (let i = 0; i < samples.length; i += hop) {
      let energy = 0,
        high = 0;
      for (let j = i; j < Math.min(samples.length, i + hop); j++) {
        low += 0.035 * (samples[j] - low);
        energy += low * low;
        const v = samples[j] - old;
        high += v * v;
        old = samples[j];
      }
      env.push(Math.sqrt(energy / hop) + Math.sqrt(high / hop) * 0.6);
    }
    const flux = env.map((v, i) => Math.max(0, v - (env[i - 1] || 0))),
      scale = median(flux.filter((v) => v > 0)) || 1e-8,
      events = [];
    for (let i = 1; i < flux.length - 1; i++) {
      if (flux[i] < flux[i - 1] || flux[i] <= flux[i + 1]) continue;
      let sum = 0;
      for (let j = Math.max(0, i - 20); j < i; j++) sum += flux[j];
      if (flux[i] < Math.max(scale * 0.45, (sum / 20) * 2.4, 0.0003)) continue;
      const time = i * dt,
        strength = flux[i];
      if (events.length && time - events.at(-1).time < 0.065) {
        if (strength > events.at(-1).strength) events[events.length - 1] = { time, strength };
      } else events.push({ time, strength });
    }
    const p = events.map((e) => e.strength).sort((a, b) => a - b)[Math.floor(events.length * 0.9)] || 1;
    for (const e of events) e.strength = Math.min(1, e.strength / p);
    return events;
  }
  function fit(events, bpm, start, end) {
    const period = 60 / bpm,
      es = events.filter((e) => e.time >= start && e.time < end);
    if (es.length < 4) return { bpm, phase: 0, score: 0, coverage: 0 };
    let best = 0,
      phase = 0;
    const bins = Math.max(16, Math.ceil(period / 0.004)),
      hist = new Float64Array(bins);
    for (const e of es) {
      const p = ((((e.time % period) + period) % period) / period) * bins;
      for (let d = -2; d <= 2; d++)
        hist[(Math.round(p) + d + bins) % bins] += e.strength * Math.exp((-d * d) / 2);
    }
    for (let i = 0; i < bins; i++)
      if (hist[i] > best) {
        best = hist[i];
        phase = (i / bins) * period;
      }
    let score = 0,
      hits = 0,
      weight = 0;
    for (const e of es) {
      const residual = Math.abs(e.time - phase - Math.round((e.time - phase) / period) * period),
        v = Math.exp(-0.5 * (residual / 0.018) ** 2);
      score += e.strength * v;
      weight += e.strength;
      if (residual < 0.028) hits++;
    }
    const beats = Math.max(1, (end - start) / period),
      coverage = Math.min(1, hits / beats);
    return { bpm, phase, score: (score / Math.max(0.01, weight)) * (0.45 + 0.55 * coverage), coverage };
  }
  function candidates(events, start, end, min, max, hint) {
    const es = events.filter((e) => e.time >= start && e.time < end),
      hist = new Map();
    for (let i = 0; i < es.length; i++)
      for (let j = i + 1; j < Math.min(es.length, i + 18); j++) {
        const gap = es[j].time - es[i].time;
        if (gap > 4) break;
        for (let k = 1; k <= 8; k++) {
          const bpm = (60 * k) / gap;
          if (bpm < min || bpm > max) continue;
          const rounded = Math.round(bpm * 2) / 2;
          hist.set(
            rounded,
            (hist.get(rounded) || 0) + Math.min(es[i].strength, es[j].strength) / Math.sqrt(k),
          );
        }
      }
    const seeds = [...hist]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 16)
      .map((x) => x[0]);
    if (hint >= min && hint <= max) seeds.push(hint);
    const fits = [];
    for (const seed of seeds) {
      let best = { score: -1 };
      for (let d = -0.7; d <= 0.701; d += 0.1) {
        const bpm = seed + d;
        if (bpm < min || bpm > max) continue;
        const f = fit(events, bpm, start, end);
        if (f.score > best.score) best = f;
      }
      if (!fits.some((f) => Math.abs(f.bpm - best.bpm) < 0.8)) fits.push(best);
    }
    return fits.sort((a, b) => b.score - a.score).slice(0, 10);
  }
  function refine(events, bpm, start, end) {
    let current = fit(events, bpm, start, end);
    for (let d = -0.25; d <= 0.251; d += 0.005) {
      const f = fit(events, bpm + d, start, end);
      if (f.score > current.score) current = f;
    }
    let period = 60 / current.bpm,
      phase = current.phase;
    for (let pass = 0; pass < 2; pass++) {
      const hits = events.filter(
        (e) =>
          e.time >= start &&
          e.time < end &&
          Math.abs(e.time - phase - Math.round((e.time - phase) / period) * period) < 0.035,
      );
      if (hits.length < 5) break;
      const rows = hits.map((e) => ({ x: Math.round((e.time - phase) / period), y: e.time, w: e.strength }));
      let sw = 0,
        sx = 0,
        sy = 0,
        sxx = 0,
        sxy = 0;
      for (const p of rows) {
        sw += p.w;
        sx += p.x * p.w;
        sy += p.y * p.w;
        sxx += p.x * p.x * p.w;
        sxy += p.x * p.y * p.w;
      }
      const denom = sw * sxx - sx * sx;
      if (denom < 1e-8) break;
      const p = (sw * sxy - sx * sy) / denom;
      if (Math.abs(p - period) / period > 0.015) break;
      period = p;
      phase = (sy - period * sx) / sw;
    }
    return { ...current, bpm: +(60 / period).toFixed(4), phase: ((phase % period) + period) % period };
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
      events = pulseEvents(samples, sampleRate);
    if (events.length < 8) throw Error('清晰鼓点不足，无法可靠测量；请手动填写 BPM 与 Offset');
    const windows = [];
    for (let center = Math.min(6, duration / 2); center < duration; center += 4) {
      const start = Math.max(0, center - 6),
        end = Math.min(duration, center + 6),
        cs = candidates(events, start, end, min, max, hint);
      if (cs.length) windows.push({ center, start, end, cs });
      progress(Math.min(88, Math.round((center / duration) * 85)), '逐窗比较 BPM、半速/倍速候选与节拍相位');
      await checkpoint();
      if (end === duration) break;
    }
    if (!windows.length) throw Error('未找到稳定节拍，请手动校准');
    // Dynamic programming discourages octave flips and one-window tempo changes.
    const costs = [],
      backs = [];
    for (let i = 0; i < windows.length; i++) {
      const cs = windows[i].cs;
      costs[i] = [];
      backs[i] = [];
      for (let j = 0; j < cs.length; j++) {
        const c = cs[j],
          local = -c.score + (hint ? Math.min(0.025, Math.abs(Math.log2(c.bpm / hint)) * 0.012) : 0);
        if (!i) {
          costs[i][j] = local;
          backs[i][j] = 0;
          continue;
        }
        let best = Infinity,
          prev = 0;
        for (let k = 0; k < windows[i - 1].cs.length; k++) {
          const ratio = Math.abs(Math.log2(c.bpm / windows[i - 1].cs[k].bpm)),
            penalty = ratio < 0.018 ? ratio * 0.2 : 0.15 + Math.min(0.35, ratio * 0.2),
            value = costs[i - 1][k] + local + penalty;
          if (value < best) {
            best = value;
            prev = k;
          }
        }
        costs[i][j] = best;
        backs[i][j] = prev;
      }
    }
    let index = costs.at(-1).indexOf(Math.min(...costs.at(-1)));
    for (let i = windows.length - 1; i >= 0; i--) {
      windows[i].chosen = windows[i].cs[index];
      index = backs[i][index];
    }
    let groups = [];
    for (const w of windows) {
      let g = groups.at(-1);
      if (!g || Math.abs(w.chosen.bpm / median(g.bpms) - 1) > 0.025) {
        g = { windows: [], bpms: [] };
        groups.push(g);
      }
      g.windows.push(w);
      g.bpms.push(w.chosen.bpm);
    }
    if (!variable) {
      const best = groups.reduce((a, b) => (a.windows.length >= b.windows.length ? a : b));
      groups = [{ windows, bpms: best.bpms }];
    }
    // A short isolated disagreement is uncertain, retain it for review rather than silently certifying it.
    const segments = [];
    let start = 0;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i],
        next = groups[i + 1],
        middle = median(g.bpms);
      let end = next ? (g.windows.at(-1).center + next.windows[0].center) / 2 : duration;
      let f = refine(
        events,
        middle,
        Math.max(start, g.windows[0].start + 1),
        Math.min(end, g.windows.at(-1).end),
      );
      if (next) {
        const n = refine(
          events,
          median(next.bpms),
          next.windows[0].center,
          Math.min(duration, next.windows.at(-1).end),
        );
        const lo = Math.max(start + 1, g.windows.at(-1).center - 4),
          hi = Math.min(duration, next.windows[0].center + 4);
        let best = -Infinity,
          bound = end;
        for (const e of events) {
          if (e.time < lo || e.time > hi) continue;
          let score = 0;
          for (const p of events) {
            if (p.time < lo - 2 || p.time > hi + 2) continue;
            const q = p.time < e.time ? f : n,
              period = 60 / q.bpm,
              res = p.time - q.phase - Math.round((p.time - q.phase) / period) * period;
            score += p.strength * Math.exp(-0.5 * (res / 0.022) ** 2);
          }
          if (score > best) {
            best = score;
            bound = e.time;
          }
        }
        end = bound;
      }
      if (end <= start + 0.1) continue;
      f = refine(events, middle, start, end);
      segments.push({
        start,
        end,
        bpm: f.bpm,
        phase: f.phase,
        confidence: clamp(f.score, 0, 0.98),
        windows: g.windows.length,
      });
      start = end;
      progress(90 + (i / groups.length) * 8, '细化 BPM 分段与首拍相位');
      await checkpoint();
    }
    if (!segments.length) throw Error('节拍分段失败，请手动设定');
    segments[0].start = 0;
    segments.at(-1).end = duration;
    const first = segments[0],
      period = 60 / first.bpm,
      early = events.filter(
        (e) =>
          e.time < Math.min(first.end, 12) &&
          Math.abs(e.time - first.phase - Math.round((e.time - first.phase) / period) * period) < 0.03,
      ),
      firstEvent = early[0] || events[0];
    let firstBeat = first.phase + Math.round((firstEvent.time - first.phase) / period) * period;
    firstBeat = Math.max(0, firstBeat);
    const offset = +(-firstBeat * 1000).toFixed(2),
      nodes = [];
    let beat = 0,
      lastTime = firstBeat,
      lastBpm = first.bpm;
    for (const seg of segments.slice(1)) {
      const boundary = Math.max(lastTime, seg.start);
      beat += ((boundary - lastTime) * lastBpm) / 60;
      nodes.push({ beat: +beat.toFixed(7), bpm: seg.bpm, time: boundary, confidence: seg.confidence });
      lastTime = boundary;
      lastBpm = seg.bpm;
    }
    return {
      windows: windows.map((w) => ({
        start: w.start,
        end: w.end,
        center: w.center,
        bpm: +w.chosen.bpm.toFixed(4),
        confidence: w.chosen.score,
        alternatives: w.cs.slice(0, 3),
      })),
      version: 1,
      method: 'local-onset-tempo-phase',
      duration,
      bpm: first.bpm,
      offset,
      audioBeat: 0,
      firstBeat,
      confidence: Math.min(...segments.map((s) => s.confidence)),
      timings: nodes,
      segments,
      candidates: windows
        .slice(0, 3)
        .flatMap((w) => w.cs.slice(0, 3))
        .map((c) => ({ bpm: +c.bpm.toFixed(2), score: +c.score.toFixed(3) })),
      warnings: [
        ...(segments.some((s) => s.confidence < 0.4)
          ? [
              '本曲鼓点与单一节拍网格的匹配度低，变 BPM / 首拍未能可靠确认；请参考逐窗候选并手动分段，勿直接视为校准完成。',
            ]
          : []),
        '自动结果是候选：弱起、切分、半速/倍速与渐变 BPM 需用节拍器试听校准。首拍指节拍网格起点，无法仅凭鼓点保证它是乐句第一小节。',
        ...(segments.some((s) => s.windows < 2) ? ['存在短时 BPM 候选，请重点核对分段边界。'] : []),
      ],
    };
  }
  root.DCTiming = { detect, pulseEvents, fit, refine };
})(typeof self !== 'undefined' ? self : globalThis);
