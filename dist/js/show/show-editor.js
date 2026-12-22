'use strict';
(function (root) {
  const C = root.DCCore,
    S = root.DCShow,
    ORDER = S.OUTER,
    INNER = S.INNER,
    $ = (id) => document.getElementById(id);
  let drag = null;
  function entries(chart) {
    return [
      ...chart.notes.map((n) => ({
        id: n.id,
        kind: n.end === null ? 'tap' : 'hold',
        type: 'outer',
        position: String(n.lane + 1),
        beat: n.beat,
        end: n.end,
        ref: n,
      })),
      ...(chart.shownotes || []).map((n) => ({
        id: n.id,
        kind: n.kind,
        type: n.kind === 'slide' ? 'slide' : 'inner',
        position: n.position,
        beat: C.beatValue(n.beat),
        end:
          n.kind === 'slide'
            ? C.beatValue(n.segments.at(-1).end)
            : n.end === null
              ? null
              : C.beatValue(n.end),
        ref: n,
      })),
    ];
  }
  function columns(separate = false) {
    return [
      ...ORDER.map((position) => ({ position, type: 'outer' })),
      ...(separate ? ORDER.map((position) => ({ position, type: 'slide' })) : []),
      ...INNER.map((position) => ({ position, type: 'inner' })),
    ];
  }
  function columnOf(e, separate) {
    return (
      (e.type === 'inner' ? (separate ? 12 : 6) : e.type === 'slide' && separate ? 6 : 0) +
      (e.type === 'inner' ? INNER : ORDER).indexOf(e.position)
    );
  }
  function geometry(base, separate) {
    const tracks = columns(separate),
      left = Math.min(80, base.left),
      right = 12;
    return { ...base, left, right, tracks, lw: (base.w - left - right) / tracks.length };
  }
  function slidePath(item) {
    let angle = { 1: 240, 2: 180, 3: 120, 4: 300, 5: 0, 6: 60 }[item.position],
      start = C.beatValue(item.beat),
      column = ORDER.indexOf(item.position);
    const points = [{ position: item.position, beat: start, column }];
    for (const segment of item.segments) {
      const end = C.beatValue(segment.end),
        steps = Math.max(1, Math.ceil(segment.angle / 60)),
        sign = segment.direction === 'L' ? -1 : 1,
        dx = (-sign * segment.angle) / 60;
      for (let i = 1; i <= steps; i++) {
        const next = angle + (sign * segment.angle * i) / steps,
          rounded = (((Math.round(next / 60) * 60) % 360) + 360) % 360,
          position = { 0: '5', 60: '6', 120: '3', 180: '2', 240: '1', 300: '4' }[rounded];
        points.push({
          position,
          beat: start + ((end - start) * i) / steps,
          column: column + (dx * i) / steps,
        });
      }
      column += dx;
      angle += sign * segment.angle;
      start = end;
    }
    return points;
  }
  function slideSegments(item) {
    const path = slidePath(item),
      out = [];
    let previous = null;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        u = a.column + 0.5,
        v = b.column + 0.5,
        delta = v - u,
        cuts = [0, 1];
      if (delta) {
        const low = Math.min(u, v),
          high = Math.max(u, v);
        for (let k = Math.floor(low / 6) + 1; k * 6 < high - 1e-9; k++) cuts.push((k * 6 - u) / delta);
      }
      cuts.sort((x, y) => x - y);
      for (let j = 1; j < cuts.length; j++) {
        const t0 = cuts[j - 1],
          t1 = cuts[j],
          mid = u + (delta * (t0 + t1)) / 2,
          cycle = Math.floor(mid / 6),
          point = (t) => ({ x: u + delta * t - cycle * 6, beat: a.beat + (b.beat - a.beat) * t }),
          from = point(t0),
          to = point(t1);
        if (previous && Math.abs(previous.x - from.x) > 1e-7)
          out.push({ from: previous, to: from, bridge: true });
        out.push({ from, to, bridge: false });
        previous = to;
      }
    }
    return out;
  }
  function touchesBox(x1, y1, x2, y2, minX, minY, maxX, maxY) {
    let low = 0,
      high = 1;
    for (const [p, d, min, max] of [
      [x1, x2 - x1, minX, maxX],
      [y1, y2 - y1, minY, maxY],
    ]) {
      if (Math.abs(d) < 1e-12) {
        if (p < min || p > max) return false;
      } else {
        let a = (min - p) / d,
          b = (max - p) / d;
        if (a > b) [a, b] = [b, a];
        low = Math.max(low, a);
        high = Math.min(high, b);
        if (low > high) return false;
      }
    }
    return true;
  }

  function highlights(chart) {
    const groups = new Map(),
      out = new Set();
    for (const e of entries(chart)) {
      if (e.type === 'slide') continue;
      const fake = e.end === e.beat,
        key = e.beat.toFixed(8) + ':' + (fake ? 'fake' : 'real');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    for (const list of groups.values())
      if (
        list.length > 1 &&
        (list.every((e) => e.end === null) ||
          list.every((e) => e.end === e.beat) ||
          (list[0].end !== null && list.every((e) => e.end === list[0].end)))
      )
        for (const e of list) out.add(e.id);
    return out;
  }
  function overlap(a, b) {
    return (
      a.type === b.type &&
      a.position === b.position &&
      (a.end === a.beat) === (b.end === b.beat) &&
      Math.max(a.beat, b.beat) <= Math.min(a.end ?? a.beat, b.end ?? b.beat) + 1e-7
    );
  }
  function add(chart, type, position, start, end = null, { direction = 'R', angle = 60, stack = 1 } = {}) {
    const startArray = Array.isArray(start) ? C.clone(start) : C.beatArray(start),
      endArray = end === null ? null : Array.isArray(end) ? C.clone(end) : C.beatArray(end);
    start = C.beatValue(startArray);
    end = endArray === null ? null : C.beatValue(endArray);
    if (start < 0 || (end !== null && end < start)) throw Error('预卷区域不能插入音符');
    const next = C.clone(chart),
      id = C.uid();
    if (type === 'slide') {
      if (!ORDER.includes(position)) throw Error('滑条不能进入 A–F 内圈');
      if (!Number.isInteger(angle / 60) || angle < 0) throw Error('滑条角度必须为 60° 的倍数');
      const item = {
        id,
        kind: 'slide',
        position,
        beat: startArray,
        segments: [{ id: C.uid(), direction, angle, end: endArray ?? C.beatArray(start + 1) }],
        stack: S.stackValue(stack),
      };
      next.shownotes.push(item);
      next.shownotes = S.normalizeShownotes(next.shownotes);
      return {
        chart: C.validateChart(next),
        id: next.shownotes.find((n) => n.kind === 'slide' && S.slideKey(n) === S.slideKey(item)).id,
      };
    }
    if (!ORDER.includes(position) && !INNER.includes(position)) throw Error('无效轨道');
    const candidate = { id, type: INNER.includes(position) ? 'inner' : 'outer', position, beat: start, end };
    if (entries(next).some((e) => e.type !== 'slide' && overlap(e, candidate)))
      throw Error('此位置已有同轨音符或长条');
    if (candidate.type === 'outer') next.notes.push({ id, lane: Number(position) - 1, beat: start, end });
    else
      next.shownotes.push({
        id,
        kind: end === null ? 'tap' : 'hold',
        position,
        beat: startArray,
        end: endArray,
      });
    return { chart: C.validateChart(next), id };
  }
  function remove(chart, ids, { one = false } = {}) {
    const next = C.clone(chart);
    next.notes = next.notes.filter((n) => !ids.has(n.id));
    next.shownotes = next.shownotes.filter((n) => {
      if (!ids.has(n.id)) return true;
      if (one && n.kind === 'slide' && S.stackBig(n.stack) > 1n) {
        n.stack = S.stackValue(S.stackBig(n.stack) - 1n);
        return true;
      }
      return false;
    });
    return C.validateChart(next);
  }
  function transform(chart, ids, { deltaBeat = 0, deltaColumn = 0, mirror = null } = {}) {
    const next = C.clone(chart),
      chosen = entries(chart).filter((e) => ids.has(e.id)),
      mapped = [];
    for (const e of chosen) {
      const order = e.type === 'inner' ? INNER : ORDER,
        index = order.indexOf(e.position) + deltaColumn;
      if (index < 0 || index >= 6) throw Error('不能跨入其它轨道区域');
      let position = order[index];
      if (mirror) {
        if (e.type === 'inner') {
          const angle = { A: 270, B: 210, C: 150, D: 90, E: 30, F: 330 }[position],
            n = mirror === 'horizontal' ? 180 - angle : mirror === 'vertical' ? -angle : angle + 180;
          position = Object.keys({ A: 270, B: 210, C: 150, D: 90, E: 30, F: 330 }).find(
            (p) => ({ A: 270, B: 210, C: 150, D: 90, E: 30, F: 330 })[p] === ((n % 360) + 360) % 360,
          );
        } else position = String(C.MIRRORS[mirror][Number(position) - 1] + 1);
      }
      if (e.beat + deltaBeat < 0) throw Error('不能移动到第 0 拍之前');
      mapped.push({
        ...e,
        position,
        beat: e.beat + deltaBeat,
        end: e.end === null ? null : e.end + deltaBeat,
      });
      const item =
        e.type === 'outer'
          ? next.notes.find((n) => n.id === e.id)
          : next.shownotes.find((n) => n.id === e.id);
      if (e.type === 'outer') {
        item.lane = Number(position) - 1;
        item.beat += deltaBeat;
        if (item.end !== null) item.end += deltaBeat;
      } else {
        item.position = position;
        item.beat = C.beatArray(e.beat + deltaBeat);
        if (e.type === 'slide') {
          item.segments = item.segments.map((s) => ({
            ...s,
            end: C.beatArray(C.beatValue(s.end) + deltaBeat),
            direction: mirror && mirror !== 'rotation' ? (s.direction === 'L' ? 'R' : 'L') : s.direction,
          }));
        } else if (item.end) item.end = C.beatArray(C.beatValue(item.end) + deltaBeat);
      }
    }
    const rest = entries(chart).filter((e) => !ids.has(e.id) && e.type !== 'slide');
    if (mapped.some((e) => e.type !== 'slide' && rest.some((r) => overlap(e, r))))
      throw Error('目标位置与同轨音符重叠，整组保持原位');
    return C.validateChart(next);
  }
  function copy(chart, ids) {
    return entries(chart)
      .filter((e) => ids.has(e.id))
      .map((e) => ({ showKind: e.type, data: C.clone(e.ref) }));
  }
  function paste(chart, clipboard, target) {
    const selected = clipboard.map((n) => (n.showKind ? n : { showKind: 'outer', data: n })),
      first = Math.min(
        ...selected.map((e) => (e.showKind === 'outer' ? e.data.beat : C.beatValue(e.data.beat))),
      ),
      shift = target - first;
    let next = C.clone(chart);
    const ids = [];
    for (const row of selected) {
      const item = C.clone(row.data);
      if (row.showKind === 'outer') {
        const result = add(
          next,
          'outer',
          String(item.lane + 1),
          item.beat + shift,
          item.end === null ? null : item.end + shift,
        );
        next = result.chart;
        ids.push(result.id);
      } else if (row.showKind === 'inner') {
        const result = add(
          next,
          'inner',
          item.position,
          C.beatValue(item.beat) + shift,
          item.end === null ? null : C.beatValue(item.end) + shift,
        );
        next = result.chart;
        ids.push(result.id);
      } else {
        item.id = C.uid();
        item.beat = C.beatArray(C.beatValue(item.beat) + shift);
        item.segments = item.segments.map((s) => ({
          ...s,
          id: C.uid(),
          end: C.beatArray(C.beatValue(s.end) + shift),
        }));
        next.shownotes.push(item);
        next = C.validateChart(next);
        ids.push(next.shownotes.find((n) => n.kind === 'slide' && S.slideKey(n) === S.slideKey(item)).id);
      }
    }
    return { chart: next, ids };
  }
  function point(event, h) {
    const r = $('editorCanvas').getBoundingClientRect(),
      g = geometry(h.base(), h.separate()),
      x = event.clientX - r.left,
      y = event.clientY - r.top,
      column = Math.floor((x - g.left) / g.lw),
      track = g.tracks[column],
      rawBeat = h.bottom() + (g.h - y) / g.px,
      beat = Math.max(-16, Math.round(rawBeat * h.snap()) / h.snap());
    return { x, y, column, track, rawBeat, beat, g };
  }
  function hit(p, h, { skipSlides = false } = {}) {
    const y = (b) => p.g.h - (b - h.bottom()) * p.g.px,
      x = (e) => p.g.left + (columnOf(e, h.separate()) + 0.5) * p.g.lw;
    for (const e of entries(h.chart()).reverse()) {
      if (skipSlides && e.type === 'slide') continue;
      if (e.type === 'slide') {
        const left = p.g.left + (h.separate() ? 6 : 0) * p.g.lw;
        if (p.x < left || p.x > left + 6 * p.g.lw) continue;
        for (const segment of slideSegments(e.ref)) {
          if (segment.bridge) continue;
          const x1 = left + segment.from.x * p.g.lw,
            x2 = left + segment.to.x * p.g.lw,
            y1 = y(segment.from.beat),
            y2 = y(segment.to.beat),
            t = Math.max(
              0,
              Math.min(
                1,
                ((p.x - x1) * (x2 - x1) + (p.y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2 || 1),
              ),
            );
          if (Math.hypot(p.x - x1 - t * (x2 - x1), p.y - y1 - t * (y2 - y1)) < Math.max(5, p.g.lw * 0.34))
            return e;
        }
      } else if (
        Math.abs(p.x - x(e)) < p.g.lw * 0.43 &&
        p.y >= Math.min(y(e.beat), y(e.end ?? e.beat)) - 7 &&
        p.y <= Math.max(y(e.beat), y(e.end ?? e.beat)) + 7
      )
        return e;
    }
    return null;
  }

  function commit(h, next, ids) {
    h.before();
    Object.assign(h.chart(), next);
    if (ids) h.select(new Set(ids));
    h.changed();
  }
  function down(event, h) {
    const p = point(event, h);
    if (!p.track) return false;
    const tool = h.tool();
    if (p.rawBeat < 0 && tool !== 'select') {
      h.toast('预卷区域不能插入音符');
      return true;
    }
    const found = hit(p, h, { skipSlides: tool === 'tap' });
    if (tool === 'select') {
      if (found) {
        const selected = new Set(h.selection());
        if (event.shiftKey) {
          selected.has(found.id) ? selected.delete(found.id) : selected.add(found.id);
        } else if (!selected.has(found.id)) {
          selected.clear();
          selected.add(found.id);
        }
        h.select(selected);
        drag = { type: 'move', start: p, current: p };
      } else {
        drag = {
          type: 'box',
          start: p,
          current: p,
          base: event.shiftKey ? new Set(h.selection()) : new Set(),
        };
        if (!event.shiftKey) h.select(new Set());
      }
      h.dirty();
      return true;
    }
    if (tool === 'erase' || (found && tool === 'tap' && !(h.separate() && p.track.type === 'slide'))) {
      if (found) {
        commit(h, remove(h.chart(), new Set([found.id]), { one: true }));
        drag = { type: 'erase', visited: new Set([found.id]) };
      }
      return true;
    }
    const slide = tool === 'slide' || (h.separate() && p.track.type === 'slide');
    if (slide) {
      if (p.track.type === 'inner') {
        h.toast('滑条只能位于外圈，不能进入 A–F');
        return true;
      }
      drag = { type: 'slide', start: p, current: p };
      h.dirty();
      return true;
    }
    if (tool === 'hold') {
      drag = { type: 'hold', start: p, current: p };
      h.dirty();
      return true;
    }
    try {
      const result = add(h.chart(), p.track.type, p.track.position, p.beat, tool === 'fake' ? p.beat : null);
      commit(h, result.chart, [result.id]);
    } catch (err) {
      h.toast(err.message);
    }
    return true;
  }
  function move(event, h) {
    const p = point(event, h);
    if (p.track) h.hover(p.track.position, p.beat);
    if (!drag) return;
    drag.current = p;
    if (drag.type === 'erase' && p.rawBeat >= 0) {
      const e = hit(p, h);
      if (e && !drag.visited.has(e.id)) {
        drag.visited.add(e.id);
        commit(h, remove(h.chart(), new Set([e.id]), { one: true }));
      }
    }
    h.dirty();
  }
  function up(event, h) {
    if (!drag) return false;
    const d = drag;
    drag = null;
    try {
      if (d.type === 'box') {
        const a = d.start,
          b = d.current,
          ids = new Set(d.base),
          minX = Math.min(a.x, b.x),
          maxX = Math.max(a.x, b.x),
          minY = Math.min(a.y, b.y),
          maxY = Math.max(a.y, b.y);
        for (const e of entries(h.chart())) {
          if (e.type === 'slide') {
            const left = a.g.left + (h.separate() ? 6 : 0) * a.g.lw,
              pad = Math.max(4, a.g.lw * 0.32);
            if (
              slideSegments(e.ref).some(
                (s) =>
                  !s.bridge &&
                  touchesBox(
                    left + s.from.x * a.g.lw,
                    a.g.h - (s.from.beat - h.bottom()) * a.g.px,
                    left + s.to.x * a.g.lw,
                    a.g.h - (s.to.beat - h.bottom()) * a.g.px,
                    minX - pad,
                    minY - pad,
                    maxX + pad,
                    maxY + pad,
                  ),
              )
            )
              ids.add(e.id);
          } else {
            const px = a.g.left + (columnOf(e, h.separate()) + 0.5) * a.g.lw,
              y1 = a.g.h - (e.beat - h.bottom()) * a.g.px,
              y2 = a.g.h - ((e.end ?? e.beat) - h.bottom()) * a.g.px;
            if (px >= minX && px <= maxX && Math.max(y1, y2) >= minY && Math.min(y1, y2) <= maxY)
              ids.add(e.id);
          }
        }
        h.select(ids);
      } else if (d.type === 'move') {
        const deltaBeat = d.current.beat - d.start.beat,
          deltaColumn = d.current.column - d.start.column;
        if (deltaBeat || deltaColumn)
          commit(h, transform(h.chart(), h.selection(), { deltaBeat, deltaColumn }));
      } else if (['hold', 'slide'].includes(d.type)) {
        if (d.start.rawBeat < 0 || d.current.rawBeat < 0) throw Error('预卷区域不能插入音符');
        const start = Math.min(d.start.beat, d.current.beat),
          end = Math.max(d.start.beat, d.current.beat, start + 1 / h.snap()),
          track = d.start.track,
          result = add(h.chart(), d.type === 'slide' ? 'slide' : track.type, track.position, start, end, {
            direction: $('newSlideDirection').value,
            angle: Number($('newSlideAngle').value),
          });
        commit(h, result.chart, [result.id]);
      }
      h.dirty();
    } catch (err) {
      h.toast(err.message);
    }
    return true;
  }
  function cancel() {
    drag = null;
  }
  function draw(c, given, h) {
    const g = geometry(given, h.separate()),
      cfg = h.settings?.() || {},
      chart = h.chart(),
      yellow = highlights(chart),
      bottom = h.bottom(),
      y = (b) => g.h - (b - bottom) * g.px,
      x = (e) => g.left + (columnOf(e, h.separate()) + 0.5) * g.lw;
    c.fillStyle = h.palette().grid;
    c.fillRect(0, 0, g.w, g.h);
    for (const [i, t] of g.tracks.entries()) {
      c.fillStyle =
        t.type === 'inner'
          ? '#4fdd85'
          : t.type === 'slide'
            ? '#00e7c9'
            : i % 2
              ? h.palette().laneB
              : h.palette().laneA;
      c.globalAlpha = t.type === 'outer' ? 0.55 : 0.065;
      c.fillRect(g.left + i * g.lw, 0, g.lw, g.h);
      c.globalAlpha = 1;
      root.DCSettings.stroke(c, cfg, 'lane', g.left + i * g.lw, 0, g.left + i * g.lw, g.h);
      if (i > 0 && g.tracks[i - 1].type !== t.type)
        root.DCSettings.stroke(c, cfg, 'center', g.left + i * g.lw, 0, g.left + i * g.lw, g.h);
      c.fillStyle = t.type === 'inner' ? '#4fbd7b' : t.type === 'slide' ? '#15c7ae' : h.palette().muted;
      c.font = '10px sans-serif';
      c.textAlign = 'center';
      c.fillText(t.position, g.left + (i + 0.5) * g.lw, 14);
    }
    let step = 1 / h.snap();
    while (g.px * step < 6) step *= 2;
    c.font = (cfg.rulerSize || 10) + 'px monospace';
    for (let b = Math.ceil(Math.max(-16, bottom) / step) * step; b < bottom + g.h / g.px + step; b += step) {
      const whole = Math.abs(b - Math.round(b)) < 1e-6;
      root.DCSettings.stroke(c, cfg, root.DCSettings.keyForBeat(b), g.left, y(b), g.w - g.right, y(b));
      if (whole && (cfg.rulerMode !== 'bar' || Math.round(b) % 4 === 0)) {
        c.fillStyle = cfg.rulerColor || h.palette().muted;
        c.textAlign = 'right';
        c.fillText(
          cfg.rulerMode === 'bar' ? String(Math.floor(b / 4) + 1) : h.beatLabel(b),
          g.left - 7,
          y(b) - 3,
        );
      }
    }
    h.analysis?.(c, g);
    for (const e of entries(chart)) {
      if ((e.end !== null && e.end < bottom - 1) || e.beat > bottom + g.h / g.px + 1) continue;
      const selected = h.selection().has(e.id);
      if (e.type === 'slide') {
        const left = g.left + (h.separate() ? 6 : 0) * g.lw;
        c.save();
        c.beginPath();
        c.rect(left, 0, 6 * g.lw, g.h);
        c.clip();
        const parts = slideSegments(e.ref);
        c.strokeStyle = selected ? '#fff3b0' : '#00e7c9';
        c.lineCap = c.lineJoin = 'round';
        c.globalAlpha = 0.3;
        c.lineWidth = Math.max(1, g.lw * 0.1);
        c.beginPath();
        for (const segment of parts)
          if (segment.bridge) {
            c.moveTo(left + segment.from.x * g.lw, y(segment.from.beat));
            c.lineTo(left + segment.to.x * g.lw, y(segment.to.beat));
          }
        c.stroke();
        c.globalAlpha = 0.9;
        c.lineWidth = g.lw * 0.64;
        c.beginPath();
        let previous = null;
        for (const segment of parts) {
          if (segment.bridge) {
            previous = null;
            continue;
          }
          if (
            !previous ||
            Math.abs(previous.x - segment.from.x) > 1e-7 ||
            Math.abs(previous.beat - segment.from.beat) > 1e-7
          )
            c.moveTo(left + segment.from.x * g.lw, y(segment.from.beat));
          c.lineTo(left + segment.to.x * g.lw, y(segment.to.beat));
          previous = segment.to;
        }
        c.stroke();
        c.restore();
        c.fillStyle = selected ? '#fff3b0' : '#adfff2';
        c.beginPath();
        c.arc(x(e), y(e.beat), Math.max(6, g.lw * 0.42), 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#073b36';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x(e) - 4, y(e.beat) + 2);
        c.lineTo(x(e), y(e.beat) - 4);
        c.lineTo(x(e) + 4, y(e.beat) + 2);
        c.stroke();
        if (S.stackBig(e.ref.stack) > 1n) {
          c.fillStyle = '#fff';
          c.font = 'bold 11px monospace';
          c.textAlign = 'left';
          c.fillText('*' + String(e.ref.stack), x(e) + g.lw * 0.35, y(e.beat) - 16);
        }
        continue;
      }
      const multi = yellow.has(e.id),
        fake = e.end === e.beat,
        width = Math.min(30, g.lw * 0.8);
      root.DCEditorSkin.draw(c, h.skin?.(), { ...e, multi }, x(e), y(e.beat), y(e.end ?? e.beat), width, cfg);
      if (fake) {
        c.fillStyle = '#111';
        c.font = '8px monospace';
        c.textAlign = 'center';
        c.fillText('F', x(e), y(e.beat) + 3);
      }
      if (selected) {
        c.strokeStyle = '#fff7af';
        c.lineWidth = 1.5;
        c.strokeRect(
          x(e) - width / 2 - 3,
          Math.min(y(e.beat), y(e.end ?? e.beat)) - 16,
          width + 6,
          Math.abs(y(e.beat) - y(e.end ?? e.beat)) + 16,
        );
      }
    }
    if (drag?.type === 'box') {
      c.fillStyle = '#b3a3ff25';
      c.strokeStyle = '#bea8ff';
      const a = drag.start,
        b = drag.current;
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    if (drag && ['hold', 'slide'].includes(drag.type)) {
      c.strokeStyle = drag.type === 'slide' ? '#00e7c9' : '#ddd';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(drag.start.x, drag.start.y);
      c.lineTo(drag.current.x, drag.current.y);
      c.stroke();
    }
    root.DCSettings.stroke(c, cfg, 'lane', g.w - g.right, 0, g.w - g.right, g.h);
    for (const t of chart.timings || [])
      root.DCSettings.stroke(c, cfg, 'bpm', g.left, y(t.beat), g.w - g.right, y(t.beat));
    for (const e of chart.effects || [])
      if ('scroll' in e)
        root.DCSettings.stroke(
          c,
          cfg,
          'effect',
          g.left,
          y(C.beatValue(e.beat)),
          g.w - g.right,
          y(C.beatValue(e.beat)),
        );
    h.preroll?.(c, g);
    root.DCSettings.stroke(
      c,
      cfg,
      'preview',
      g.left - 20,
      y(h.currentBeat()),
      g.w - g.right,
      y(h.currentBeat()),
    );
  }
  function properties(h, id) {
    const entity = entries(h.chart()).find((e) => e.id === id);
    if (!entity) return;
    const e = h.esc,
      n = entity.ref,
      slide = entity.type === 'slide',
      list = slide ? C.clone(n.segments) : [];
    h.open(
      h.header(slide ? '滑条链 / 堆叠' : '秀谱音符') +
        `<div class="modal-content"><form id="showProperties"><div class="two-fields"><label class="field">轨道<select id="showPropertyPosition">${(entity.type === 'inner' ? INNER : ORDER).map((p) => `<option value="${p}" ${p === entity.position ? 'selected' : ''}>${p}</option>`).join('')}</select></label><label class="field">起拍<input id="showPropertyBeat" value="${e('[' + (entity.type === 'outer' ? C.beatParts(entity.beat) : n.beat).join(',') + ']')}" required></label></div>${slide ? `<label class="field">堆叠次数<input id="showPropertyStack" inputmode="numeric" value="${e(n.stack)}" required></label><p class="field-hint">同一根滑条的所有续段保存在一个对象。重复相同滑条合并为堆叠；点击擦除减1，框选删除移除整组。</p><div id="showSegments"></div><button id="showAddSegment" type="button">＋ 添加续段</button>` : `<label class="field">类型<select id="showPropertyKind"><option value="tap">单点</option><option value="hold" ${entity.end !== null && entity.end !== entity.beat ? 'selected' : ''}>长条</option><option value="fake" ${entity.end === entity.beat ? 'selected' : ''}>假键（0长度）</option></select></label><label class="field">结束拍<input id="showPropertyEnd" value="${e('[' + (entity.type !== 'outer' && n.end ? n.end : C.beatParts(entity.end ?? entity.beat + 1)).join(',') + ']')}"></label>`}<p id="showPropertyError" class="field-hint"></p><div class="modal-actions"><button type="submit" class="primary">保存</button></div></form></div>`,
      slide,
    );
    const readRows = () => {
      if (!slide) return;
      for (const [row, segment] of [...$('showSegments').querySelectorAll('.slide-segment')].map((r, i) => [
        r,
        list[i],
      ])) {
        segment.direction = row.querySelector('select').value;
        segment.angle = Number(row.querySelector('[data-angle]').value);
        segment.end = S.readBeat(row.querySelector('[data-end]').value);
      }
    };
    const render = () => {
      $('showSegments').innerHTML = list
        .map(
          (s, i) =>
            `<div class="slide-segment"><b>${i ? '续段 ' + i : '首段'}</b><select aria-label="方向"><option value="R" ${s.direction === 'R' ? 'selected' : ''}>R 顺时针</option><option value="L" ${s.direction === 'L' ? 'selected' : ''}>L 逆时针</option></select><label>角度<input data-angle type="number" min="0" step="60" value="${s.angle}"></label><label>结束拍<input data-end value="[${s.end.join(',')}]"></label><button type="button" data-remove="${i}" ${list.length === 1 ? 'disabled' : ''}>×</button></div>`,
        )
        .join('');
      $('showSegments')
        .querySelectorAll('[data-remove]')
        .forEach(
          (button) =>
            (button.onclick = () => {
              try {
                readRows();
                list.splice(Number(button.dataset.remove), 1);
                render();
              } catch (error) {
                $('showPropertyError').textContent = error.message;
              }
            }),
        );
    };
    if (slide) {
      render();
      $('showAddSegment').onclick = () => {
        try {
          readRows();
          const last = list.at(-1);
          list.push({
            id: C.uid(),
            direction: last.direction,
            angle: 60,
            end: C.beatArray(C.beatValue(last.end) + 1),
          });
          render();
        } catch (error) {
          $('showPropertyError').textContent = error.message;
        }
      };
    }
    $('showProperties').onsubmit = (event) => {
      event.preventDefault();
      try {
        const next = C.clone(h.chart()),
          position = $('showPropertyPosition').value,
          startArray = S.readBeat($('showPropertyBeat').value),
          start = C.beatValue(startArray);
        if (slide) {
          readRows();
          if (list.some((s) => !Number.isInteger(s.angle / 60))) throw Error('角度必须为 60° 的倍数');
          const item = next.shownotes.find((n) => n.id === id);
          Object.assign(item, {
            position,
            beat: startArray,
            segments: list,
            stack: S.stackValue($('showPropertyStack').value),
          });
        } else {
          const kind = $('showPropertyKind').value,
            end =
              kind === 'tap' ? null : kind === 'fake' ? startArray : S.readBeat($('showPropertyEnd').value);
          const removed = remove(next, new Set([id])),
            result = add(removed, entity.type, position, startArray, end);
          commit(h, result.chart, [result.id]);
          $('modal').close();
          return;
        }
        const valid = C.validateChart(next);
        commit(h, valid);
        $('modal').close();
      } catch (error) {
        $('showPropertyError').textContent = error.message;
      }
    };
  }
  root.DCShowEdit = {
    entries,
    columns,
    columnOf,
    geometry,
    slidePath,
    slideSegments,
    touchesBox,
    highlights,
    add,
    remove,
    transform,
    copy,
    paste,
    point,
    hit,
    down,
    move,
    up,
    cancel,
    draw,
    properties,
    commit,
  };
})(typeof window === 'undefined' ? globalThis : window);
