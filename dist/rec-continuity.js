/* Real-frame connector evidence; predictions never count as observed notes. */
'use strict';
(function (root) {
  const R = root.DCRecCore;
  function rails(frame, g, lane, q = 1) {
    const dx = g.points[lane][0] - g.center[0],
      dy = g.points[lane][1] - g.center[1],
      r = Math.hypot(dx, dy),
      nx = dx / r,
      ny = dy / r,
      s = g.size,
      p = frame.data;
    let good = 0,
      total = 0,
      run = 0,
      best = 0;
    const blue = (x, y) => {
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return false;
      const k = (y * frame.width + x) * 4,
        a = p[k],
        b = p[k + 1],
        c = p[k + 2];
      return c > 85 && c > a * 1.17 && b > a * 1.1 && c > b * 0.72;
    };
    for (let back = s * 0.75; back <= s * 2.5; back++) {
      const at = q - back / r,
        x = g.center[0] + dx * at,
        y = g.center[1] + dy * at;
      let left = false,
        right = false;
      for (const jitter of [-0.1, 0, 0.1]) {
        const cross = s * (0.34 + jitter);
        left ||= blue(x - ny * cross, y + nx * cross);
        right ||= blue(x + ny * cross, y - nx * cross);
      }
      const yes = left && right;
      total++;
      if (yes) {
        good++;
        best = Math.max(best, ++run);
      } else run = 0;
    }
    return total && best >= s * 1.15 ? good / total : 0;
  }
  function resolve(events, { bodyTimeline = [], fps = 30, geometry = null } = {}) {
    const result = events.map((e) => ({ ...e, reasons: e.reasons.slice() })).sort((a, b) => a.time - b.time);
    let inferred = 0;
    const lower = (t) => {
      let a = 0,
        b = bodyTimeline.length;
      while (a < b) {
        const m = (a + b) >> 1;
        if (bodyTimeline[m][0] < t) a = m + 1;
        else b = m;
      }
      return a;
    };
    function evidence(a, b, lane) {
      let hit = 0,
        n = 0,
        offStart = null,
        maxOff = 0,
        last = a;
      for (let i = lower(a); i < bodyTimeline.length && bodyTimeline[i][0] <= b; i++) {
        const [time, mask] = bodyTimeline[i];
        if (time - last > Math.max(0.15, 3 / fps)) return { ratio: 0, count: 0 };
        last = time;
        n++;
        if (mask & (1 << lane)) {
          hit++;
          if (offStart !== null) maxOff = Math.max(maxOff, time - offStart);
          offStart = null;
        } else offStart ??= time;
      }
      if (offStart !== null) maxOff = Math.max(maxOff, b - offStart);
      return { ratio: n ? hit / n : 0, count: n, maxOff };
    }
    for (let lane = 0; lane < 6; lane++) {
      const row = result.filter((e) => e.lane === lane);
      for (let i = 0; i < row.length; i++) {
        const head = row[i];
        if (head.type !== 'head') continue;
        const early = evidence(head.time + 0.02, head.time + 0.15, lane);
        if (!head.hold && early.ratio < 0.8) continue;
        let paired = false;
        for (let j = i + 1; j < row.length && row[j].time - head.time < 30; j++) {
          const tail = row[j];
          if (!['head', 'tail'].includes(tail.type) || tail.time - head.time < 0.12) continue;
          const span = evidence(head.time + 0.02, tail.time - 0.02, lane);
          if (span.count < 3 || span.ratio < 0.8 || span.maxOff > Math.max(0.12, 3 / fps)) continue;
          const after = evidence(tail.time + 0.03, tail.time + 0.13, lane);
          if (after.count < 2 || after.ratio > 0.35) continue;
          head.hold = true;
          head.holdValidated = true;
          head.holdCoverage = span.ratio;
          tail.originalType = tail.type;
          tail.type = 'tail';
          tail.holdValidated = true;
          head.pairedTailId = tail.trackId;
          tail.pairedHeadId = head.trackId;
          head.confidence = Math.min(59, head.confidence);
          tail.confidence = Math.min(59, tail.confidence);
          head.reasons.push('连续条体与结束证据配对，需复核起止');
          tail.reasons.push('由真实帧连续条体结束配对，需复核');
          for (let k = i + 1; k < j; k++) {
            row[k].originalType = row[k].type;
            row[k].type = 'body';
            row[k].reasons.push('连续条体内的碎片轨迹，保留诊断');
          }
          if (tail.originalType === 'head') inferred++;
          i = j;
          paired = true;
          break;
        }
        if (!paired) {
          let active = 0,
            count = 0,
            observedWindow = 0,
            lastOn = null,
            off = null;
          for (
            let k = lower(head.time + 0.02);
            k < bodyTimeline.length && bodyTimeline[k][0] - head.time < 30;
            k++
          ) {
            const [time, mask] = bodyTimeline[k];
            if (mask & (1 << lane)) {
              if (lastOn === null && time - head.time > 0.15) break;
              active++;
              observedWindow = count + 1;
              lastOn = time;
              off = null;
            } else {
              off ??= time;
              if (time - off > Math.max(0.12, 3 / fps)) break;
            }
            count++;
          }
          if (
            lastOn !== null &&
            active >= Math.max(4, Math.ceil(fps * 0.15)) &&
            lastOn - head.time >= 0.18 &&
            active / Math.max(1, observedWindow) >= 0.8
          ) {
            const radius = geometry
                ? Math.hypot(
                    geometry.points[lane][0] - geometry.center[0],
                    geometry.points[lane][1] - geometry.center[1],
                  )
                : 0,
              correction =
                radius && head.speed > 0.2 ? (0.02 + (2 * geometry.size) / radius) / head.speed : 0.1,
              endTime = lastOn + Math.min(0.4, correction);
            head.hold = true;
            head.holdValidated = true;
            head.holdCoverage = active / observedWindow;
            head.confidence = Math.min(35, head.confidence);
            head.reasons.push('真实条体持续但尾部未成轨，尾拍由条体消失位置估算，必须校准');
            const tail = {
              lane,
              time: endTime,
              type: 'tail',
              trackId: 'end-' + head.trackId,
              pairedHeadId: head.trackId,
              holdValidated: true,
              endpointEstimated: true,
              confidence: 35,
              reasons: ['条体结束估算尾拍（非真实尾部轨迹）'],
              samples: 0,
              speed: head.speed,
            };
            result.push(tail);
            head.pairedTailId = tail.trackId;
            inferred++;
            let k = i + 1;
            for (; k < row.length && row[k].time < endTime - 0.05; k++) {
              row[k].originalType = row[k].type;
              row[k].type = 'body';
              row[k].reasons.push('持续条体内碎片，需随估算长条复核');
            }
            i = k - 1;
            paired = true;
          }
        }
        if (!paired && (head.hold || early.ratio >= 0.8)) {
          head.hold = false;
          head.confidence = Math.min(59, head.confidence);
          head.reasons.push('条体连续性或结束证据不足，保留单点待校准，未吞并后续纵连');
        }
      }
    }
    return { events: result.sort((a, b) => a.time - b.time), inferred };
  }
  function predictions(tracker, time, g) {
    const out = [];
    for (const t of tracker.tracks) {
      const last = t.samples.at(-1),
        gap = time - t.last;
      if (gap < 1e-5 || gap > Math.min(0.35, Math.max(0.2, 10 / tracker.fps)) || t.samples.length < 2)
        continue;
      const fit = R.regression(t.samples);
      if (!fit || fit.speed <= 0 || fit.error > 0.08) continue;
      const q = last.q + gap * fit.speed;
      if (q < 0.3 || q > 1.12) continue;
      out.push({
        ...last,
        trackId: t.id,
        q,
        x: g.center[0] + (g.points[t.lane][0] - g.center[0]) * q,
        y: g.center[1] + (g.points[t.lane][1] - g.center[1]) * q,
        synthetic: true,
      });
    }
    return out;
  }
  Object.assign(R, { holdRails: rails, resolveHolds: resolve, predictedDetections: predictions });
})(typeof self === 'undefined' ? globalThis : self);
