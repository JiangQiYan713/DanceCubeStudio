/* Pointer, clipboard and keyboard editing on the editor canvas. */
'use strict';
const showHooks = {
  chart,
  settings,
  skin: () => skin,
  base: geometry,
  separate: () => !!settings().separateSlides,
  bottom: viewBottom,
  snap: () => settings().snap,
  tool: () => tool,
  selection: () => selection,
  select: (ids) => {
    selection = ids;
    updateSelectionUI();
  },
  before: beforeChange,
  changed,
  dirty: () => (drawDirty = true),
  toast,
  hover: (lane, beat) =>
    ($('hoverPos').textContent =
      `轨 ${lane} · ${beatLabel(beat)} 拍 · ${signedTime(C.beatToTime(chart(), beat), true)}`),
  palette: () => palette,
  analysis: drawAnalysis,
  preroll: drawPreroll,
  beatLabel,
  currentBeat: () => C.timeToBeat(chart(), position),
  esc,
  open: openModal,
  header,
};
function gridPoint(e) {
  const r = $('editorCanvas').getBoundingClientRect(),
    g = geometry(),
    x = e.clientX - r.left,
    y = e.clientY - r.top,
    column = Math.floor((x - g.left) / g.lw);
  const rawBeat = screenBeat(y, g);
  return {
    x,
    y,
    column,
    rawBeat,
    lane: C.LAYOUTS[settings().layout][column],
    beat: Math.max(-16, Math.round(rawBeat * settings().snap) / settings().snap),
    g,
  };
}
function hitNote(p) {
  if (p.lane == null) return null;
  const tolerance = Math.max(6 / p.g.px, 0.035);
  return chart()
    .notes.slice()
    .reverse()
    .find(
      (n) =>
        n.lane === p.lane &&
        (Math.abs(n.beat - screenBeat(p.y, p.g)) < tolerance ||
          (n.end !== null && screenBeat(p.y, p.g) >= n.beat && screenBeat(p.y, p.g) <= n.end)),
    );
}
function setTool(t) {
  tool = t;
  $$('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $('editorCanvas').style.cursor = t === 'select' ? 'crosshair' : t === 'erase' ? 'cell' : 'default';
}
function addNote(lane, beat, end = null) {
  if (!editableChart()) return;
  if (lane == null) return;
  if (beat < 0 || (end !== null && end < beat)) {
    toast('预卷区域不能插入音符');
    return;
  }
  const next = { id: C.uid(), lane, beat, end };
  if (chart().notes.some((n) => C.overlaps(n, next))) {
    toast('此位置与已有音符或长按重叠');
    return;
  }
  beforeChange();
  chart().notes.push(next);
  chart().notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
  chart().beats = Math.max(chart().beats, (end ?? beat) + 8);
  changed();
}
function deleteNotes(ids = selection) {
  if (!editableChart()) return;
  if (!ids.size) return;
  if (isShow()) {
    DCShowEdit.commit(showHooks, DCShowEdit.remove(chart(), ids), []);
    return;
  }
  beforeChange();
  chart().notes = chart().notes.filter((n) => !ids.has(n.id));
  selection.clear();
  changed();
}
function applyTransform(options) {
  if (!editableChart()) return false;
  if (isShow()) {
    try {
      DCShowEdit.commit(showHooks, DCShowEdit.transform(chart(), selection, options));
      return true;
    } catch (err) {
      toast(err.message);
      return false;
    }
  }
  const result = C.transformNotes(chart().notes, selection, {
    layout: C.LAYOUTS[settings().layout],
    ...options,
  });
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  beforeChange();
  chart().notes = result.notes;
  selection = new Set(result.ids);
  changed();
  return true;
}
$('editorCanvas').addEventListener('pointerdown', (e) => {
  if (!ready || e.button !== 0) return;
  if (task?.type === 'generation') {
    toast('生成进行中，请先暂停并取消后修改');
    return;
  }
  pause();
  const p = gridPoint(e);
  if (panMode) {
    drag = { type: 'pan', start: p, bottom: viewBottom() };
    $('editorCanvas').setPointerCapture(e.pointerId);
    return;
  }
  const lineY = noteY(C.timeToBeat(chart(), position), p.g);
  $('editorCanvas').setPointerCapture(e.pointerId);
  if (p.x < p.g.left) {
    if (Math.abs(p.y - lineY) < 13) {
      drag = { type: 'line', start: p };
    } else {
      seek(C.beatToTime(chart(), p.beat), false);
      settings().lineRatio = C.clamp(p.y / p.g.h, 0.05, 0.95);
      syncUI();
    }
    return;
  }
  if (isShow()) {
    DCShowEdit.down(e, showHooks);
    return;
  }
  if (p.lane == null) return;
  if (p.rawBeat < 0 && tool !== 'select') {
    toast('预卷区域不能插入音符');
    return;
  }
  const hit = hitNote(p);
  if (tool === 'select') {
    if (hit) {
      if (e.shiftKey) {
        selection.has(hit.id) ? selection.delete(hit.id) : selection.add(hit.id);
      } else if (!selection.has(hit.id)) selection = new Set([hit.id]);
      drag = { type: 'move', start: p, deltaBeat: 0, deltaColumn: 0, result: null };
    } else {
      drag = { type: 'box', start: p, current: p, base: e.shiftKey ? new Set(selection) : new Set() };
      if (!e.shiftKey) selection.clear();
    }
    updateSelectionUI();
    drawDirty = true;
  } else if (tool === 'fake') {
    addNote(p.lane, p.beat, p.beat);
  } else if (tool === 'hold') {
    drag = { type: 'hold', start: p, current: p };
    drawDirty = true;
  } else if (tool === 'erase') {
    drag = { type: 'erase', hasChanged: false };
    if (hit) {
      beforeChange();
      drag.hasChanged = true;
      chart().notes = chart().notes.filter((n) => n !== hit);
      changed();
    }
  } else if (hit) deleteNotes(new Set([hit.id]));
  else addNote(p.lane, p.beat);
});
$('editorCanvas').addEventListener('pointermove', (e) => {
  if (!ready) return;
  const p = gridPoint(e);
  if (p.lane != null)
    $('hoverPos').textContent =
      `键 ${p.lane + 1} · ${beatLabel(p.beat)} 拍 · ${signedTime(C.beatToTime(chart(), p.beat), true)}`;
  if (isShow() && !drag) {
    DCShowEdit.move(e, showHooks);
    return;
  }
  if (!drag) return;
  if (drag.type === 'pan') {
    session.view.bottomBeat = C.clamp(drag.bottom + (p.y - drag.start.y) / p.g.px, minBottom(), maxBottom());
    drawDirty = true;
    return;
  }
  if (drag.type === 'line') {
    const time = C.beatToTime(chart(), Math.max(-16, screenBeat(p.y, p.g)));
    position = C.clamp(time, minTime(), totalSeconds());
    settings().lineRatio = C.clamp(p.y / p.g.h, 0.05, 0.95);
    $('lineHeight').value = settings().lineRatio * 100;
    $('lineValue').textContent = Math.round(settings().lineRatio * 100) + '%';
    updateTransport();
  } else if (drag.type === 'box' || drag.type === 'hold') drag.current = p;
  else if (drag.type === 'move') {
    drag.deltaBeat = Math.round(((drag.start.y - p.y) / p.g.px) * settings().snap) / settings().snap;
    drag.deltaColumn = Math.round((p.x - drag.start.x) / p.g.lw);
    drag.result = C.transformNotes(chart().notes, selection, {
      deltaBeat: drag.deltaBeat,
      deltaColumn: drag.deltaColumn,
      layout: C.LAYOUTS[settings().layout],
    });
  } else if (drag.type === 'erase' && p.rawBeat >= 0) {
    const hit = hitNote(p);
    if (hit) {
      if (!drag.hasChanged) {
        beforeChange();
        drag.hasChanged = true;
      }
      chart().notes = chart().notes.filter((n) => n !== hit);
      changed();
    }
  }
  drawDirty = true;
});
function finishDrag(e) {
  if (isShow() && !drag) {
    DCShowEdit.up(e, showHooks);
    return;
  }
  if (!drag) return;
  const d = drag;
  drag = null;
  const p = e ? gridPoint(e) : null;
  if (d.type === 'line') save();
  else if (d.type === 'hold' && p) {
    if (d.start.rawBeat < 0 || p.rawBeat < 0) {
      toast('预卷区域不能插入音符');
      drawDirty = true;
      return;
    }
    const start = Math.min(d.start.beat, p.beat),
      end = Math.max(d.start.beat, p.beat);
    addNote(d.start.lane, start, end > start ? end : start + 1 / settings().snap);
  } else if (d.type === 'move' && d.result && (d.deltaBeat || d.deltaColumn)) {
    if (d.result.ok) {
      beforeChange();
      chart().notes = d.result.notes;
      selection = new Set(d.result.ids);
      changed();
    } else toast(d.result.reason);
  } else if (d.type === 'box') {
    const a = d.start,
      b = d.current,
      x1 = Math.min(a.x, b.x),
      x2 = Math.max(a.x, b.x),
      y1 = Math.min(a.y, b.y),
      y2 = Math.max(a.y, b.y),
      order = C.LAYOUTS[settings().layout];
    selection = new Set(d.base);
    for (const n of chart().notes) {
      const x = a.g.left + (order.indexOf(n.lane) + 0.5) * a.g.lw,
        y = noteY(n.beat, a.g),
        ey = n.end === null ? y : noteY(n.end, a.g);
      if (x >= x1 && x <= x2 && Math.max(y, ey) >= y1 && Math.min(y, ey) <= y2) selection.add(n.id);
    }
    updateSelectionUI();
  }
  drawDirty = true;
}
$('editorCanvas').addEventListener('pointerup', finishDrag);
$('editorCanvas').addEventListener('pointercancel', () => {
  DCShowEdit.cancel();
  drag = null;
  drawDirty = true;
});
$('editorCanvas').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (task?.type === 'generation') return;
  if (gridPoint(e).rawBeat < 0) return;
  if (isShow()) {
    const n = DCShowEdit.hit(DCShowEdit.point(e, showHooks), showHooks);
    if (n) DCShowEdit.commit(showHooks, DCShowEdit.remove(chart(), new Set([n.id]), { one: true }));
    return;
  }
  const n = hitNote(gridPoint(e));
  if (n) deleteNotes(new Set([n.id]));
});
$('gridWrap').addEventListener(
  'wheel',
  (e) => {
    if (!ready) return;
    e.preventDefault();
    session.view.bottomBeat = C.clamp(
      viewBottom() + (e.deltaY / geometry().px) * 0.65 * (settings().wheelDirection === 'natural' ? 1 : -1),
      minBottom(),
      maxBottom(),
    );
    drawDirty = true;
    save();
  },
  { passive: false },
);
$('viewScroll').oninput = (e) => {
  session.view.bottomBeat = minBottom() + (+e.target.value / 1000) * (maxBottom() - minBottom());
  drawDirty = true;
  save();
};
function copySelection() {
  if (!editableChart()) return;
  clipboard = isShow()
    ? DCShowEdit.copy(chart(), selection)
    : C.clone(chart().notes.filter((n) => selection.has(n.id)));
  updateSelectionUI();
  if (clipboard.length) toast(`已复制 ${clipboard.length} 个音符，在目标拍定位后粘贴`);
}
function pasteSelection() {
  if (!editableChart()) return;
  if (!clipboard.length) return;
  if (C.timeToBeat(chart(), position) < 0) {
    toast('预卷区域不能粘贴音符');
    return;
  }
  if (isShow()) {
    try {
      const result = DCShowEdit.paste(
        chart(),
        clipboard,
        Math.max(0, Math.round(C.timeToBeat(chart(), position) * settings().snap) / settings().snap),
      );
      DCShowEdit.commit(showHooks, result.chart, result.ids);
    } catch (err) {
      toast(err.message);
    }
    return;
  }
  if (clipboard.some((n) => n.showKind && n.showKind !== 'outer')) {
    toast('请先升级为秀谱，再粘贴内圈或滑条');
    return;
  }
  clipboard = clipboard.map((n) => (n.showKind ? n.data : n));
  const beat = Math.max(0, Math.round(C.timeToBeat(chart(), position) * settings().snap) / settings().snap),
    first = Math.min(...clipboard.map((n) => n.beat)),
    items = clipboard.map((n) => ({
      ...C.clone(n),
      id: C.uid(),
      beat: beat + n.beat - first,
      end: n.end === null ? null : beat + n.end - first,
    }));
  if (items.some((n) => chart().notes.some((b) => C.overlaps(n, b)))) {
    toast('粘贴目标有重叠，请调整预览线后重试');
    return;
  }
  beforeChange();
  chart().notes.push(...items);
  chart().notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
  chart().beats = Math.max(chart().beats, ...items.map((n) => (n.end ?? n.beat) + 8));
  selection = new Set(items.map((n) => n.id));
  changed();
  toast('局部谱面已粘贴');
}
$$('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('undoBtn').onclick = undo;
$('redoBtn').onclick = redo;
$('copyBtn').onclick = copySelection;
$('pasteBtn').onclick = () => mutationAllowed() && pasteSelection();
$('deleteBtn').onclick = () => mutationAllowed() && deleteNotes();
$$('[data-mirror]').forEach(
  (b) =>
    (b.onclick = () => {
      if (!mutationAllowed()) return;
      const was = new Set(selection);
      if ($('mirrorScope').value === 'all') selection = new Set(allEntries().map((n) => n.id));
      if (!selection.size) {
        toast('请先框选音符，或将范围改为全谱镜像');
        return;
      }
      const ok = applyTransform({ mirror: b.dataset.mirror });
      if ($('mirrorScope').value === 'all') selection = was;
      updateSelectionUI();
      if (ok) toast('已应用' + b.textContent + '镜像 · Ctrl+Z 可撤销');
    }),
);

$('separateSlides').onchange = (e) => {
  DCShowEdit.cancel();
  settings().separateSlides = e.target.checked;
  syncUI();
  drawDirty = true;
  save();
};
$('noteProperties').onclick = () => {
  if (mutationAllowed() && selection.size === 1) DCShowEdit.properties(showHooks, [...selection][0]);
};
$('editorCanvas').addEventListener('dblclick', (e) => {
  if (!isShow() || tool !== 'select' || !mutationAllowed()) return;
  const found = DCShowEdit.hit(DCShowEdit.point(e, showHooks), showHooks);
  if (found) {
    selection = new Set([found.id]);
    updateSelectionUI();
    DCShowEdit.properties(showHooks, found.id);
  }
});
function keyboardHandler(e) {
  if (
    window.DCPlayLab?.active() ||
    !ready ||
    (deviceKind() !== 'pc' && !settings().mobileShortcuts) ||
    e.target.matches?.('input,textarea,select') ||
    $('modal').open
  )
    return;
  const ctrl = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if (e.code === 'Space') {
    e.preventDefault();
    play();
    return;
  }
  if (
    panMode &&
    ((ctrl && (k === 'z' || k === 'y')) || (!ctrl && ['1', '2', '3', '4', '5'].includes(e.key)))
  ) {
    e.preventDefault();
    toast('浏览模式下不能编辑，请先切到编辑模式');
    return;
  }
  if (ctrl && k === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (ctrl && k === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (isShow() && e.key === 'Enter') {
    e.preventDefault();
    if (selection.size === 1) DCShowEdit.properties(showHooks, [...selection][0]);
    return;
  }
  if (ctrl && k === 'a') {
    e.preventDefault();
    selection = new Set(allEntries().map((n) => n.id));
    setTool('select');
    updateSelectionUI();
    drawDirty = true;
    return;
  }
  if (ctrl && k === 'c') {
    e.preventDefault();
    copySelection();
    return;
  }
  if (ctrl && k === 'v') {
    e.preventDefault();
    if (mutationAllowed()) pasteSelection();
    return;
  }
  if (['1', '2', '3', '4', '5'].includes(e.key) && !ctrl) {
    setTool({ 1: 'tap', 2: 'hold', 3: 'select', 4: 'erase', 5: isShow() ? 'slide' : 'fake' }[e.key]);
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (mutationAllowed()) deleteNotes();
    return;
  }
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    if (selection.size && !panMode && mutationAllowed()) {
      const deltaBeat =
          e.key === 'ArrowUp' ? 1 / settings().snap : e.key === 'ArrowDown' ? -1 / settings().snap : 0,
        deltaColumn = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      applyTransform({ deltaBeat, deltaColumn });
    } else {
      session.view.bottomBeat = C.clamp(
        viewBottom() + (e.key === 'ArrowUp' ? 1 : -1),
        minBottom(),
        maxBottom(),
      );
      drawDirty = true;
      save();
    }
  }
  if (e.key === 'Home') {
    e.preventDefault();
    seek(minTime(), true);
  }
}
/* 6.10.0: the chart opens in 浏览模式, where dragging only moves the view. The tools, undo, redo and the
   moves of a selection wait for 编辑模式. */
function setBrowse(on) {
  panMode = !!on;
  drag = null;
  document.documentElement.classList.toggle('browse-mode', panMode);
  for (const [id, active] of [
    ['browseModeBtn', panMode],
    ['editModeBtn', !panMode],
  ]) {
    $(id).classList.toggle('active', active);
    $(id).setAttribute('aria-pressed', String(active));
  }
  $$('[data-tool], [data-nudge]').forEach((b) => (b.disabled = panMode));
  $('undoBtn').disabled = panMode || !history.length;
  $('redoBtn').disabled = panMode || !future.length;
  $('hoverPos').textContent = panMode
    ? '浏览模式 · 拖动浏览，切到编辑模式才能写谱'
    : '滚轮浏览 · 拖动预览线定位';
}
$('browseModeBtn').onclick = () => setBrowse(true);
$('editModeBtn').onclick = () => setBrowse(false);
setBrowse(panMode);
for (const [id, dir] of [
  ['viewPrevBtn', -1],
  ['viewNextBtn', 1],
])
  $(id).onclick = () => {
    const g = geometry();
    session.view.bottomBeat = C.clamp(viewBottom() + ((dir * g.h) / g.px) * 0.75, minBottom(), maxBottom());
    drawDirty = true;
    save();
  };
$$('[data-nudge]').forEach(
  (b) =>
    (b.onclick = () => {
      if (!mutationAllowed() || !selection.size) return;
      applyTransform({
        deltaColumn: b.dataset.nudge === 'left' ? -1 : b.dataset.nudge === 'right' ? 1 : 0,
        deltaBeat:
          b.dataset.nudge === 'up'
            ? 1 / settings().snap
            : b.dataset.nudge === 'down'
              ? -1 / settings().snap
              : 0,
      });
    }),
);
$('jumpBtn').onclick = () => {
  openModal(
    header('定位到 MC 大拍 / 小节') +
      `<div class="modal-content"><form id="jumpForm"><div class="two-fields">${beatInput(C.timeToBeat(chart(), position), 'jumpBeat', 'MC 大拍或小数拍')}<label class="field">小节（从 1 开始）<input id="jumpBar" type="number" min="-3" step="1" value="${Math.max(-3, Math.floor(C.timeToBeat(chart(), position) / 4) + 1)}"></label></div><div class="modal-actions"><button type="submit" class="primary">定位</button></div></form></div>`,
  );
  $('jumpBar').oninput = () =>
    ($('jumpBeat').value = '[' + C.beatParts(Math.max(-16, (+$('jumpBar').value - 1) * 4)).join(',') + ']');
  $('jumpForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      seek(C.beatToTime(chart(), inputBeat('jumpBeat')), true);
      $('modal').close();
    } catch (err) {
      toast(err.message);
    }
  };
};
