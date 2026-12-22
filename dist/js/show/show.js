'use strict';
(function (root) {
  const C = root.DCCore,
    A = root.DCAccountCore,
    enc = (s) => new TextEncoder().encode(s),
    dec = (b) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b),
    NUM = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
  function rational(value) {
    const parts = String(value).split('.'),
      whole = Number(parts[0] || 0),
      fraction = parts[1] || '';
    if (fraction.length > 12) return C.beatArray(Number(value));
    let d = 10 ** fraction.length,
      n = Number(fraction) || 0;
    const gcd = (a, b) => (b ? gcd(b, a % b) : a),
      g = gcd(n, d);
    return [whole, n / g, d / g];
  }
  function parseTXT(raw, { bpm = 120, beginSeconds = 0, slot = 105, level = null } = {}) {
    if (!Number.isInteger(slot) || slot < 101 || slot > 105) throw Error('当前仅识别官方秀谱槽位 101–105');
    if (typeof raw !== 'string' || raw.length > 8 * 1024 * 1024) throw Error('秀谱文本超过限制');
    if (!(bpm > 0 && bpm <= 2000) || !Number.isFinite(beginSeconds))
      throw Error('秀谱缺少可靠的 BPM / 首音符时间');
    const events = [],
      lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
    let previous = null;
    const normal = new RegExp('^([1-6A-F]+)(?:([LR])(' + NUM + '))?-(' + NUM + ')(?:-(' + NUM + '))?$'),
      follow = new RegExp('^0([LR])(' + NUM + ')-(' + NUM + ')$');
    for (const [index, line] of lines.entries()) {
      const text = line.trim().replace(/\s+/g, '');
      if (!text) {
        previous = null;
        continue;
      }
      const continuation = text.match(follow),
        match = text.match(normal);
      let event = { id: 'line-' + (index + 1), sourceLine: index + 1, rawLine: line };
      if (continuation && previous?.kind === 'slide' && previous.positions.every((p) => /[1-6]/.test(p))) {
        const end = +continuation[3];
        if (
          !Number.isFinite(end) ||
          end > 100000 ||
          end < C.beatValue(previous.end) ||
          !Number.isFinite(+continuation[2])
        ) {
          event.kind = 'unknown';
          event.reason = '续段终点早于起点';
        } else
          Object.assign(event, {
            kind: 'slide',
            positions: previous.positions,
            beat: previous.end,
            end: rational(continuation[3]),
            direction: continuation[1],
            angle: +continuation[2],
            rotationBefore: previous.rotationBefore + (previous.direction === 'L' ? -1 : 1) * previous.angle,
            chainId: previous.chainId,
            previousSegmentId: previous.id,
            segmentIndex: previous.segmentIndex + 1,
            continuation: true,
          });
      } else if (match && match[1].length <= 12 && new Set(match[1]).size === match[1].length) {
        const beat = +match[4],
          end = match[5] === undefined ? null : +match[5];
        if (
          !Number.isFinite(beat) ||
          beat > 100000 ||
          (end !== null && (!Number.isFinite(end) || end > 100000 || end < beat)) ||
          (match[2] && (end === null || !Number.isFinite(+match[3]) || /[A-F]/.test(match[1])))
        ) {
          event.kind = 'unknown';
          event.reason = '时间或滑条语法不完整';
        } else
          Object.assign(event, {
            kind: match[2] ? 'slide' : end === null ? 'tap' : 'hold',
            positions: [...match[1]],
            beat: rational(match[4]),
            end: end === null ? null : rational(match[5]),
            ...(match[2]
              ? {
                  direction: match[2],
                  angle: +match[3],
                  rotationBefore: 0,
                  chainId: event.id,
                  previousSegmentId: null,
                  segmentIndex: 0,
                }
              : {}),
          });
      } else {
        event.kind = 'unknown';
        event.reason = continuation ? '续段缺少相邻滑条' : '尚未识别的语法，保留原文';
      }
      events.push(event);
      previous = event;
    }
    if (events.length > 200000) throw Error('秀谱事件过多');
    return {
      format: 'dc-show-chart-1',
      mode: 'show',
      slot,
      level,
      bpm,
      timings: [],
      offset: -beginSeconds * 1000,
      audioBeat: 0,
      rawTXT: raw,
      events,
    };
  }
  const OUTER = ['1', '2', '3', '6', '5', '4'],
    INNER = ['A', 'B', 'C', 'D', 'E', 'F'];
  function stackBig(value = 1) {
    try {
      const s = String(value);
      if (!/^\d{1,1000}$/.test(s) || BigInt(s) < 1n) throw 0;
      return BigInt(s);
    } catch {
      throw Error('堆叠次数必须是正整数');
    }
  }
  function stackValue(value) {
    const n = typeof value === 'bigint' ? value : stackBig(value);
    return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString();
  }
  function unitValue(n) {
    return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString();
  }
  function beat(value) {
    const array = Array.isArray(value) ? C.clone(value) : C.beatArray(Number(value));
    const n = C.beatValue(array);
    if (!Number.isFinite(n) || n < 0 || n > 100000) throw Error('秀谱拍数超出范围');
    return array;
  }
  function readBeat(value) {
    if (Array.isArray(value)) return beat(value);
    const text = String(value).trim(),
      numeric = C.parseBeat(text),
      m = text.match(/^\[?\s*(-?\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]?$/);
    if (numeric < 0) throw Error('拍数不能小于 0');
    return beat(m ? m.slice(1).map(Number) : rational(text));
  }
  function slideKey(item) {
    return JSON.stringify([
      item.position,
      C.beatValue(item.beat),
      item.segments.map((s) => [s.direction, Number(s.angle), C.beatValue(s.end)]),
    ]);
  }
  function normalizeShownotes(input = []) {
    if (!Array.isArray(input) || input.length > 200000) throw Error('shownotes 数量无效');
    const ids = new Set(),
      out = [],
      slides = new Map();
    for (const original of input) {
      const n = C.clone(original);
      n.id = String(n.id || C.uid());
      if (ids.has(n.id)) n.id = C.uid();
      ids.add(n.id);
      n.beat = beat(n.beat);
      if (n.kind === 'slide') {
        if (!OUTER.includes(String(n.position))) throw Error('滑条只能位于外圈 1–6');
        n.position = String(n.position);
        if (!Array.isArray(n.segments) || !n.segments.length || n.segments.length > 200000)
          throw Error('滑条必须包含连续的分段');
        let start = C.beatValue(n.beat);
        n.segments = n.segments.map((s) => {
          const end = beat(s.end),
            angle = Number(s.angle);
          if (
            !['L', 'R'].includes(s.direction) ||
            !Number.isFinite(angle) ||
            angle < 0 ||
            angle > 360000 ||
            C.beatValue(end) < start
          )
            throw Error('滑条方向、角度或时间无效');
          start = C.beatValue(end);
          return { ...s, id: s.id || C.uid(), direction: s.direction, angle, end };
        });
        n.stack = stackValue(n.stack ?? 1);
        const key = slideKey(n);
        if (slides.has(key)) {
          const first = slides.get(key);
          first.stack = stackValue(stackBig(first.stack) + stackBig(n.stack));
          continue;
        }
        slides.set(key, n);
      } else {
        if (!INNER.includes(n.position) || !['tap', 'hold'].includes(n.kind))
          throw Error('内圈音符只能位于 A–F');
        n.end = n.end === null || n.end === undefined ? null : beat(n.end);
        if (n.end && C.beatValue(n.end) < C.beatValue(n.beat)) throw Error('长条结束不能早于开始');
        n.kind = n.end === null ? 'tap' : 'hold';
      }
      out.push(n);
    }
    return out;
  }
  function splitEvents(source) {
    const notes = [],
      shownotes = [],
      unknown = [];
    const chains = new Map();
    for (const e of source.events || []) {
      if (e.kind === 'unknown') {
        unknown.push({ rawLine: e.rawLine, sourceLine: e.sourceLine });
        continue;
      }
      if (e.kind === 'slide') {
        for (const position of e.positions) {
          const key = (e.chainId || e.id) + ':' + position;
          if (!e.continuation || !chains.has(key)) {
            const item = {
              id: C.uid(),
              kind: 'slide',
              position,
              beat: C.clone(e.beat),
              segments: [],
              stack: 1,
            };
            chains.set(key, item);
            shownotes.push(item);
          }
          chains.get(key).segments.push({
            id: C.uid(),
            direction: e.direction,
            angle: Number(e.angle),
            end: C.clone(e.end),
          });
        }
        continue;
      }
      for (const position of e.positions) {
        if (OUTER.includes(position))
          notes.push({
            id: C.uid(),
            lane: Number(position) - 1,
            beat: C.beatValue(e.beat),
            end: e.end === null ? null : C.beatValue(e.end),
          });
        else
          shownotes.push({
            id: C.uid(),
            kind: e.end === null ? 'tap' : 'hold',
            position,
            beat: C.clone(e.beat),
            end: e.end === null ? null : C.clone(e.end),
          });
      }
    }
    return { notes, shownotes: normalizeShownotes(shownotes), unknown };
  }
  function rawChart(source) {
    if (source.showDataVersion === 2 || Array.isArray(source.shownotes)) {
      return {
        ...C.clone(source),
        mode: 'show',
        readOnly: false,
        showDataVersion: 2,
        originalTXT: source.originalTXT || source.rawTXT || '',
        originalSV: source.originalSV || source.rawSV || '',
        showSlot: Number(source.showSlot || source.slot || 105),
        showLevelUnknown: source.level === null || source.showLevelUnknown === true,
        notes: (source.notes || []).map((n) => ({
          ...n,
          id: n.id || C.uid(),
          lane: Number(n.lane ?? n.column),
          beat: Array.isArray(n.beat) ? C.beatValue(n.beat) : Number(n.beat),
          end:
            n.end === null || n.end === undefined
              ? null
              : Array.isArray(n.end)
                ? C.beatValue(n.end)
                : Number(n.end),
        })),
        shownotes: normalizeShownotes(source.shownotes || []),
      };
    }
    const data = source.events
        ? source
        : parseTXT(source.rawTXT || '', {
            bpm: Number(source.bpm),
            beginSeconds: -Number(source.offset || 0) / 1000,
            slot: Number(source.slot || 105),
            level: source.level ?? null,
          }),
      split = splitEvents(data);
    return {
      ...C.clone(source),
      ...split,
      mode: 'show',
      readOnly: false,
      showDataVersion: 2,
      showSlot: Number(source.slot || 105),
      showLevelUnknown: source.level === null,
      originalTXT: source.rawTXT || '',
      originalSV: source.rawSV || '',
    };
  }
  function normalizeChart(input) {
    let c = input;
    if (!Array.isArray(c.shownotes) || c.showDataVersion !== 2) {
      const legacy = c.showSource
        ? { ...c.showSource, name: c.name || c.showSource.name, creator: c.creator || c.showSource.creator }
        : c;
      c = {
        ...c,
        ...rawChart(legacy),
        id: c.id,
        filename: c.filename,
        bpm: c.bpm,
        offset: c.offset,
        audioBeat: c.audioBeat || 0,
        timings: c.timings || legacy.timings || [],
        effects: c.effects || legacy.effect || legacy.effects || [],
        audioName: c.audioName || legacy.audioName || '',
        backgroundName: c.backgroundName || legacy.backgroundName || '',
      };
    }
    c.shownotes = normalizeShownotes(c.shownotes);
    c.showSlot = Number(c.showSlot || 101 + Number(c.tier || 0));
    if (!Number.isInteger(c.showSlot) || c.showSlot < 101 || c.showSlot > 105)
      throw Error('秀谱档位必须为 101–105');
    c.mode = 'show';
    c.readOnly = false;
    c.showDataVersion = 2;
    delete c.showSource;
    return c;
  }
  function eventsOf(input) {
    if (Array.isArray(input.events) && !Array.isArray(input.shownotes)) return C.clone(input.events);
    const events = [];
    for (const n of input.notes || [])
      events.push({
        id: n.id,
        kind: n.end === null ? 'tap' : 'hold',
        positions: [String(n.lane + 1)],
        beat: C.beatArray(n.beat),
        end: n.end === null ? null : C.beatArray(n.end),
      });
    for (const n of input.shownotes || []) {
      if (n.kind !== 'slide') {
        events.push({
          id: n.id,
          kind: n.kind,
          positions: [n.position],
          beat: C.clone(n.beat),
          end: n.end === null ? null : C.clone(n.end),
        });
        continue;
      }
      let start = C.clone(n.beat),
        rotation = 0;
      for (const [index, s] of n.segments.entries()) {
        events.push({
          id: n.id + ':' + index,
          kind: 'slide',
          positions: [n.position],
          beat: start,
          end: C.clone(s.end),
          direction: s.direction,
          angle: s.angle,
          rotationBefore: rotation,
          chainId: n.id,
          previousSegmentId: index ? n.id + ':' + (index - 1) : null,
          segmentIndex: index,
          continuation: index > 0,
          stack: n.stack,
        });
        rotation += (s.direction === 'L' ? -1 : 1) * s.angle;
        start = C.clone(s.end);
      }
    }
    for (const [i, u] of (input.unknown || []).entries())
      events.push({ id: 'unknown-' + i, kind: 'unknown', ...u });
    return events;
  }
  function timeChart(input) {
    return {
      bpm: Number(input.bpm),
      offset: Number(input.offset) || 0,
      audioBeat: Number(input.audioBeat) || 0,
      timings: input.timings || [],
      effects: input.effects || input.effect || [],
    };
  }
  function totalUnits(input, prefs) {
    if (root.DCUnits) return root.DCUnits.total(input, prefs);
    let ch = input;
    if (input.events && !input.shownotes) ch = { ...input, ...splitEvents(input) };
    const timing = timeChart(ch),
      nodes = [{ beat: 0, bpm: timing.bpm, time: 0 }];
    for (const t of timing.timings) {
      const previous = nodes.at(-1);
      nodes.push({
        beat: t.beat,
        bpm: t.bpm,
        time: previous.time + ((t.beat - previous.beat) * 60) / previous.bpm,
      });
    }
    const seconds = (b) => {
        let low = 0,
          high = nodes.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (nodes[middle].beat <= b) low = middle + 1;
          else high = middle;
        }
        const node = nodes[Math.max(0, low - 1)];
        return node.time + ((b - node.beat) * 60) / node.bpm;
      },
      count = (start, end) => BigInt(1 + Math.floor(Math.max(0, seconds(end) - seconds(start)) * 5 + 1e-9));
    let total = 0n;
    for (const n of ch.notes || []) {
      if (n.end === n.beat) continue;
      total += n.end === null ? 1n : count(n.beat, n.end);
    }
    for (const n of ch.shownotes || []) {
      if (n.kind === 'slide') {
        const end = n.segments.at(-1).end;
        total += count(C.beatValue(n.beat), C.beatValue(end)) * stackBig(n.stack);
      } else if (n.end === null) total++;
      else if (C.beatValue(n.end) !== C.beatValue(n.beat))
        total += count(C.beatValue(n.beat), C.beatValue(n.end));
    }
    return unitValue(total);
  }
  function stats(input) {
    let outer = 0,
      inner = 0,
      fake = 0,
      slides = 0n,
      chains = 0n,
      unknown = 0;
    const model = input.events && !input.shownotes ? { ...input, ...splitEvents(input) } : input;
    for (const n of model.notes || []) {
      outer++;
      if (n.end === n.beat) fake++;
    }
    for (const n of model.shownotes || []) {
      if (n.kind === 'slide') {
        chains += stackBig(n.stack);
        slides += BigInt(n.segments.length) * stackBig(n.stack);
      } else {
        inner++;
        if (n.end && C.beatValue(n.end) === C.beatValue(n.beat)) fake++;
      }
    }
    unknown = (model.unknown || []).length;
    return {
      outer,
      inner,
      fake,
      slides: unitValue(slides),
      slideChains: unitValue(chains),
      unknown,
      units: totalUnits(model),
    };
  }
  function carrier(source) {
    const data = rawChart(source),
      effects = source.effect || source.effects || [],
      maxBeat = eventsOf(data).reduce(
        (max, e) => (e.kind === 'unknown' ? max : Math.max(max, C.beatValue(e.end || e.beat))),
        0,
      );
    return C.validateChart({
      ...data,
      id: source.id || C.uid(),
      filename: source.filename || 'show-' + data.showSlot + '.json',
      name: source.name || '秀谱 ' + data.showSlot,
      creator: source.creator || '',
      level: source.level ?? 1,
      tier: data.showSlot - 101,
      bpm: Number(source.bpm),
      offset: Number(source.offset) || 0,
      audioBeat: Number(source.audioBeat) || 0,
      timings: source.timings || [],
      effects: effects.filter((e) => C.beatValue(e.beat) >= 0),
      legacyEffects: effects.filter((e) => C.beatValue(e.beat) < 0),
      beats: Math.max(16, maxBeat + 4),
      audioName: source.audioName || '',
      backgroundName: source.backgroundName || '',
    });
  }
  function fromCarrier(chart) {
    const ch = chart.mode === 'show' ? chart : carrier(chart);
    return {
      format: 'dc-show-chart-2',
      showDataVersion: 2,
      mode: 'show',
      id: ch.id,
      name: ch.name,
      creator: ch.creator,
      slot: ch.showSlot,
      showSlot: ch.showSlot,
      level: ch.showLevelUnknown ? null : ch.level,
      bpm: ch.bpm,
      offset: ch.offset,
      audioBeat: ch.audioBeat || 0,
      timings: C.clone(ch.timings || []),
      effects: [...C.clone(ch.legacyEffects || []), ...C.clone(ch.effects || [])],
      notes: C.clone(ch.notes || []),
      shownotes: C.clone(ch.shownotes || []),
      unknown: C.clone(ch.unknown || []),
      originalTXT: ch.originalTXT || '',
      originalSV: ch.originalSV || '',
      audioName: ch.audioName || '',
      backgroundName: ch.backgroundName || '',
      titleImage: ch.titleImage || '',
      rawMC: C.clone(ch.rawMC || {}),
    };
  }
  function previewSource(chart) {
    const source = fromCarrier(chart);
    return { ...source, events: eventsOf(chart) };
  }
  function classicProjection(input, { name = '秀谱 · 经典六键投影', creator = '' } = {}) {
    const model = input.events && !input.shownotes ? { ...input, ...splitEvents(input) } : rawChart(input),
      effects = model.effects || model.effect || [],
      shift = Math.max(0, -Math.min(0, ...effects.map((e) => C.beatValue(e.beat)))),
      notes = (model.notes || []).map((n) => ({
        ...C.clone(n),
        id: C.uid(),
        beat: n.beat + shift,
        end: n.end === null ? null : n.end + shift,
      })),
      omitted =
        model.shownotes.reduce((sum, n) => sum + (n.kind === 'slide' ? Number(stackBig(n.stack)) : 1), 0) +
        (model.unknown || []).length;
    const ch = C.validateChart({
      id: C.uid(),
      name,
      creator,
      level: model.level ?? 1,
      bpm: model.bpm,
      timings: (model.timings || []).map((t) => ({ ...t, beat: t.beat + shift })),
      offset: (Number(model.offset) || 0) + (shift * 60000) / model.bpm,
      audioBeat: model.audioBeat || 0,
      effects: effects.map((e) => ({ ...e, beat: C.beatArray(C.beatValue(e.beat) + shift) })),
      notes,
      audioName: model.audioName || '',
      backgroundName: model.backgroundName || '',
      rawMC: {
        ...(model.rawMC || {}),
        meta: { ...model.rawMC?.meta, mode: 0, mode_ext: { column: 6 } },
        extra: { ...model.rawMC?.extra, dc_show_v2: fromCarrier(carrier(model)) },
        note: [],
      },
    });
    return { chart: ch, omitted };
  }
  function manifest(song, charts) {
    return { format: 'dc-show-package-2', version: 2, song: C.clone(song), charts: charts.map(fromCarrier) };
  }
  function encodeChart(input) {
    const ch = input.mode === 'show' && input.showDataVersion === 2 ? input : carrier(input),
      source = fromCarrier(ch),
      out = {
        ...source,
        notes: source.notes.map((n) => ({
          ...n,
          beat: C.beatArray(n.beat),
          end: n.end === null ? null : C.beatArray(n.end),
        })),
        effect: C.clone(source.effects),
      };
    delete out.effects;
    return out;
  }
  function packageEntries(song, charts, folder = '') {
    const files = [],
      m = { format: 'dc-show-package-2', version: 2, song: C.clone(song), charts: [] };
    for (const [i, ch] of charts.entries()) {
      const filename = 'show-' + (ch.showSlot || ch.slot || 105) + '-' + i + '.json';
      files.push({ name: folder + filename, data: enc(JSON.stringify(encodeChart(ch), null, 2)) });
      m.charts.push({ filename });
    }
    files.push({ name: folder + 'dc-show.json', data: enc(JSON.stringify(m, null, 2)) });
    return files;
  }
  /* Plain decimal text: String() would print tiny values as 3.3e-7, which TXT readers reject. */
  function decimal(value) {
    const text = value.toFixed(8).replace(/\.?0+$/, '');
    return text === '-0' || text === '' ? '0' : text;
  }
  function serializeTXT(input, { maxLines = 200000, merge = true } = {}) {
    const ch = input.events && !input.shownotes ? { ...input, ...splitEvents(input) } : rawChart(input),
      rows = [],
      timing = timeChart(ch),
      convert = (b) => (C.rawTime(timing, b) * timing.bpm) / 60,
      fmt = (b) => decimal(convert(b)),
      // A hold shorter than the printed precision must not turn into a fake note (same start and end).
      span = (from, to) => {
        const a = fmt(from),
          b = fmt(to);
        return a === b && to > from ? a + '-' + decimal(convert(from) + 1e-8) : a + '-' + b;
      },
      add = (row) => {
        if (rows.length >= maxLines) throw Error('TXT 堆叠展开超过 200000 行；请用 ZIP 保留未展开的堆叠次数');
        rows.push(row);
      };
    const groups = new Map();
    for (const n of ch.notes || []) {
      const key = n.end === null ? fmt(n.beat) : span(n.beat, n.end);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(String(n.lane + 1));
    }
    for (const n of ch.shownotes || [])
      if (n.kind !== 'slide') {
        const key = n.end === null ? fmt(C.beatValue(n.beat)) : span(C.beatValue(n.beat), C.beatValue(n.end));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(n.position);
      }
    for (const [key, positions] of groups)
      if (merge) add(positions.join('') + '-' + key);
      else for (const position of positions) add(position + '-' + key);
    for (const n of ch.shownotes || [])
      if (n.kind === 'slide') {
        const times = stackBig(n.stack);
        if (times * BigInt(n.segments.length) > BigInt(maxLines - rows.length))
          throw Error('TXT 展开后的堆叠过大；请保存 ZIP');
        for (let copy = 0n; copy < times; copy++) {
          const first = n.segments[0];
          add(
            n.position +
              first.direction +
              first.angle +
              '-' +
              fmt(C.beatValue(n.beat)) +
              '-' +
              fmt(C.beatValue(first.end)),
          );
          for (const s of n.segments.slice(1))
            add('0' + s.direction + s.angle + '-' + fmt(C.beatValue(s.end)));
        }
      }
    for (const u of ch.unknown || []) add(u.rawLine);
    return rows.join('\n');
  }
  function txtPack(m, originalFiles = [], { includeSV = false, merge = true } = {}) {
    const files = [],
      copy = C.clone(m),
      names = new Set();
    copy.format = 'dc-show-package-2';
    copy.version = 2;
    copy.charts = copy.charts.map((input, i) => {
      const ch = carrier(input),
        source = fromCarrier(ch);
      let stem = root.DCProject.fileName(copy.song.title) + '-' + String(ch.level) + '-show-' + ch.showSlot;
      if (names.has(stem)) stem += '-' + i;
      names.add(stem);
      source.txtFile = stem + '.txt';
      source.rawTXT = serializeTXT(ch, { merge });
      files.push({ name: source.txtFile, data: enc(source.rawTXT) });
      if (includeSV) {
        const rows = source.effects
          .filter((e) => 'scroll' in e)
          .map((e) => decimal((C.rawTime(ch, C.beatValue(e.beat)) * ch.bpm) / 60) + ',' + e.scroll)
          .join('\n');
        source.svFile = stem + '-sv.txt';
        files.push({ name: source.svFile, data: enc(rows) });
      } else {
        delete source.svFile;
        delete source.rawSV;
      }
      return {
        ...encodeChart(carrier(source)),
        txtFile: source.txtFile,
        rawTXT: source.rawTXT,
        ...(source.svFile ? { svFile: source.svFile } : {}),
      };
    });
    files.push({ name: 'dc-show.json', data: enc(JSON.stringify(copy, null, 2)) });
    return files;
  }
  function readPackage(files) {
    const item = files.find((f) => f.name === 'dc-show.json');
    if (!item) throw Error('缺少秀谱清单');
    const m = JSON.parse(dec(item.data));
    if (
      !['dc-show-package-1', 'dc-show-package-2'].includes(m.format) ||
      !Array.isArray(m.charts) ||
      !m.charts.length ||
      m.charts.length > 50
    )
      throw Error('秀谱清单无效');
    const charts = m.charts.map((entry) => {
      let data = entry;
      if (entry.filename) {
        const f = files.find((f) => f.name === entry.filename);
        if (!f) throw Error('缺少秀谱 JSON：' + entry.filename);
        data = JSON.parse(dec(f.data));
      }
      if (data.showDataVersion === 2 || Array.isArray(data.shownotes)) return fromCarrier(carrier(data));
      return fromCarrier(
        carrier({
          ...data,
          ...parseTXT(data.rawTXT, {
            bpm: Number(data.bpm),
            beginSeconds: -Number(data.offset || 0) / 1000,
            slot: Number(data.slot),
            level: data.level,
          }),
          timings: data.timings || [],
          effects: data.effect || data.effects || [],
        }),
      );
    });
    return { ...m, charts };
  }
  function upgrade(input) {
    const c = C.clone(input);
    c.mode = 'show';
    c.readOnly = false;
    c.showLevelUnknown = false;
    c.showDataVersion = 2;
    c.showSlot = 101 + Number(c.tier || 0);
    c.shownotes = normalizeShownotes(c.showBackup?.shownotes || []);
    c.unknown = C.clone(c.showBackup?.unknown || []);
    return C.validateChart(c);
  }
  function downgrade(input) {
    const c = C.clone(input);
    c.showBackup = {
      shownotes: C.clone(c.shownotes || []),
      unknown: C.clone(c.unknown || []),
      slot: c.showSlot,
    };
    c.mode = 'classic';
    c.readOnly = false;
    delete c.shownotes;
    delete c.showSource;
    delete c.showStats;
    return C.validateChart(c);
  }
  function hasMultiPress(input) {
    const notes = [...(input.notes || []).map((n) => ({ beat: n.beat, end: n.end }))];
    for (const n of input.shownotes || [])
      if (n.kind !== 'slide')
        notes.push({ beat: C.beatValue(n.beat), end: n.end === null ? null : C.beatValue(n.end) });
    const times = new Map();
    for (const n of notes) {
      if (n.end === n.beat) continue;
      const key = n.beat.toFixed(8);
      if (!times.has(key)) times.set(key, []);
      times.get(key).push(n);
    }
    const active = [];
    for (const [key, starts] of [...times].sort((a, b) => Number(a[0]) - Number(b[0]))) {
      const now = Number(key);
      for (let i = active.length - 1; i >= 0; i--) if (active[i] <= now + 1e-8) active.splice(i, 1);
      if (active.length + starts.length >= 3) return true;
      for (const n of starts) if (n.end !== null && n.end > now) active.push(n.end);
    }
    return false;
  }
  async function makePackage(info, getResource, progress = () => {}) {
    const support = A.packageSupport(info);
    if (!support.show.length) throw Error('官方没有返回秀谱文件');
    if (support.show.length > 50) throw Error('秀谱档位过多');
    const files = [],
      charts = [],
      cache = new Map(),
      warnings = [],
      source = info.ListFile || [];
    let total = 0;
    async function read(entry, label, optional = false, fallback) {
      const url = A.mediaURL(entry?.Url);
      if (url && cache.has(url)) return cache.get(url);
      try {
        const result = await A.remoteFile(entry, getResource, {
            label,
            fallback,
            max: [1, 5].includes(+entry.FileType) ? 8 * 1024 * 1024 : 100 * 1024 * 1024,
          }),
          data = result.data;
        total += data.length;
        if (total > 150 * 1024 * 1024) throw Error('秀谱保真包超过 150 MB');
        const ext = new URL(result.url).pathname.match(/\.([a-z0-9]{1,8})$/i)?.[1] || 'bin',
          file = { name: 'original/resource-' + (cache.size + 1) + '.' + ext, data };
        cache.set(url || result.url, file);
        files.push(file);
        return file;
      } catch (err) {
        if (!optional || err.name === 'AbortError') throw err;
        warnings.push(err.message);
        if (url) cache.set(url, null);
        return null;
      }
    }

    for (const [index, entry] of support.show.entries()) {
      const slot = +entry.MusicLev,
        txt = await read(entry, '秀谱槽位 ' + slot + ' TXT'),
        difficulty = A.difficulties(info).find((d) => d.slot === slot),
        chart = parseTXT(dec(txt.data), {
          bpm: +info.BPM,
          beginSeconds: +info.BeginSeconds,
          slot,
          level: difficulty?.level ?? null,
        });
      chart.name = difficulty?.text || '秀谱 ' + slot;
      chart.txtFile = txt.name;
      for (const [type, key] of [
        [2, 'audioName'],
        [3, 'backgroundName'],
        [4, 'titleImage'],
        [5, 'svFile'],
      ]) {
        const media =
          source.find((f) => +f.FileType === type && +f.MusicLev === slot) ||
          (type !== 5 ? source.find((f) => +f.FileType === type) : null);
        if (media || (type === 3 && (info.PicPath || info.ResourcePath))) {
          const file = await read(
            media || { FileType: 3 },
            { 2: '歌曲音频', 3: '歌曲曲绘（背景图）', 4: '标题图', 5: '秀谱变速 SV' }[type],
            type !== 5,
            type === 3 ? [info.PicPath, info.ResourcePath] : undefined,
          );
          if (!file) continue;
          chart[key] = file.name;
          if (type === 5) {
            chart.rawSV = dec(file.data);
            try {
              chart.effects = root.DCFormats.parseSV(chart.rawSV).map((n) => ({
                beat: C.beatArray(n.relative),
                scroll: n.scroll,
              }));
            } catch {
              chart.effects = [];
            }
          }
        }
      }
      charts.push(chart);
      progress((index + 1) / support.show.length);
    }
    const manifest = {
      format: 'dc-show-package-1',
      version: 1,
      song: { title: A.name(info), artist: String(info.OwnerName || '') },
      source: { musicId: A.musicId(info) },
      charts,
    };
    files.push({ name: 'dc-show.json', data: enc(JSON.stringify(manifest, null, 2)) });
    return { manifest, files, warnings, blob: C.zipStore(files) };
  }
  root.DCShow = {
    OUTER,
    INNER,
    rational,
    parseTXT,
    stats,
    totalUnits,
    normalizeShownotes,
    normalizeChart,
    readBeat,
    splitEvents,
    eventsOf,
    rawChart,
    carrier,
    fromCarrier,
    previewSource,
    manifest,
    encodeChart,
    packageEntries,
    serializeTXT,
    classicProjection,
    makePackage,
    readPackage,
    txtPack,
    upgrade,
    downgrade,
    hasMultiPress,
    slideKey,
    stackBig,
    stackValue,
  };
})(typeof window === 'undefined' ? globalThis : window);
