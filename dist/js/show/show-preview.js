/* Canvas renderer independently implemented from documented official preview geometry. */
'use strict';
(function (root) {
  const C = root.DCCore,
    clamp = (n, a, b) => Math.max(a, Math.min(b, n)),
    rad = (n) => (n * Math.PI) / 180,
    angles = { 1: 240, 2: 180, 3: 120, 4: 300, 5: 0, 6: 60, A: 270, B: 210, C: 150, D: 90, E: 30, F: -30 },
    flights = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, root.DCPreview.flight(i + 1)])),
    sprites = new Map();
  let spritePromise;
  function geometry(side) {
    const S = side / 1.0883977900552486,
      w = Math.round(0.08839779005524862 * S),
      A = (side - w) / 2,
      R = Math.round((Math.sqrt(3) * S) / 2) / 2;
    return { side, w, A, R, inner: A + w - R, center: side / 2 };
  }
  function beforeTime(nodes, hit, distance) {
    let remaining = distance,
      cursor = hit;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (node.time >= cursor) continue;
      const span = cursor - node.time,
        moved = span * node.scroll;
      if (node.scroll > 0 && moved >= remaining) return cursor - remaining / node.scroll;
      remaining -= moved;
      cursor = node.time;
    }
    return cursor - remaining;
  }
  function makeControls(slides) {
    const sorted = slides
        .filter((s) => s.end > s.time && Number.isFinite(s.spawn))
        .slice()
        .sort((a, b) => a.spawn - b.spawn || a.order - b.order),
      out = [];
    let time = sorted[0]?.spawn,
      chain = null,
      guard = 0;
    while (Number.isFinite(time) && guard++ < sorted.length * 3 + 2) {
      const available = sorted.filter((s) => s.spawn <= time + 1e-8 && s.end > time + 1e-8),
        picked = available.find((s) => s.event.chainId === chain) || available[0];
      if (!picked) {
        time = sorted.find((s) => s.spawn > time + 1e-8)?.spawn;
        chain = null;
        continue;
      }
      out.push({ start: time, end: picked.end, segment: picked });
      time = picked.end;
      chain = picked.event.chainId;
    }
    return out;
  }
  class Engine {
    constructor(source, speed = 8, prefs = {}, unitIndex = null) {
      if (source.shownotes && !source.events) source = root.DCShow.previewSource(source);
      this.source = source;
      this.unitIndex = unitIndex || root.DCUnits?.index(source, prefs);
      this.speed = clamp(Number(speed) || 8, 1, 12);
      this.flight = root.DCPreview.flight(this.speed);
      this.nodes = C.scrollNodes({ ...source, effects: source.effects || [] });
      this.events = [];
      this.slides = [];
      this.last = 0;
      let order = 0;
      const groups = new Map();
      for (const event of source.events || []) {
        if (event.kind === 'unknown') continue;
        const time = C.beatToTime(source, C.beatValue(event.beat)),
          end = event.end === null ? null : C.beatToTime(source, C.beatValue(event.end)),
          scroll = C.scrollIntegral(this.nodes, 0, time),
          endScroll = end === null ? null : C.scrollIntegral(this.nodes, 0, end),
          key = (event.kind === 'hold' && end === time ? 'fake' : event.kind) + ':' + time + ':' + end;
        groups.set(key, (groups.get(key) || 0) + event.positions.length);
        for (const position of event.positions) {
          const item = {
            event,
            position,
            time,
            end,
            scroll,
            endScroll,
            order: order++,
            key,
            inner: /[A-F]/.test(position),
            angle: angles[position],
            spawn: beforeTime(this.nodes, time, this.flight),
            n: {
              id: event.id + position,
              lane: /[1-6]/.test(position) ? +position - 1 : 6 + 'ABCDEF'.indexOf(position),
              beat: C.beatValue(event.beat),
              end: event.end === null ? null : C.beatValue(event.end),
            },
          };
          this.events.push(item);
          if (event.kind === 'slide') this.slides.push(item);
          this.last = Math.max(this.last, end ?? time);
        }
      }
      for (const item of this.events) item.multi = (groups.get(item.key) || 0) > 1;
      this.events.sort((a, b) => a.time - b.time || a.order - b.order);
      const indexed = [...this.events];
      for (const item of this.events)
        if (item.end !== null) indexed.push({ ...item, time: item.end, end: null, scroll: item.endScroll });
      this.index = new root.DCRhythm.PreviewIndex(indexed, this.nodes, 1 / this.flight);
      this.controls = makeControls(this.slides);
      this.heads = this.events.filter((i) => i.event.kind !== 'slide' && !C.isFake(i.n));
      this.byPosition = new Map(
        Object.keys(angles).map((p) => [p, this.heads.filter((i) => i.position === p)]),
      );
    }
    recent(time, position) {
      const rows = this.byPosition.get(position) || [],
        index = root.DCRhythm.lowerBound(rows, time + 1e-8, (x) => x.time) - 1;
      return rows[index] || null;
    }
    currentScroll(time) {
      let value = 1;
      for (const n of this.nodes) {
        if (n.time > time) break;
        value = n.scroll;
      }
      return value;
    }
    fraction(item, time, end = false) {
      return 1 - ((end ? item.endScroll : item.scroll) - C.scrollIntegral(this.nodes, 0, time)) / this.flight;
    }
    note(item, time, g, end = false) {
      const hit = end ? item.end : item.time,
        part = this.fraction(item, time, end),
        l = hit !== null && time >= hit ? g.R : clamp(part * g.R, 0, g.R),
        radius = item.inner ? g.A + g.w - Math.max(g.w, l) : Math.max(g.w, l),
        size = end
          ? Math.max(Math.min(g.w, clamp(this.fraction(item, time) * g.R, 0, g.R)), Math.min(g.w, l))
          : Math.min(g.w, l);
      return {
        x: Math.cos(rad(item.angle)) * radius,
        y: Math.sin(rad(item.angle)) * radius,
        radius,
        size,
        l,
        visible: (end ? this.fraction(item, time) : part) >= 0 && time <= (item.end ?? item.time) + 1e-7,
      };
    }
    frameAngle(time) {
      const control = this.controls[root.DCRhythm.lowerBound(this.controls, time + 1e-8, (x) => x.start) - 1];
      if (!control || time >= control.end) return 0;
      const item = control.segment,
        e = item.event;
      return (
        (e.direction === 'L' ? -1 : 1) * e.angle * clamp((time - item.time) / (item.end - item.time), 0, 1)
      );
    }
    visible(time) {
      return [...new Map(this.index.query(time).map((i) => [i.n.id, i])).values()]
        .map((i) => this.eventsById?.get(i.n.id) || i)
        .filter((i) => (i.end ?? i.time) >= time - 1e-7);
    }
    hitCount(time) {
      return this.unitIndex
        ? this.unitIndex.at(time)
        : root.DCRhythm.lowerBound(this.heads, time + 1e-8, (x) => x.time);
    }
    preload(start, end, checkpoint, progress) {
      return this.index.preload(start, end, checkpoint, progress);
    }
  }
  function slidePolygon(engine, item, time, g) {
    const e = item.event,
      duration = item.end - item.time;
    if (!(duration > 0)) return null;
    const head = item.time <= time ? g.R : clamp(engine.fraction(item, time) * g.R, 0, g.R),
      tail = clamp(engine.fraction(item, time, true) * g.R, 0, g.R);
    if (head <= 0 || tail >= head || time > item.end) return null;
    const sign = e.direction === 'L' ? -1 : 1,
      progress = clamp((time - item.time) / duration, 0, 1),
      rotation = e.angle * progress,
      B = (e.angle * head) / ((g.R / engine.flight) * duration),
      total = rad(item.angle + e.rotationBefore + sign * (B + rotation)),
      cos = Math.cos(total),
      sin = Math.sin(total),
      left = [],
      right = [],
      count = clamp(Math.ceil((head - tail) / 3), 5, 120),
      point = (x, y) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
    for (let i = 0; i <= count; i++) {
      const r = tail + ((head - tail) * i) / count,
        a = rad((-sign * B * r) / head),
        x = r * Math.cos(a),
        y = r * Math.sin(a),
        k = 0.3184713375796178;
      left.push(point(x + k * y, y - k * x));
      right.push(point(x - k * y, y + k * x));
    }
    return {
      points: [...left, ...right.reverse()],
      head,
      indicatorAngle: item.angle + e.rotationBefore + sign * rotation,
      indicator: !e.continuation || time >= item.time,
    };
  }
  function hex(c, r, color, width, rotation = 0) {
    c.save();
    c.rotate(rad(rotation));
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = rad(30 + i * 60),
        x = r * Math.cos(a),
        y = r * Math.sin(a);
      if (!i) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.stroke();
    c.restore();
  }
  function drawSprite(c, name, x, y, w, h, angle = 0, skin = null) {
    const image = sprites.get(name);
    if (!image?.complete || !image.naturalWidth || !(w > 0 && h > 0)) return false;
    c.save();
    c.translate(x, y);
    c.rotate(rad(angle));
    const web = skin?.webConfig || {};
    c.globalAlpha *= (web.opacity ?? 100) / 100;
    c.filter = `hue-rotate(${web.hue || 0}deg) brightness(${web.brightness ?? 100}%)`;
    c.drawImage(image, -w / 2, -h / 2, w, h);
    c.restore();
    return true;
  }
  function sprite(c, skin, name, fallback, x, y, w, h, angle = 0) {
    if (name && skin?.hasFrame?.(name)) return skin.draw(c, name, x, y, w, h, rad(angle));
    return drawSprite(c, fallback, x, y, w, h, angle, skin);
  }
  function draw(
    c,
    w,
    h,
    engine,
    time,
    { playing = false, hitFx = 100, labels = false, skin = null, auto = true, prefs = {} } = {},
  ) {
    const P = root.DCPreview,
      l = P.layout(w, h, skin, prefs),
      sizes = l.points.map((_, i) => P.pair(skin?.config('note-' + (i + 1))?.size, [52.8, 52.8])[0]),
      noteWidth = sizes.reduce((sum, n) => sum + n, 0) / 6,
      g = {
        R: l.radius * l.scale,
        A: l.vertex * l.scale,
        w: noteWidth * l.scale,
        inner: ((l.innerRadius * l.vertex) / l.radius) * l.scale,
        side: 2 * l.vertex * l.scale + noteWidth * l.scale,
      };
    if (!P.drawFrame(c, skin, l, { show: true, rotation: engine.frameAngle(time) })) {
      c.save();
      c.translate(l.cx + (l.origin?.[0] || 0) * l.scale, l.cy + (l.origin?.[1] || 0) * l.scale);
      hex(c, g.A, '#f3f5ff', Math.max(1, g.side / 310), engine.frameAngle(time));
      c.restore();
    }
    if (!P.drawFrame(c, skin, l, { inner: true, show: true })) {
      c.save();
      c.translate(l.cx + (l.origin?.[0] || 0) * l.scale, l.cy + (l.origin?.[1] || 0) * l.scale);
      hex(c, g.inner, '#a7a1b5', Math.max(1, g.side / 310));
      c.restore();
    }
    const visible = engine.visible(time);
    c.save();
    c.translate(l.cx + (l.origin?.[0] || 0) * l.scale, l.cy + (l.origin?.[1] || 0) * l.scale);
    for (const item of visible) {
      if (item.event.kind !== 'slide') continue;
      const shape = slidePolygon(engine, item, time, g);
      if (!shape) continue;
      c.fillStyle = '#00ffde';
      c.beginPath();
      shape.points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
      if (shape.indicator) {
        const a = rad(shape.indicatorAngle),
          x = Math.cos(a) * shape.head,
          y = Math.sin(a) * shape.head,
          height = 0.6369426751592356 * shape.head;
        drawSprite(c, 'long.png', x, y, 0.24375 * height, height, shape.indicatorAngle, skin);
      }
    }
    c.restore();
    const scrollNow = C.scrollIntegral(engine.nodes, 0, time);
    for (const item of visible) {
      if (item.event.kind === 'slide') continue;
      const index = item.inner ? 'ABCDEF'.indexOf(item.position) : Number(item.position) - 1,
        config = item.inner
          ? P.innerConfig(skin, 'note', item.position)
          : skin?.config('note-' + item.position) || {},
        size = P.pair(config.size, [52.8, 52.8]),
        start = item.inner ? l.innerStart[index] : l.starts[index],
        end = P.noteEnd(l, index, item.inner, item.multi, size, {
          hex: item.end !== null,
          cursor: !item.inner && !item.multi && item.end === null && prefs.cursorOverride,
        }),
        growth = l.growth,
        motion = P.ordinary(item, time, scrollNow, 1 / engine.flight, start, end, growth);
      if (!motion.head.visible || motion.head.size <= 0) continue;
      const x = l.cx + motion.head.x * l.scale,
        y = l.cy + motion.head.y * l.scale,
        width = size[0] * l.scale,
        height = size[1] * l.scale,
        hold = motion.hold,
        // In show mode a fake note is an extremely short hexagonal hold with no units.
        fake = C.isFake(item.n),
        number = (item.inner ? (hold ? 7 : 3) : hold ? 5 : 1) + (item.multi ? 1 : 0),
        fallback = 'cursor' + number + '.png',
        headTex = item.multi ? config.tex4 : config.tex;
      if (item.inner && time < item.time) P.approachRing(c, l, end, width / 2, motion.progress);
      c.save();
      if (item.inner) c.globalAlpha *= (prefs.innerNoteOpacity ?? 100) / 100;
      if (fake) c.globalAlpha *= P.FAKE_ALPHA;
      if (hold) {
        const tx = l.cx + motion.tail.x * l.scale,
          ty = l.cy + motion.tail.y * l.scale,
          body = 'changan' + (item.inner ? (item.multi ? 'd' : 'c') : item.multi ? 'b' : 'a') + '.png',
          bodyTex = item.multi && config.tex5 ? config.tex5 : config.tex2;
        let bodyDrawn = false;
        if (bodyTex && skin?.hasFrame?.(bodyTex)) {
          bodyDrawn =
            config.bodyaxis === 'horizontal'
              ? skin.draw(
                  c,
                  bodyTex,
                  (x + tx) / 2,
                  (y + ty) / 2,
                  Math.hypot(tx - x, ty - y),
                  width * 0.82,
                  Math.atan2(ty - y, tx - x),
                )
              : skin.drawHold(c, bodyTex, x, y, tx, ty, width * 0.82);
        } else if (item.inner && skin?.hasFrame?.(body)) {
          bodyDrawn = skin.draw(
            c,
            body,
            (x + tx) / 2,
            (y + ty) / 2,
            Math.hypot(tx - x, ty - y),
            width,
            Math.atan2(ty - y, tx - x),
          );
        }
        if (!bodyDrawn)
          drawSprite(
            c,
            body,
            (x + tx) / 2,
            (y + ty) / 2,
            Math.hypot(tx - x, ty - y),
            width,
            (Math.atan2(item.inner ? ty - y : y - ty, item.inner ? tx - x : x - tx) * 180) / Math.PI,
            skin,
          );
        if (
          !root.DCPreviewAssets.draw(
            c,
            root.DCPreviewAssets.name(item.inner, item.multi),
            tx,
            ty,
            width * motion.tail.size,
            height * motion.tail.size,
            skin,
          )
        )
          sprite(c, skin, null, fallback, tx, ty, width * motion.tail.size, height * motion.tail.size);
      }
      if (hold || fake)
        root.DCPreviewAssets.draw(
          c,
          root.DCPreviewAssets.name(item.inner, item.multi),
          x,
          y,
          width * motion.head.size,
          height * motion.head.size,
          skin,
        );
      else if (
        !root.DCWebSettings?.drawCursor(c, x, y, width * motion.head.size, height * motion.head.size, {
          slot: item.inner ? (item.multi ? 'innerMulti' : 'inner') : item.multi ? 'multi' : 'tap',
        })
      )
        sprite(
          c,
          skin,
          headTex || (!item.inner ? (item.multi ? 'guangbiaob.png' : 'guangbiaoa.png') : fallback),
          fallback,
          x,
          y,
          width * motion.head.size,
          height * motion.head.size,
        );
      c.restore();
    }
    for (const position of Object.keys(angles))
      P.drawEffects(c, skin, l, P.effectDescriptor(skin, l, position), engine.recent(time, position), time, {
        playing,
        hitFx,
        auto,
      });
    P.drawCombo(c, skin, l, engine.hitCount(time), { auto, comboPosition: prefs.comboPosition || 'center' });
    if (labels) {
      c.textAlign = 'left';
      c.font = Math.max(9, g.side * 0.023) + 'px sans-serif';
      c.fillStyle = '#cbd5e1';
      c.fillText('秀谱 · 经典皮肤 / 官方内圈', 14, h - 10);
      c.textAlign = 'right';
      c.fillText(
        '流速 ' + Number(engine.speed).toFixed(1) + ' · ' + engine.flight.toFixed(3) + 's',
        w - 14,
        h - 10,
      );
    }
  }
  function finalize(engine) {
    engine.eventsById = new Map(engine.events.map((i) => [i.n.id, i]));
    return engine;
  }
  function create(source, speed, prefs, unitIndex) {
    const engine = finalize(new Engine(source, speed, prefs, unitIndex));
    if (typeof Image !== 'undefined') {
      loadSprites().catch(() => {});
      root.DCPreviewAssets?.load().catch(() => {});
    }
    return engine;
  }
  async function loadSprites() {
    if (spritePromise) return spritePromise;
    const names = [
      ...Array.from({ length: 8 }, (_, i) => 'cursor' + (i + 1) + '.png'),
      ...['a', 'b', 'c', 'd'].map((x) => 'changan' + x + '.png'),
      'long.png',
    ];
    spritePromise = Promise.all(
      names.map(
        (name) =>
          new Promise((resolve) => {
            const image = new Image(),
              timer = setTimeout(() => resolve(false), 6000);
            image.onload = () => {
              clearTimeout(timer);
              sprites.set(name, image);
              resolve(true);
            };
            image.onerror = () => {
              clearTimeout(timer);
              resolve(false);
            };
            image.src = 'assets/show/' + name;
          }),
      ),
    ).then(() => ({ loaded: sprites.size, total: names.length }));
    return spritePromise;
  }

  root.DCShowPreview = {
    geometry,
    angles,
    flights,
    beforeTime,
    makeControls,
    Engine,
    create,
    slidePolygon,
    draw,
    drawSprite,
    sprite,
    loadSprites,
    sprites,
  };
})(typeof window === 'undefined' ? globalThis : window);
