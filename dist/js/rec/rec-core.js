/* Experimental classic 6K video transcription. Pure image / motion / review functions. */
'use strict';
(function (root) {
  const C = root.DCCore,
    clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const median = (values) => {
    const a = values.slice().sort((a, b) => a - b);
    return a.length ? a[Math.floor(a.length / 2)] : 0;
  };
  const NAMES = ['蓝色单点 / 长条头', '黄色双押 / 多押头', '长条尾'];
  function defaultGeometry(w, h) {
    const r = Math.min(w * 0.43, h * 0.4),
      cx = w / 2,
      cy = h / 2;
    return {
      center: [cx, cy],
      points: C.ANGLES.map((a) => [
        cx + Math.cos((a * Math.PI) / 180) * r,
        cy + Math.sin((a * Math.PI) / 180) * r,
      ]),
      size: r * 0.18,
    };
  }
  function validateGeometry(g, w, h) {
    if (
      !g ||
      g.points?.length !== 6 ||
      ![g.center, ...g.points].every(
        (p) => p?.length === 2 && p.every(Number.isFinite) && p[0] >= 0 && p[1] >= 0 && p[0] < w && p[1] < h,
      )
    )
      throw Error('中心与六个判定点必须位于视频内');
    const radii = g.points.map((p) => Math.hypot(p[0] - g.center[0], p[1] - g.center[1]));
    if (Math.min(...radii) < 20 || Math.max(...radii) / Math.min(...radii) > 3)
      throw Error('判定框过小或透视过强，请重新校准');
    if (!(g.size >= 6 && g.size <= Math.min(w, h) * 0.35)) throw Error('音符模板尺寸无效');
    return g;
  }
  function gray(frame) {
    const out = new Float32Array(frame.width * frame.height),
      p = frame.data;
    for (let i = 0; i < out.length; i++)
      out[i] = (p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114) / 255;
    return out;
  }
  // Static edges accumulated over the WHOLE clip, then fit six side-midpoints of a hexagon.
  function edges(frame) {
    const a = gray(frame),
      w = frame.width,
      h = frame.height,
      e = new Float32Array(a.length);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        e[i] = Math.min(1, Math.hypot(a[i + 1] - a[i - 1], a[i + w] - a[i - w]));
      }
    return e;
  }
  function autoGeometry(edge, w, h) {
    let best = { score: -1, g: defaultGeometry(w, h) };
    const base = Math.min(w, h),
      tolerance = Math.max(2, Math.round(base * 0.014));
    for (let cy = h * 0.3; cy <= h * 0.7; cy += base * 0.04)
      for (let cx = w * 0.3; cx <= w * 0.7; cx += base * 0.04)
        for (let r = base * 0.2; r <= base * 0.45; r += base * 0.025) {
          const sides = [];
          for (let side = 0; side < 6; side++) {
            let sum = 0,
              count = 0;
            const a = (C.ANGLES[side] * Math.PI) / 180,
              nx = Math.cos(a),
              ny = Math.sin(a),
              tx = -ny,
              ty = nx;
            for (let k = -6; k <= 6; k++) {
              const t = ((k / 6) * r) / Math.sqrt(3);
              let peak = 0;
              for (let offset = -tolerance; offset <= tolerance; offset += 2) {
                const x = Math.round(cx + nx * (r + offset) + tx * t),
                  y = Math.round(cy + ny * (r + offset) + ty * t);
                if (x > 0 && y > 0 && x < w - 1 && y < h - 1) peak = Math.max(peak, edge[y * w + x]);
              }
              sum += peak;
              count++;
            }
            sides.push(sum / count);
          }
          const score =
            median(sides) * 0.45 + Math.min(...sides) * 0.45 + (sides.reduce((a, b) => a + b, 0) / 6) * 0.1;
          if (score > best.score)
            best = {
              score,
              g: {
                center: [cx, cy],
                points: C.ANGLES.map((a) => [
                  cx + Math.cos((a * Math.PI) / 180) * r,
                  cy + Math.sin((a * Math.PI) / 180) * r,
                ]),
                size: r * 0.18,
              },
            };
        }
    const initial = best.g,
      radius = Math.hypot(initial.points[0][0] - initial.center[0], initial.points[0][1] - initial.center[1]);
    let refined = { score: -1, g: initial };
    for (let cy = initial.center[1] - 8; cy <= initial.center[1] + 8; cy += 2)
      for (let cx = initial.center[0] - 8; cx <= initial.center[0] + 8; cx += 2)
        for (let r = radius - 8; r <= radius + 8; r++) {
          const sides = [];
          for (let side = 0; side < 6; side++) {
            const a = (C.ANGLES[side] * Math.PI) / 180,
              nx = Math.cos(a),
              ny = Math.sin(a);
            let value = 0;
            for (let k = -6; k <= 6; k++) {
              const t = ((k / 6) * r) / Math.sqrt(3);
              let peak = 0;
              for (let d = -1; d <= 1; d++) {
                const x = Math.round(cx + nx * (r + d) - ny * t),
                  y = Math.round(cy + ny * (r + d) + nx * t);
                if (x > 0 && y > 0 && x < w - 1 && y < h - 1) peak = Math.max(peak, edge[y * w + x]);
              }
              value += peak;
            }
            sides.push(value / 13);
          }
          const score = median(sides) * 0.5 + Math.min(...sides) * 0.5;
          if (score > refined.score)
            refined = {
              score,
              g: {
                center: [cx, cy],
                points: C.ANGLES.map((a) => [
                  cx + Math.cos((a * Math.PI) / 180) * r,
                  cy + Math.sin((a * Math.PI) / 180) * r,
                ]),
                size: r * 0.18,
              },
            };
        }
    return { ...refined.g, edgeScore: refined.score };
  }
  function boundary(g) {
    const order = [0, 1, 2, 5, 4, 3],
      out = [];
    for (let i = 0; i < 6; i++) {
      const a = g.points[order[i]],
        b = g.points[order[(i + 1) % 6]],
        u = [a[0] - g.center[0], a[1] - g.center[1]],
        v = [b[0] - g.center[0], b[1] - g.center[1]],
        p = u[0] * a[0] + u[1] * a[1],
        q = v[0] * b[0] + v[1] * b[1],
        d = u[0] * v[1] - u[1] * v[0];
      out.push(Math.abs(d) > 1e-6 ? [(p * v[1] - u[1] * q) / d, (u[0] * q - p * v[0]) / d] : a.slice());
    }
    return out;
  }

  function template(frame, type) {
    const w = frame.width,
      h = frame.height,
      p = frame.data,
      cells = [],
      shape = [];
    let minX = w,
      minY = h,
      maxX = 0,
      maxY = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (p[(y * w + x) * 4 + 3] > 50) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 10; x++) {
        const sx = Math.round(((x + 0.5) * w) / 10 - 0.5),
          sy = Math.round(((y + 0.5) * h) / 10 - 0.5),
          i = (sy * w + sx) * 4;
        shape.push((((p[i] + p[i + 1] + p[i + 2]) / 765) * p[i + 3]) / 255);
        if (p[i + 3] < 60) continue;
        const rgb = [p[i], p[i + 1], p[i + 2]],
          norm = Math.hypot(...rgb) || 1;
        cells.push({
          x: (x + 0.5) / 10 - 0.5,
          y: (y + 0.5) / 10 - 0.5,
          r: rgb[0] / norm,
          g: rgb[1] / norm,
          b: rgb[2] / norm,
          l: (rgb[0] + rgb[1] + rgb[2]) / 765,
        });
      }
    const mean = shape.reduce((a, b) => a + b, 0) / shape.length,
      norm = Math.sqrt(shape.reduce((a, b) => a + (b - mean) ** 2, 0));
    return {
      type,
      name: NAMES[type] || '长条体',
      cells,
      shape,
      mean,
      norm,
      bounds: [minX / w, minY / h, (maxX + 1) / w, (maxY + 1) / h],
    };
  }
  function adaptTemplate(frame, reference) {
    const p = frame.data,
      w = frame.width,
      h = frame.height;
    return {
      ...reference,
      cells: reference.cells.map((c) => {
        const x = clamp(Math.round((c.x + 0.5) * w - 0.5), 0, w - 1),
          y = clamp(Math.round((c.y + 0.5) * h - 0.5), 0, h - 1),
          i = (y * w + x) * 4,
          r = p[i],
          g = p[i + 1],
          b = p[i + 2],
          n = Math.hypot(r, g, b) || 1;
        return { ...c, r: r / n, g: g / n, b: b / n, l: (r + g + b) / 765 };
      }),
    };
  }
  function match(frame, t, x, y, size) {
    const w = frame.width,
      h = frame.height,
      p = frame.data;
    let score = 0,
      light = 0,
      n = 0;
    for (const c of t.cells) {
      const sx = Math.round(x + c.x * size),
        sy = Math.round(y + c.y * size);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const i = (sy * w + sx) * 4,
        r = p[i] / 255,
        g = p[i + 1] / 255,
        b = p[i + 2] / 255,
        len = Math.hypot(r, g, b),
        l = (r + g + b) / 3,
        cos = len ? (r * c.r + g * c.g + b * c.b) / len : 0;
      score += Math.pow(Math.max(0, (cos - 0.7) / 0.3), 2) * Math.min(1, l / Math.max(0.1, c.l * 0.65));
      light += l;
      n++;
    }
    if (n < t.cells.length * 0.9 || !n) return 0;
    const ix = clamp(Math.round(x - size * 0.65), 0, w - 1),
      iy = clamp(Math.round(y), 0, h - 1),
      j = (iy * w + ix) * 4,
      bg = (p[j] + p[j + 1] + p[j + 2]) / 765;
    const baseScore = (score / n) * (0.65 + 0.35 * clamp((light / n - bg) * 4, 0, 1));
    if (baseScore < 0.35) return baseScore * 0.3;
    let shapeScore = 1;
    if (t.shape && t.norm > 0.01) {
      let sum = 0,
        square = 0,
        cov = 0;
      for (let sy = 0; sy < 10; sy++)
        for (let sx = 0; sx < 10; sx++) {
          const px = clamp(Math.round(x + ((sx + 0.5) / 10 - 0.5) * size), 0, w - 1),
            py = clamp(Math.round(y + ((sy + 0.5) / 10 - 0.5) * size), 0, h - 1),
            k = (py * w + px) * 4,
            l = (p[k] + p[k + 1] + p[k + 2]) / 765;
          sum += l;
          square += l * l;
          cov += l * (t.shape[sy * 10 + sx] - t.mean);
        }
      const norm = Math.sqrt(Math.max(0, square - (sum * sum) / 100)),
        correlation = norm > 1e-5 ? cov / (norm * t.norm) : 0;
      shapeScore = 0.3 + 0.7 * clamp((correlation - 0.05) / 0.85, 0, 1);
    }
    return clamp(baseScore * shapeScore, 0, 1);
  }

  function scan(frame, g, templates, { threshold = 0.57, coarse = false } = {}) {
    const result = [],
      step = coarse ? 0.035 : 0.025;
    for (let lane = 0; lane < 6; lane++) {
      const end = g.points[lane],
        dx = end[0] - g.center[0],
        dy = end[1] - g.center[1],
        samples = [];
      for (let q = 0.32; q <= 1.12; q += step) {
        const x = g.center[0] + dx * q,
          y = g.center[1] + dy * q,
          size = g.size * Math.min(1, q / 0.45);
        let best = { score: 0, type: 0 };
        for (const t of templates.slice(0, 3)) {
          const score = match(frame, t, x, y, size);
          if (score > best.score) best = { score, type: t.type };
        }
        samples.push({ ...best, q, x, y, size });
      }
      for (let i = 1; i < samples.length - 1; i++) {
        const s = samples[i];
        if (s.score < threshold || s.score < samples[i - 1].score || s.score <= samples[i + 1].score)
          continue;
        const body = templates[3] ? match(frame, templates[3], s.x - dx * 0.1, s.y - dy * 0.1, s.size) : 0;
        result.push({ ...s, lane, body });
      }
    }
    return result;
  }
  function regression(samples) {
    if (samples.length < 2) return null;
    const t0 = samples[0].t;
    let sw = 0,
      sx = 0,
      sy = 0,
      sxx = 0,
      sxy = 0;
    for (const p of samples) {
      const w = p.score * p.score,
        x = p.t - t0;
      sw += w;
      sx += x * w;
      sy += p.q * w;
      sxx += x * x * w;
      sxy += x * p.q * w;
    }
    const d = sw * sxx - sx * sx;
    if (d < 1e-10) return null;
    const speed = (sw * sxy - sx * sy) / d,
      intercept = (sy - speed * sx) / sw,
      error = Math.sqrt(
        samples.reduce((v, p) => v + (p.q - intercept - speed * (p.t - t0)) ** 2, 0) / samples.length,
      );
    return { speed, error, time: t0 + (1 - intercept) / speed };
  }
  class Tracker {
    constructor({ fps = 60, flight = 0.3125, threshold = 0.57, sparse = false, adaptive = false } = {}) {
      this.sparse = sparse;
      this.adaptive = adaptive;
      this.fps = fps;
      this.flight = flight;
      this.threshold = threshold;
      this.tracks = [];
      this.events = [];
      this.nextTrackId = 1;
      this.last = -Infinity;
      this.frame = 0;
      this.rejected = 0;
    }
    push(time, detections) {
      if (!Number.isFinite(time) || time <= this.last + 1e-6) return;
      this.last = time;
      this.frame++;
      const used = new Set();
      for (const d of detections.slice().sort((a, b) => b.score - a.score)) {
        if (d.score < this.threshold) continue;
        let nearest = null,
          distance = 0.18;
        for (const t of this.tracks) {
          if (
            used.has(t) ||
            t.lane !== d.lane ||
            time - t.last > Math.min(0.35, Math.max(0.2, 10 / this.fps))
          )
            continue;
          const last = t.samples.at(-1),
            r = regression(t.samples),
            speed = r?.speed > 0 ? r.speed : 1 / this.flight,
            predicted = Math.min(1.12, last.q + (time - last.t) * speed),
            dist = Math.abs(predicted - d.q);
          if (d.q < last.q - (last.q > 0.85 ? 0.12 : 0.07) || dist > distance) continue;
          nearest = t;
          distance = dist;
        }
        if (!nearest) {
          if (d.q > 0.93) continue;
          nearest = { id: this.nextTrackId++, lane: d.lane, last: time, samples: [], endFrame: null };
          this.tracks.push(nearest);
        }
        d.trackId = nearest.id;
        nearest.samples.push({ ...d, t: time });
        if (nearest.samples.length > 90) nearest.samples.shift();
        nearest.last = time;
        used.add(nearest);
        const moving = nearest.samples.filter((p) => p.q < 0.98),
          r = regression(moving.length >= 3 ? moving : nearest.samples);
        if (r?.speed > 0 && r.time <= time) {
          nearest.endFrame ??= this.frame;
          nearest.crossingFit ??= r;
        }
      }
      this.tracks = this.tracks.filter((t) => {
        const expired = time - t.last > Math.max(0.22, Math.min(0.35, Math.max(0.2, 10 / this.fps))),
          finished = t.crossingFit && time - t.crossingFit.time >= Math.max(0.15, 10 / this.fps);
        if (expired || finished) {
          this.finish(t);
          return false;
        }
        return true;
      });
    }
    finish(t) {
      const moving = t.samples.filter((p) => p.q < 0.98),
        r = t.crossingFit || regression(moving.length >= 3 ? moving : t.samples);
      if (
        !r ||
        t.samples.length < (this.sparse ? 2 : 3) ||
        r.speed <= 0 ||
        t.samples.at(-1).q - t.samples[0].q < (this.sparse ? 0.045 : 0.1) ||
        Math.max(...t.samples.map((p) => p.q)) < 0.7 ||
        !Number.isFinite(r.time)
      )
        return;
      if (
        r.speed < (this.adaptive ? 0.2 : 0.1 / this.flight) ||
        r.speed > (this.adaptive ? 35 : 8 / this.flight) ||
        r.time < t.samples[0].t - 0.15 ||
        r.time > t.last + 10 / this.fps
      ) {
        this.rejected++;
        return;
      }
      const samples = t.samples.filter((p) => Math.abs(p.t - r.time) <= 10 / this.fps),
        near = samples.length >= 3 ? samples : t.samples.slice(-Math.min(21, t.samples.length)),
        local = regression(near.filter((p) => p.q < 0.98)),
        fit =
          local &&
          local.speed > 0.1 / this.flight &&
          local.speed < 8 / this.flight &&
          Math.abs(local.time - r.time) < 10 / this.fps &&
          Math.abs(local.speed / r.speed - 1) < 0.35
            ? local
            : r;
      if (fit.speed <= 0 || !Number.isFinite(fit.time)) return;
      const votes = [0, 0, 0];
      for (const p of near) votes[p.type] += p.score;
      const type = votes.indexOf(Math.max(...votes)),
        mean = near.reduce((s, p) => s + p.score, 0) / near.length,
        body = near.filter((p) => p.body > 0.65).length / near.length;
      const reasons = [];
      if (samples.length < (this.sparse ? 2 : 5)) reasons.push('判定点前后10帧内有效证据不足 / 可能遮挡');
      if (fit.error > 0.05) reasons.push('轨迹不稳定 / 镜头抖动或遮挡');
      if (!this.adaptive && Math.abs(fit.speed * this.flight - 1) > 0.55)
        reasons.push('视频流速与设定明显不一致');
      if (mean < (this.sparse ? 0.54 : 0.7)) reasons.push('皮肤贴图相似度偏低');
      if (
        Math.max(...near.map((p) => p.q)) < 0.93 &&
        (!this.sparse || (1 - Math.max(...near.map((p) => p.q))) / fit.speed > 1.4 / this.fps)
      )
        reasons.push('到线前目标消失，时刻由轨迹外推');
      let confidence = Math.round(
        clamp(
          mean * 45 +
            Math.min(1, samples.length / (this.sparse ? 4 : 12)) * 20 +
            Math.max(0, 1 - fit.error / 0.1) * 20 +
            Math.max(0, 1 - Math.abs(fit.speed * this.flight - 1)) * 15,
          0,
          100,
        ),
      );
      if (reasons.length) confidence = Math.min(confidence, 59);
      const event = {
        trackId: t.id,
        lane: t.lane,
        time: fit.time,
        type: type === 2 ? 'tail' : 'head',
        multi: type === 1,
        hold: body > 0.3,
        confidence,
        reasons,
        samples: near.length,
        speed: fit.speed,
        residual: fit.error,
      };
      const same = this.events.find(
        (e) =>
          e.lane === event.lane &&
          Math.abs(e.time - event.time) <
            (this.sparse ? Math.min(0.025, 0.8 / this.fps) : Math.max(0.065, 2 / this.fps)) &&
          e.type === event.type,
      );
      if (same) {
        if (event.confidence > same.confidence) Object.assign(same, event);
      } else this.events.push(event);
    }
    done() {
      for (const t of this.tracks) this.finish(t);
      this.tracks = [];
      for (const e of this.events)
        if (
          e.type === 'head' &&
          e.hold &&
          e.confidence < 60 &&
          e.samples <= 4 &&
          this.events.some(
            (t) =>
              t.type === 'tail' &&
              t.lane === e.lane &&
              t.confidence > e.confidence &&
              t.time > e.time &&
              t.time - e.time < 3 / this.fps,
          ) &&
          this.events.some((h) => h.type === 'head' && h.lane === e.lane && h.time < e.time - 0.1)
        ) {
          e.type = 'body';
          e.reasons.push('长条体与尾部重叠的短轨迹，交由长条起止校准');
        }
      return this.events.sort((a, b) => a.time - b.time || a.lane - b.lane);
    }
  }
  function parseTempos(text) {
    const nodes = String(text)
      .trim()
      .split(/\n/)
      .filter((s) => s.trim())
      .map((line) => {
        const p = line
          .trim()
          .split(/[,，\s]+/)
          .map(Number);
        if (p.length !== 2 || !p.every(Number.isFinite) || p[0] < 0 || p[1] <= 0 || p[1] > 2000)
          throw Error('BPMList 每行格式：音频秒数,BPM');
        return { time: p[0], bpm: p[1] };
      });
    if (!nodes.length || nodes[0].time !== 0 || nodes.some((n, i) => i && n.time <= nodes[i - 1].time))
      throw Error('BPMList 需从音频 0 秒开始，时间严格递增');
    return nodes;
  }
  function timeline(nodes, first) {
    if (!Number.isFinite(first) || first < 0) throw Error('首音符音频时刻必须非负');
    let bpm = nodes[0].bpm;
    for (const n of nodes) if (n.time <= first) bpm = n.bpm;
    let beat = 0,
      time = first,
      speed = bpm;
    const timings = [];
    for (const n of nodes)
      if (n.time > first) {
        beat += ((n.time - time) * speed) / 60;
        timings.push({ beat, bpm: n.bpm });
        speed = n.bpm;
        time = n.time;
      }
    return { bpm, timings, offset: -first * 1000, audioBeat: 0 };
  }
  function transcribe(
    events,
    {
      tempos,
      firstAudio = 0,
      level = 17,
      tier = 3,
      fps = 60,
      audioName = '',
      videoName = '',
      strictHolds = false,
    } = {},
  ) {
    const heads = events
      .filter((e) => e.type === 'head' && Number.isFinite(e.time) && e.time >= 0)
      .map((e) => ({ ...e, originalTime: e.time }))
      .sort((a, b) => a.time - b.time || a.lane - b.lane);
    for (let i = 0; i < heads.length;) {
      const group = [heads[i]];
      let j = i + 1;
      while (
        j < heads.length &&
        heads[j].time - heads[i].time <= 1 / fps &&
        !group.some((e) => e.lane === heads[j].lane)
      )
        group.push(heads[j++]);
      if (group.length > 1) {
        const time = median(group.map((e) => e.time));
        for (const e of group) {
          e.time = time;
          e.multi = true;
        }
      }
      i = j;
    }
    if (!heads.length) throw Error('未跟踪到可靠的音符头；请重校判定点、模板大小或更换清晰视频');
    const firstVideo = heads[0].time,
      timing = timeline(tempos, firstAudio),
      temp = { ...timing };
    const notes = [],
      tails = events.filter((e) => e.type === 'tail'),
      used = new Set();
    for (const [i, e] of heads.entries()) {
      const beat = C.rawBeat(temp, Math.max(0, e.time - firstVideo)),
        reasons = e.reasons.slice();
      let end = null;
      const next = heads.slice(i + 1).find((p) => p.lane === e.lane),
        tail = tails.find(
          (t) =>
            (!strictHolds || (e.holdValidated && t.holdValidated && t.pairedHeadId === e.trackId)) &&
            !used.has(t) &&
            t.lane === e.lane &&
            t.time > e.time + 0.05 &&
            (!next || t.time < next.time - 0.025),
        );
      if (tail) {
        used.add(tail);
        end = C.rawBeat(temp, tail.time - firstVideo);
        reasons.push(...tail.reasons.map((r) => '尾部：' + r));
        if (
          events.some((b) => b.type === 'body' && b.lane === e.lane && b.time > e.time && b.time <= tail.time)
        )
          reasons.push('长条体与尾部局部重叠，请核对长条起止');
      } else if (e.hold) reasons.push('检测到长条体，但尾部未可靠识别；暂存单点待校准');
      const nearQuarter = Math.abs(beat * 4 - Math.round(beat * 4)) / 4;
      if (nearQuarter > 0.045) reasons.push('非常规节拍位置（保留原始时刻，不强制吸附）');
      const prev = heads[i - 1],
        after = heads[i + 1];
      if (
        prev &&
        after &&
        e.time - prev.time > 0.03 &&
        after.time - e.time > 0.03 &&
        Math.min(e.time - prev.time, after.time - e.time) < 0.055
      )
        reasons.push('局部节奏间隔异常，可能重复识别');
      let confidence = Math.min(e.confidence, tail?.confidence ?? 100);
      if (reasons.length) confidence = Math.min(confidence, 59);
      notes.push({
        id: C.uid(),
        lane: e.lane,
        beat: i === 0 ? 0 : beat,
        end,
        rec: {
          confidence,
          reasons: [...new Set(reasons)],
          reviewed: false,
          videoTime: e.time,
          rawVideoTime: e.originalTime ?? e.time,
          trackId: e.trackId,
          holdValidated: e.holdValidated === true,
          holdCoverage: e.holdCoverage ?? null,
          tailTrackId: tail?.trackId ?? null,
          tailVideoTime: tail?.time ?? null,
          tailEstimated: tail?.endpointEstimated === true,
          samples: e.samples,
          speed: e.speed,
          multi: e.multi,
        },
      });
    }
    const ch = C.validateChart({
      ...timing,
      id: C.uid(),
      name: C.LEVELS[tier].name + level + '·REC',
      tier,
      level,
      creator: 'REC 实验室',
      audioName,
      notes,
      effects: [],
      rec: {
        version: 1,
        status: 'pending',
        videoName,
        firstVideo,
        firstAudio,
        fps,
        method: 'local-template-motion-10frame',
        unmatchedTails: tails.filter((t) => !used.has(t)).length,
      },
    });
    return ch;
  }
  function unresolved(chart) {
    return (chart.notes || []).filter((n) => n.rec && n.rec.confidence < 60 && !n.rec.reviewed);
  }
  function finalize(chart) {
    if (!chart.rec) throw Error('不是 REC 难度');
    if (unresolved(chart).length) throw Error('请先逐个校准所有红色低置信度音符');
    const c = C.clone(chart);
    c.rec.status = 'verified';
    c.name = c.name.replace(/\s*[·・]?\s*REC\s*$/i, '') || C.LEVELS[c.tier].name + c.level;
    return C.validateChart(c);
  }
  root.DCRecCore = {
    NAMES,
    gray,
    edges,
    autoGeometry,
    boundary,
    defaultGeometry,
    validateGeometry,
    template,
    adaptTemplate,
    match,
    scan,
    regression,
    Tracker,
    parseTempos,
    timeline,
    transcribe,
    unresolved,
    finalize,
  };
})(typeof self === 'undefined' ? globalThis : self);
