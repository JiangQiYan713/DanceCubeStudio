/* Drawing the falling-note editor canvas and its coordinate helpers. */
'use strict';
function geometry() {
  const r = $('editorCanvas').getBoundingClientRect(),
    left = isShow()
      ? Math.min(80, r.width * 0.18)
      : r.width < 360
        ? 78
        : deviceKind() === 'phone'
          ? 76
          : r.width < 300
            ? 55
            : 100,
    right = isShow() ? 12 : deviceKind() === 'phone' ? 12 : r.width < 300 ? 12 : 15;
  return {
    w: r.width,
    h: r.height,
    left,
    right,
    lw: (r.width - left - right) / 6,
    px: (112 * settings().zoom) / 100,
  };
}
function viewBottom() {
  if (session.view.bottomBeat == null) {
    const g = geometry();
    session.view.bottomBeat = C.timeToBeat(chart(), position) - (g.h - g.h * settings().lineRatio) / g.px;
  }
  return session.view.bottomBeat;
}
function noteY(beat, g) {
  return g.h - (beat - viewBottom()) * g.px;
}
function screenBeat(y, g) {
  return viewBottom() + (g.h - y) / g.px;
}
function minBottom() {
  const g = geometry();
  return -16 - (g.h - g.h * settings().lineRatio) / g.px;
}
function scrollValue() {
  return C.clamp(((viewBottom() - minBottom()) / (maxBottom() - minBottom())) * 1000, 0, 1000);
}
function maxBottom() {
  return Math.max(4, chart().beats, C.timeToBeat(chart(), totalSeconds()) + 8);
}
function bandAmplitude(f) {
  if (!f || !analysis) return 0;
  const s = settings(),
    lo = Math.min(s.freqLow, s.freqHigh),
    hi = Math.max(s.freqLow, s.freqHigh);
  let total = 0;
  for (let i = 0; i < f.bands.length; i++)
    if (analysis.bandCenters[i] >= lo && analysis.bandCenters[i] <= hi) total += f.bands[i] ** 2;
  return Math.sqrt(total);
}
function drawAnalysis(c, g) {
  const p = settings(),
    ch = chart(),
    bottom = viewBottom(),
    h = g.h,
    last = screenBeat(0, g);
  c.save();
  if (analysis && (p.waveform || p.frequency)) {
    const width = g.left > 60 ? 48 : 23,
      center = width / 2 + 3,
      gain = 10 ** (p.waveGain / 20);
    for (let y = 1; y < h; y += 2) {
      const t = C.beatToTime(ch, screenBeat(y, g));
      if (t < 0 || t > analysis.duration) continue;
      const f = analysis.frames[Math.floor(t / analysis.hop)];
      if (!f) continue;
      let amp = p.frequency ? bandAmplitude(f) * 4 : f.rms * 2.8;
      amp = C.clamp(amp * gain, 0, 1);
      const a = (amp * width) / 2;
      c.fillStyle = p.frequency ? '#a181c5' : '#84b8c9';
      c.globalAlpha = 0.75;
      c.fillRect(center - a, y, Math.max(0.6, a * 2), 1.4);
      if (p.waveform && p.frequency) {
        c.fillStyle = '#8cc6bf';
        c.globalAlpha = 0.6;
        const b = (C.clamp(f.rms * gain * 2.8, 0, 1) * width) / 2;
        c.fillRect(center - b, y + 1, Math.max(0.5, b * 2), 0.6);
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = palette.muted;
    c.font = '6px sans-serif';
    c.textAlign = 'center';
    c.fillText('dB / Hz', center, h - 7);
  }
  if (analysis) {
    const visibleStart = C.beatToTime(ch, Math.max(-16, bottom)),
      visibleEnd = C.beatToTime(ch, last);
    if (p.sections || p.repeats)
      for (const s of analysis.sections) {
        if (s.end < visibleStart || s.start > visibleEnd) continue;
        const sy = noteY(C.timeToBeat(ch, s.start), g),
          ey = noteY(C.timeToBeat(ch, s.end), g);
        c.globalAlpha = 0.2;
        c.fillStyle = s.color;
        c.fillRect(g.left - 3, ey, 3, sy - ey);
        c.globalAlpha = 1;
        if (p.repeats && s.repeat) {
          c.fillStyle = '#d2b671';
          c.font = '8px sans-serif';
          c.textAlign = 'left';
          c.fillText(s.repeat, 3, sy - 3);
        }
      }
    if (p.onsets) {
      const threshold = 0.88 - p.sensitivity * 0.007;
      for (const o of analysis.gridOnsets || []) {
        if (o.time < visibleStart || o.time > visibleEnd || o.strength < threshold) continue;
        const y = noteY(C.timeToBeat(ch, o.time), g);
        DCSettings.stroke(c, p, 'onset', 2, y, g.left - 30, y, 0.4 + o.strength * 0.6);
        if (o.strength > 0.5) {
          c.font = '7px monospace';
          c.fillStyle = '#e3c689';
          c.textAlign = 'left';
          c.fillText(o.label, 2, y - 2);
        }
      }
      c.globalAlpha = 1;
    }
  }
  c.restore();
}
function drawPreroll(c, g) {
  const top = C.clamp(noteY(0, g), 0, g.h),
    end = C.clamp(noteY(-16, g), 0, g.h);
  if (end <= top) return;
  c.save();
  c.fillStyle = 'rgba(128,128,128,.2)';
  c.fillRect(0, top, g.w, end - top);
  c.fillStyle = palette.muted;
  c.font = '9px sans-serif';
  c.textAlign = 'center';
  if (end - top > 28) c.fillText('预卷 · 禁止写入音符', g.left + (g.w - g.left - g.right) / 2, top + 18);
  c.restore();
}
function drawEditor() {
  if (!ready) return;
  if (isShow()) {
    drawShowEditor();
    return;
  }
  const { c, w, h } = setupCanvas($('editorCanvas')),
    g = geometry(),
    p = settings(),
    ch = chart(),
    order = C.LAYOUTS[p.layout],
    bottom = viewBottom();
  c.clearRect(0, 0, w, h);
  c.fillStyle = palette.grid;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) {
    c.fillStyle = i % 2 ? palette.laneB : palette.laneA;
    c.fillRect(g.left + i * g.lw, 0, g.lw, h);
    DCSettings.stroke(c, p, 'lane', g.left + i * g.lw, 0, g.left + i * g.lw, h);
  }
  DCSettings.stroke(c, p, 'lane', w - g.right, 0, w - g.right, h);
  DCSettings.stroke(c, p, 'center', g.left + g.lw * 3, 0, g.left + g.lw * 3, h);
  let step = 1 / p.snap;
  while (g.px * step < 6) step *= 2;
  const first = Math.ceil(Math.max(-16, bottom) / step) * step,
    last = screenBeat(0, g);
  c.font = p.rulerSize + 'px ui-monospace,monospace';
  c.textAlign = 'right';
  for (let beat = first; beat <= last + 0.00001; beat += step) {
    const y = noteY(beat, g),
      bar = Math.abs(beat / 4 - Math.round(beat / 4)) < 1e-5,
      whole = Math.abs(beat - Math.round(beat)) < 1e-5;
    DCSettings.stroke(c, p, DCSettings.keyForBeat(beat), g.left, y, w - g.right, y);
    if (p.rulerMode === 'bar' ? bar : whole) {
      c.fillStyle = p.rulerColor;
      c.fillText(
        p.rulerMode === 'bar'
          ? String(Math.floor(beat / 4) + 1).padStart(3, '0')
          : p.beatFormat === 'decimal'
            ? beat.toFixed(0)
            : '[' + C.beatParts(beat).join(',') + ']',
        g.left - 6,
        y - 4,
      );
    }
  }
  drawAnalysis(c, g);
  for (const t of ch.timings) {
    const y = noteY(t.beat, g);
    if (y < 0 || y > h) continue;
    DCSettings.stroke(c, p, 'bpm', g.left, y, w - g.right, y);
    c.fillStyle = DCSettings.line(p, 'bpm').color;
    c.textAlign = 'left';
    c.font = '8px sans-serif';
    c.fillText(t.bpm + ' BPM', g.left + 3, y - 3);
  }
  for (const e of ch.effects) {
    if (!('scroll' in e)) continue;
    const y = noteY(C.beatValue(e.beat), g);
    if (y < 0 || y > h) continue;
    DCSettings.stroke(c, p, 'effect', g.left, y, w - g.right, y);
    c.fillStyle = DCSettings.line(p, 'effect').color;
    c.textAlign = 'right';
    c.font = '8px sans-serif';
    c.fillText('×' + e.scroll, w - g.right - 4, y - 3);
  }
  function drawNote(n, ghost = false) {
    const col = order.indexOf(n.lane),
      x = g.left + (col + 0.5) * g.lw,
      y = noteY(n.beat, g),
      ey = n.end === null ? y : noteY(n.end, g),
      sz = Math.min(36, g.lw * 0.72);
    if ((y < -sz && ey < -sz) || (y > h + sz && ey > h + sz)) return;
    c.save();
    if (ghost) c.globalAlpha = 0.5;
    if (C.isFake(n)) c.globalAlpha *= DCPreview.FAKE_ALPHA;
    if (n.end !== null && !C.isFake(n)) {
      skin?.drawHold(c, skin.config('note-' + (n.lane + 1)).tex2 || 'changtiao.png', x, y, x, ey, sz * 0.82);
      // 6.8.0: the end of a hold shows the head picture (cursor or skin), not the grey tail cursor.
      DCPreview.drawHead(c, skin, skin?.config('note-' + (n.lane + 1)), x, ey, sz, sz, {
        multi: chordIds.has(n.id),
        hold: true,
      });
    }
    const cfg = skin?.config('note-' + (n.lane + 1)) || {},
      tex = chordIds.has(n.id) ? cfg.tex4 || 'guangbiaob.png' : cfg.tex || 'guangbiaoa.png',
      // The cursor chosen in the web settings, as in the preview and the playtest.
      cursor = window.DCWebSettings?.drawCursor(c, x, y, sz, sz, {
        slot: chordIds.has(n.id) ? 'multi' : 'tap',
        hold: n.end !== null && !C.isFake(n),
      });
    if (!cursor && !skin?.draw(c, tex, x, y, sz, sz)) {
      c.fillStyle = palette.note;
      c.beginPath();
      c.arc(x, y, sz * 0.35, 0, Math.PI * 2);
      c.fill();
    }
    if (n.rec && n.rec.confidence < 60 && !n.rec.reviewed) {
      c.strokeStyle = '#ff4c66';
      c.lineWidth = 2;
      c.strokeRect(x - sz / 2 - 4, Math.min(y, ey) - sz / 2 - 4, sz + 8, Math.abs(y - ey) + sz + 8);
      c.fillStyle = '#ff8e9f';
      c.font = 'bold 9px monospace';
      c.fillText(Math.round(n.rec.confidence), x + sz / 2 + 4, y - 5);
    }
    if (C.isFake(n)) {
      c.globalAlpha = ghost ? 0.5 : 1;
      c.fillStyle = '#f5c98c';
      c.font = 'bold 8px monospace';
      c.textAlign = 'center';
      c.fillText('F', x, y + sz * 0.65);
    }
    if (selection.has(n.id)) {
      c.strokeStyle = palette.accent;
      c.lineWidth = 1.5;
      c.setLineDash([3, 2]);
      c.strokeRect(x - sz / 2 - 3, Math.min(y, ey) - sz / 2 - 3, sz + 6, Math.abs(y - ey) + sz + 6);
      c.setLineDash([]);
    }
    c.restore();
  }
  for (const n of ch.notes) drawNote(n);
  if (drag?.type === 'move' && drag.result?.ok)
    for (const n of drag.result.notes) if (drag.result.ids.includes(n.id)) drawNote(n, true);
  if (drag?.type === 'hold') {
    const a = drag.start,
      b = drag.current || a,
      x = g.left + (a.column + 0.5) * g.lw,
      y1 = noteY(a.beat, g),
      y2 = noteY(b.beat, g);
    c.strokeStyle = palette.accent;
    c.setLineDash([4, 3]);
    c.strokeRect(x - g.lw * 0.25, Math.min(y1, y2), g.lw * 0.5, Math.max(4, Math.abs(y2 - y1)));
    c.setLineDash([]);
  }
  if (drag?.type === 'box') {
    const a = drag.start,
      b = drag.current;
    c.fillStyle = '#a98be72a';
    c.strokeStyle = palette.accent;
    c.lineWidth = 1;
    c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  drawPreroll(c, g);
  const py = noteY(C.timeToBeat(ch, position), g);
  if (py >= 0 && py <= h) {
    DCSettings.stroke(c, p, 'preview', g.left - 21, py, w - g.right, py);
    c.fillStyle = DCSettings.line(p, 'preview').color;
    c.beginPath();
    c.moveTo(g.left - 19, py - 6);
    c.lineTo(g.left - 7, py);
    c.lineTo(g.left - 19, py + 6);
    c.closePath();
    c.fill();
    c.font = '7px ui-monospace,monospace';
    c.textAlign = 'right';
    c.fillText('预览', g.left - 23, py - 5);
  }
  $('viewScroll').value = scrollValue();
  drawDirty = false;
}
function drawShowEditor() {
  const { c } = setupCanvas($('editorCanvas'));
  DCShowEdit.draw(c, geometry(), showHooks);
  $('viewScroll').value = scrollValue();
  drawDirty = false;
}
