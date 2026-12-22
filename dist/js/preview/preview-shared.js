/* Shared declarative-skin geometry, appearance and hit effects for both chart modes. */
'use strict';
(function (root) {
  const C = root.DCCore,
    rad = (n) => (n * Math.PI) / 180,
    FALLBACK = [
      [-140.5, -247.5],
      [-282, 0],
      [-140.5, 247.5],
      [142.5, -247.5],
      [283, 0],
      [142.5, 247.5],
    ],
    INNER = 'ABCDEF',
    INNER_ANGLES = [270, 210, 150, 90, 30, 330];
  const pair = (value, fallback) => {
    const parts = String(value || '')
      .split(',')
      .map(Number);
    return parts.length === 2 && parts.every((n) => Number.isFinite(n) && n > 0) ? parts : fallback;
  };
  const innerConfig = (skin, role, p) => skin?.innerConfig?.(role, p) || {};
  function flight(speed) {
    return 3 / C.clamp(Number(speed) || 8, 1, 12);
  }
  function motionRate(speed) {
    return 1 / flight(speed);
  }
  const REFERENCE = { width: 700, height: 808, gutter: 64, frameRatio: 0.9 };
  function scene(w, h) {
    const scale = Math.max(0, Math.min(w / (REFERENCE.width + 2 * REFERENCE.gutter), h / REFERENCE.height)),
      width = REFERENCE.width * scale,
      height = REFERENCE.height * scale;
    return { x: (w - width) / 2, y: (h - height) / 2, w: width, h: height, scale };
  }
  function baseLayout(w, h, skin) {
    const picture = scene(w, h),
      cx = w / 2,
      cy = h / 2;
    const rawPoints = FALLBACK.map((v, i) => skin?.position('note-' + (i + 1), v, 'pos2') || v),
      boundary = skin?.previewAlignment?.boundary || rawPoints,
      origin = skin?.previewAlignment?.origin || [0, 0],
      starts = FALLBACK.map(
        (v, i) => skin?.position('note-' + (i + 1), [v[0] * 0.185, v[1] * 0.2]) || [v[0] * 0.185, v[1] * 0.2],
      );
    const frameWidth = Math.max(...boundary.map((p) => p[0])) - Math.min(...boundary.map((p) => p[0])) || 565,
      scale = (picture.w * REFERENCE.frameRatio) / frameWidth;
    const radius = boundary.reduce((sum, p) => sum + Math.hypot(p[0] - origin[0], p[1] - origin[1]), 0) / 6,
      startRadius = starts.reduce((sum, p) => sum + Math.hypot(p[0] - origin[0], p[1] - origin[1]), 0) / 6,
      vertex = radius / Math.cos(Math.PI / 6),
      innerRadius = vertex - (radius - startRadius),
      growth = C.clamp(startRadius / radius, 0.04, 0.45),
      points = boundary.map((p) => p.slice()),
      multiPoints = boundary.map((p) => p.slice()),
      innerEnd = [],
      innerStart = [],
      innerBoundary = [],
      innerNormals = [];
    for (let i = 0; i < 6; i++) {
      const a = rad(INNER_ANGLES[i]),
        p = INNER[i],
        outer = [0, 1, 2, 5, 4, 3][i],
        source = boundary[outer],
        ratio = innerRadius / radius,
        dx = source[0] - origin[0],
        dy = source[1] - origin[1],
        cos = Math.cos(Math.PI / 6),
        sin = Math.sin(Math.PI / 6),
        plane = [origin[0] + (dx * cos - dy * sin) * ratio, origin[1] + (dx * sin + dy * cos) * ratio],
        start = [origin[0] + Math.cos(a) * vertex, origin[1] + Math.sin(a) * vertex],
        n = skin?.previewAlignment?.normals?.[outer] || [
          dx / (Math.hypot(dx, dy) || 1),
          dy / (Math.hypot(dx, dy) || 1),
        ];
      innerBoundary.push(plane);
      innerEnd.push(plane.slice());
      innerNormals.push([n[0] * cos - n[1] * sin, n[0] * sin + n[1] * cos]);
      innerStart.push(skin?.innerPosition?.('note', p, start) || start);
    }

    return {
      w,
      h,
      picture,
      frameWidth,
      scale,
      cx,
      cy,
      origin,
      points,
      multiPoints,
      rawPoints,
      boundary,
      normals: skin?.previewAlignment?.normals,
      starts,
      radius,
      startRadius,
      vertex,
      innerRadius,
      innerBoundary,
      innerNormals,
      innerEnd,
      innerStart,
      growth,
    };
  }
  function layout(w, h, skin, prefs = {}) {
    const l = baseLayout(w, h, skin),
      o = prefs.previewOffsets || {},
      unit = l.scale ? l.picture.scale / l.scale : 1,
      origin = l.origin || [0, 0],
      shift = (point, value) => {
        const dx = point[0] - origin[0],
          dy = point[1] - origin[1],
          len = Math.hypot(dx, dy) || 1;
        return [
          point[0] + (dx / len) * (Number(value) || 0) * unit,
          point[1] + (dy / len) * (Number(value) || 0) * unit,
        ];
      };
    l.prefs = prefs;
    l.baseBoundary = l.boundary;
    l.baseInnerBoundary = l.innerBoundary;
    l.boundary = l.boundary.map((p) => shift(p, o.outer));
    l.points = l.boundary.map((p) => p.slice());
    l.multiPoints = l.boundary.map((p) => p.slice());
    l.innerBoundary = l.innerBoundary.map((p) => shift(p, o.inner));
    l.innerEnd = l.innerBoundary.map((p) => p.slice());
    l.starts = l.starts.map((p) => shift(p, o.spawn));
    l.innerStart = l.innerStart.map((p) => shift(p, o.spawn));
    return l;
  }
  function noteEnd(l, index, inner) {
    return (inner ? l.innerBoundary : l.boundary)[index];
  }
  function spectrumBars(w, h, bins) {
    const p = scene(w, h),
      gap = 8 * p.scale,
      left = p.x - gap,
      right = p.x + p.w + gap,
      max = Math.max(0, Math.min(left, w - right, 56 * p.scale)),
      count = 48,
      dy = p.h / count,
      out = [];
    for (let i = 0; i < count; i++) {
      const index = Math.min(bins.length - 1, Math.floor(Math.pow(i / count, 1.6) * bins.length)),
        amplitude = C.clamp((bins[index] || 0) / 255, 0, 1) * max,
        height = Math.max(0.3, dy * 0.56),
        y = p.y + (i + 0.5) * dy - height / 2;
      out.push({ left: left - amplitude, right, y, width: amplitude, height });
    }
    return out;
  }

  function appearance(progress, start, end, growth = 0.19) {
    const phase = C.clamp(progress, 0, 1),
      size = C.clamp(phase / Math.max(0.001, growth), 0, 1),
      travel = C.clamp((phase - growth) / (1 - growth), 0, 1);
    return {
      x: start[0] + (end[0] - start[0]) * travel,
      y: start[1] + (end[1] - start[1]) * travel,
      size,
      travel,
      visible: progress >= 0,
    };
  }
  function ordinary(item, time, scrollNow, speed, start, end, growth = 0.19) {
    const fake = C.isFake(item.n),
      hold = item.end !== null && !fake,
      active = hold && time >= item.time && time <= item.end,
      progress = active ? 1 : 1 - speed * (item.scroll - scrollNow),
      head = appearance(progress, start, end, growth);
    if (time >= (hold ? item.end : item.time) - 1e-9) head.visible = false;
    if (!hold) return { head, tail: null, hold: false, progress };
    const tail = appearance(1 - speed * (item.endScroll - scrollNow), start, end, growth);
    tail.size = Math.max(head.size, tail.size);
    tail.visible = head.visible;
    return { head, tail, hold: true, progress };
  }
  // Editor preview and playtest deliberately use the same spawn, growth and retained-tail renderer.
  /* Fake notes (start == end) are dimmed so they can be told apart from real ones. */
  const FAKE_ALPHA = 0.4;
  /* The head picture of a classic note: the cursor from the web settings, the skin's texture, or a dot. */
  function drawHead(c, skin, cfg, x, y, w, h, { multi = false, hold = false } = {}) {
    if (root.DCWebSettings?.drawCursor(c, x, y, w, h, { slot: multi ? 'multi' : 'tap', hold })) return true;
    if (skin?.draw(c, multi ? cfg?.tex4 || 'guangbiaob.png' : cfg?.tex || 'guangbiaoa.png', x, y, w, h))
      return true;
    c.save();
    c.fillStyle = '#c39ef9';
    c.beginPath();
    c.arc(x, y, w * 0.35, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return false;
  }
  function drawClassicNote(
    c,
    skin,
    l,
    item,
    { time, scrollNow, speed, multi = false, prefs = {}, late = false, alpha = 1 } = {},
  ) {
    const n = item.n,
      lane = n.lane,
      cfg = skin?.config('note-' + (lane + 1)) || {},
      size = pair(cfg.size, [52.8, 52.8]),
      sw = size[0] * l.scale,
      sh = size[1] * l.scale,
      fake = C.isFake(n),
      hold = item.end !== null && !fake,
      // 6.10.0: another cursor has no show form, so its holds keep the round head.
      hex = (hold || fake) && prefs.classicShowHolds && !prefs.cursorOverride,
      start = l.starts[lane],
      end = noteEnd(l, lane, false, multi, size, {
        hex,
        cursor: !hold && !hex && !multi && prefs.cursorOverride,
      }),
      motion = ordinary(item, time, scrollNow, motionRate(speed), start, end, l.growth);
    if (late && !hold && time >= item.time && time < item.time + 0.1)
      motion.head = appearance(1, start, end, l.growth);
    if (late && hold && time >= item.end && time < item.end + 0.1) {
      motion.head = appearance(1, start, end, l.growth);
      motion.tail = appearance(1, start, end, l.growth);
    }
    if (!motion.head.visible || motion.head.size <= 0) return motion;
    const head = motion.head,
      x = l.cx + head.x * l.scale,
      y = l.cy + head.y * l.scale;
    c.save();
    c.globalAlpha *= alpha * (fake ? FAKE_ALPHA : 1);
    if (hold) {
      const tail = motion.tail,
        tx = l.cx + tail.x * l.scale,
        ty = l.cy + tail.y * l.scale;
      skin?.drawHold(c, cfg.tex2 || 'changtiao.png', x, y, tx, ty, sw * 0.82);
      // 6.8.0: the end of a hold shows the same picture as its head (no longer the grey tail cursor).
      if (!(
        hex &&
        root.DCPreviewAssets?.draw(
          c,
          root.DCPreviewAssets.name(false, multi),
          tx,
          ty,
          sw * tail.size,
          sh * tail.size,
          skin,
        )
      ))
        drawHead(c, skin, cfg, tx, ty, sw * tail.size, sh * tail.size, { multi, hold: true });
    }
    if (
      !(
        hex &&
        root.DCPreviewAssets?.draw(
          c,
          root.DCPreviewAssets.name(false, multi),
          x,
          y,
          sw * head.size,
          sh * head.size,
          skin,
        )
      ) &&
      !(
        !hex &&
        root.DCWebSettings?.drawCursor(c, x, y, sw * head.size, sh * head.size, {
          slot: multi ? 'multi' : 'tap',
          hold,
        })
      ) &&
      !skin?.draw(
        c,
        multi ? cfg.tex4 || 'guangbiaob.png' : cfg.tex || 'guangbiaoa.png',
        x,
        y,
        sw * head.size,
        sh * head.size,
      )
    ) {
      c.fillStyle = '#c39ef9';
      c.beginPath();
      c.arc(x, y, sw * 0.35 * head.size, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    return motion;
  }
  function drawFrame(c, skin, l, { rotation = 0, inner = false, show = false } = {}) {
    const cfg = inner ? skin?.config('_bg-inner') || {} : skin?.config('_bg') || {},
      base = skin?.config('_bg') || {},
      ratio = inner ? l.innerRadius / l.radius : 1,
      size = pair(cfg.size || base.size, [654.5, 709.1]),
      tex = cfg.tex || base.tex || 'bg-0.png',
      explicit = inner && !!cfg.tex,
      scale = l.scale * (explicit ? 1 : ratio),
      origin = explicit ? skin.position('_bg-inner', l.origin || [0, 0]) : l.origin || [0, 0],
      cx = l.cx + origin[0] * l.scale,
      cy = l.cy + origin[1] * l.scale;
    c.save();
    if (inner && !explicit && c.clip) {
      const r = ((l.innerRadius * l.vertex) / l.radius) * l.scale + 5;
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = rad(60 + i * 60),
          x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.closePath();
      c.clip();
    }
    const drawn =
      skin?.draw(
        c,
        tex,
        cx,
        cy,
        size[0] * scale,
        size[1] * scale,
        rad(rotation + (!explicit && inner ? 30 : 0) + Number(cfg.rotate ?? base.rotate ?? 0)),
        1,
        {
          filter: show ? (inner ? 'saturate(30%)' : 'hue-rotate(250deg) saturate(110%)') : '',
          maskRect: tex === 'bg-0.png' ? [52, 43, 495, 137] : null,
        },
      ) || false;
    c.restore();
    return drawn;
  }
  function effectDescriptor(skin, l, key) {
    let d;
    if (!INNER.includes(key)) {
      const lane = Number(key) - 1,
        declared = skin?.position('hit-' + key, l.rawPoints[lane]) || l.rawPoints[lane],
        point = l.boundary[lane],
        cfg = skin?.config('hit-' + key) || {},
        judge = skin?.config('judge-' + key) || {},
        baseJudge =
          skin?.position('judge-' + key, [declared[0] + (lane < 3 ? 60.5 : -60.5), declared[1] - 29.7]) ||
          declared,
        jp = [baseJudge[0] + point[0] - declared[0], baseJudge[1] + point[1] - declared[1]];
      d = {
        key,
        point,
        cfg,
        judge,
        jp,
        normal: l.normals?.[lane],
        rotation: Number(cfg.rotate) || 0,
        sizeScale: 1,
      };
    } else {
      const i = INNER.indexOf(key),
        specific = innerConfig(skin, 'hit', key),
        cfg = { ...(skin?.config('hit-2') || {}), ...specific },
        judge = { ...(skin?.config('judge-2') || {}), ...innerConfig(skin, 'judge', key) },
        point = skin?.innerPosition?.('hit', key, l.innerBoundary[i]) || l.innerBoundary[i],
        sizeScale = specific.size ? 1 : l.innerRadius / l.radius,
        base = skin?.position('hit-2', l.rawPoints[1]) || l.rawPoints[1],
        baseJudge = skin?.position('judge-2', [base[0] + 60.5, base[1] - 29.7]) || base,
        baseAngle =
          (Math.atan2(base[1] - (l.origin?.[1] || 0), base[0] - (l.origin?.[0] || 0)) * 180) / Math.PI,
        angle = INNER_ANGLES[i] - baseAngle,
        cos = Math.cos(rad(angle)),
        sin = Math.sin(rad(angle)),
        dx = (baseJudge[0] - base[0]) * sizeScale,
        dy = (baseJudge[1] - base[1]) * sizeScale,
        jpDefault = [point[0] + dx * cos - dy * sin, point[1] + dx * sin + dy * cos],
        jp = skin?.innerPosition?.('judge', key, jpDefault) || jpDefault;
      d = {
        key,
        point,
        cfg,
        judge,
        jp,
        rotation: specific.rotate !== undefined ? Number(specific.rotate) : Number(cfg.rotate || 0) + angle,
        sizeScale,
      };
    }
    d.webConfig = skin?.webConfig || {};
    d.noteSize = pair(
      INNER.includes(key) ? innerConfig(skin, 'note', key).size : skin?.config('note-' + key)?.size,
      [52.8, 52.8],
    );
    d.inner = INNER.includes(key);
    d.index = d.inner ? INNER.indexOf(key) : Number(key) - 1;
    d.fieldAnchors = {};
    d.fieldRotations = {};
    const size = pair(d.cfg.size, [654.55, 709.1]);
    for (const field of ['frame', 'frame2', 'frame3']) {
      d.fieldRotations[field] = d.rotation;
      d.fieldAnchors[field] = d.point.slice();
    }
    return d;
  }

  // Grade sprites share the preview's per-lane anchor, independent of the web HUD.
  function drawJudgement(c, skin, l, d, grade = 'perfect', { hitFx = 100, frame = null } = {}) {
    if (!skin || hitFx <= 0 || !d) return false;
    const index = ['perfect', 'great', 'good', 'miss'].indexOf(grade);
    if (index < 0) return false;
    const name = skin.animationFrame(d.judge.frame || 'Judge/0-3', index),
      js = pair(d.judge.size, [87.27, 23.64]),
      scale = l.scale * d.sizeScale;
    return (
      skin.draw(
        c,
        name,
        l.cx + d.jp[0] * l.scale,
        l.cy + d.jp[1] * l.scale,
        js[0] * scale,
        js[1] * scale,
        0,
        hitFx / 100,
      ) ||
      !!(
        frame &&
        skin.draw(
          c,
          frame,
          l.cx + d.jp[0] * l.scale,
          l.cy + d.jp[1] * l.scale,
          js[0] * scale,
          js[1] * scale,
          0,
          hitFx / 100,
        )
      )
    );
  }

  function drawEffects(
    c,
    skin,
    l,
    d,
    r,
    time,
    { auto = true, hitFx = 100, playing = false, judgement = true } = {},
  ) {
    if (!skin || !auto || hitFx <= 0 || !r || C.isFake(r.n) || r.event?.kind === 'slide') return;
    const { cfg, judge, point, jp, sizeScale } = d,
      scale = l.scale * sizeScale,
      size = pair(cfg.size, [654.55, 709.1]),
      x = l.cx + point[0] * l.scale,
      y = l.cy + point[1] * l.scale,
      angle = rad(d.rotation),
      age = time - r.time,
      interval = Math.max(0.001, Number(cfg.interval || 18) / 1000),
      opacity = (0.85 * hitFx) / 100;
    if (d.inner) {
      if (playing && age >= 0 && age < 7 * interval) {
        const frame = root.DCPreviewAssets?.HIT_FRAMES?.[Math.floor(age / interval)],
          width = ((l.innerRadius * 2) / Math.sqrt(3)) * 1.18 * l.scale;
        if (frame)
          root.DCPreviewAssets.draw(
            c,
            frame,
            x,
            y,
            width,
            (width * 152) / 680,
            skin,
            Math.atan2(l.innerNormals[d.index][1], l.innerNormals[d.index][0]) + Math.PI / 2,
            hitFx / 100,
          );
      }
      if (r.end !== null && time >= r.time && time < r.end)
        drawInnerHold(c, l, d, r, time, { hitFx, playing });
      return;
    }
    if (age >= 0 && age < 0.28 && playing) {
      const index = Math.floor(age / interval);
      for (const field of ['frame', 'frame3']) {
        const frame = skin.animationFrame(cfg[field], index);
        if (frame)
          skin.draw(
            c,
            frame,
            l.cx + (d.fieldAnchors[field] || point)[0] * l.scale,
            l.cy + (d.fieldAnchors[field] || point)[1] * l.scale,
            size[0] * scale,
            size[1] * scale,
            rad(d.fieldRotations[field] ?? d.rotation),
            opacity,
          );
      }
      if (judgement) drawJudgement(c, skin, l, d, 'perfect', { hitFx });
    }
    if (r.end !== null && time >= r.time && time < r.end) {
      const m = String(cfg.frame2 || '').match(/\/(\d+)-(\d+)$/),
        count = m ? Number(m[2]) - Number(m[1]) + 1 : 32,
        index = Math.floor(age / Math.max(0.001, Number(cfg.interval || 70) / 1000)) % Math.max(1, count),
        frame = skin.animationFrame(cfg.frame2, index);
      if (frame) {
        const anchor = d.fieldAnchors.frame2 || point,
          dx = point[0] - (l.origin?.[0] || 0),
          dy = point[1] - (l.origin?.[1] || 0),
          len = Math.hypot(dx, dy) || 1,
          off = (Number(l.prefs?.previewOffsets?.holdFx) || 0) * l.picture.scale;
        skin.draw(
          c,
          frame,
          l.cx + anchor[0] * l.scale + (dx / len) * off,
          l.cy + anchor[1] * l.scale + (dy / len) * off,
          size[0] * scale,
          size[1] * scale,
          rad(d.fieldRotations.frame2 ?? d.rotation),
          opacity,
        );
      }
    }
  }
  function drawInnerHold(c, l, d, r, time, { hitFx = 100, playing = false } = {}) {
    if (!playing) return;
    const i = d.index,
      point = noteEnd(l, i, true, r.multi, d.noteSize || [52.8, 52.8], { hex: true }),
      origin = l.origin || [0, 0],
      dx = point[0] - origin[0],
      dy = point[1] - origin[1],
      len = Math.hypot(dx, dy) || 1,
      off = (Number(l.prefs?.previewOffsets?.holdFx) || 0) * l.picture.scale,
      interval = Math.max(0.001, Number(d.cfg.interval || 70) / 1000),
      phase = Math.floor((time - r.time) / interval),
      radius = ((d.noteSize?.[0] || 52.8) / 2) * l.scale,
      color = r.multi ? '#f40098' : '#00ea08';
    if (
      root.DCHoldEffects?.draw(
        c,
        l.cx + point[0] * l.scale + (dx / len) * off,
        l.cy + point[1] * l.scale + (dy / len) * off,
        radius,
        r.multi,
        phase,
        d.webConfig,
        hitFx / 100,
      )
    )
      return;
    c.save();
    c.translate(l.cx + point[0] * l.scale + (dx / len) * off, l.cy + point[1] * l.scale + (dy / len) * off);
    c.strokeStyle = color;
    c.shadowColor = color;
    c.filter = `hue-rotate(${d.webConfig?.hue || 0}deg) brightness(${d.webConfig?.brightness ?? 100}%)`;
    c.shadowBlur = 5 * l.scale;
    c.lineWidth = Math.max(0.6, 2 * l.scale);
    c.globalAlpha = (0.85 * hitFx) / 100;
    for (let k = 0; k < 3; k++) {
      const pulse = ((phase + k * 3) % 12) / 12,
        rr = radius * (0.65 + pulse * 0.75);
      c.globalAlpha = ((((1 - pulse) * 0.75 * hitFx) / 100) * (d.webConfig?.opacity ?? 100)) / 100;
      for (let j = 0; j < 12; j++) {
        const a = (j * Math.PI) / 6 + phase * 0.035;
        c.beginPath();
        c.arc(0, 0, rr, a, a + Math.PI / 11);
        c.stroke();
      }
    }
    c.restore();
  }
  function approachRing(c, l, point, noteRadius, progress) {
    if (l.prefs?.innerApproachRing === false || progress < 0 || progress >= 1) return;
    const radius = noteRadius * (1 + 1.5 * (1 - C.clamp(progress, 0, 1)));
    c.save();
    c.globalAlpha = 0.3;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(l.cx + point[0] * l.scale, l.cy + point[1] * l.scale, Math.max(0, radius), 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  function drawCombo(c, skin, l, count, { auto = true, comboPosition = 'center' } = {}) {
    const pos =
        comboPosition === 'right'
          ? [150, 0]
          : comboPosition === 'left'
            ? [-150, 0]
            : comboPosition === 'top'
              ? [0, -140]
              : [0, 22],
      x = l.cx + pos[0] * l.scale,
      y = l.cy + pos[1] * l.scale;
    c.save();
    c.textAlign = 'center';
    if (auto) {
      if (!skin?.drawNumber?.(c, String(count), x, y, l.scale)) {
        c.fillStyle = '#f6edff';
        c.font = `650 ${Math.max(14, 40 * l.scale)}px monospace`;
        c.fillText(String(count), x, y);
      }
      skin?.draw(c, 'COMBO.png', x, y - 41 * l.scale, 61.82 * l.scale, 25.45 * l.scale);
    } else {
      c.fillStyle = '#e2c4f2';
      c.font = `${Math.max(9, 16 * l.scale)}px sans-serif`;
      c.fillText('PREVIEW', l.cx, l.cy);
    }
    c.restore();
  }

  function skinFrames(skin) {
    const out = new Set([
      'bg-0.png',
      'guangbiaoa.png',
      'guangbiaob.png',
      'guangbiaoc.png',
      'changtiao.png',
      'COMBO.png',
      ...Array.from({ length: 10 }, (_, i) => `combo-${i}.png`),
    ]);
    for (const key of ['1', '2', '3', '4', '5', '6', ...INNER]) {
      const inner = INNER.includes(key),
        cfg = inner ? innerConfig(skin, 'note', key) : skin.config('note-' + key),
        hit = inner
          ? { ...skin.config('hit-2'), ...innerConfig(skin, 'hit', key) }
          : skin.config('hit-' + key),
        judge = inner
          ? { ...skin.config('judge-2'), ...innerConfig(skin, 'judge', key) }
          : skin.config('judge-' + key);
      for (const field of ['tex', 'tex2', 'tex3', 'tex4', 'tex5']) if (cfg[field]) out.add(cfg[field]);
      for (const pattern of [hit.frame, hit.frame2, hit.frame3, judge.frame]) {
        const m = String(pattern || '').match(/^(.+)\/(\d+)-(\d+)$/);
        if (m)
          for (let i = Number(m[2]); i <= Math.min(Number(m[3]), Number(m[2]) + 511); i++)
            out.add(`${m[1]}-${i}.png`);
      }
    }
    for (const name of ['_bg', '_bg-inner']) {
      const cfg = skin.config(name);
      if (cfg.tex) out.add(cfg.tex);
    }
    return [...out];
  }
  root.DCPreview = {
    FAKE_ALPHA,
    REFERENCE,
    scene,
    spectrumBars,
    flight,
    motionRate,
    layout,
    noteEnd,
    appearance,
    ordinary,
    drawClassicNote,
    drawHead,
    drawFrame,
    effectDescriptor,
    drawEffects,
    drawJudgement,
    drawInnerHold,
    approachRing,
    drawCombo,
    skinFrames,
    pair,
    innerConfig,
  };
})(typeof window === 'undefined' ? globalThis : window);
