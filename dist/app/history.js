/* Undo / redo snapshots and the caches that must be rebuilt after a chart changes. */
'use strict';
/*
 * Undo snapshots, 6.11.0. A snapshot copies the library outline and the charts of the current song; the
 * charts of other songs are not edited in place, so a snapshot keeps one shared copy of each and later
 * snapshots reuse it while the chart is unchanged (DCHistory.frozen). A shared copy that comes back
 * through undo becomes live only after it is copied again when its song is opened (DCHistory.own).
 * Media of other songs are kept as stubs (DCMedia.snapshotMap).
 */
const DCHistory = (() => {
  const frozen = new WeakMap(), // live chart → its shared copy, while the live chart is unchanged
    origin = new WeakMap(), // shared copy → the live chart it was made from
    shared = new WeakSet(); // objects that belong to snapshots
  function freeze(ch) {
    let copy = frozen.get(ch);
    if (!copy) {
      copy = C.clone(ch);
      frozen.set(ch, copy);
      origin.set(copy, ch);
      shared.add(copy);
    }
    return copy;
  }
  function snapshot() {
    DCProject.sync(session);
    const { songs, charts: _charts, song: _song, ...rest } = session,
      project = C.clone(rest);
    project.songs = songs.map(({ charts, ...item }) => {
      const active = item.id === session.activeSongId;
      return {
        ...C.clone(item),
        charts: charts.map((ch) => {
          if (!active) return shared.has(ch) ? ch : freeze(ch);
          // The current song is edited in place: a fresh copy each time, nothing kept for reuse.
          frozen.delete(ch);
          const copy = C.clone(ch);
          shared.add(copy);
          return copy;
        }),
      };
    });
    DCProject.activate(project, session.activeSongId);
    project.view.position = position;
    project.view.tool = tool;
    project.view.selection = [...selection];
    return { project, assets: DCMedia.snapshotMap() };
  }
  /** The library of a snapshot as live data. Copies only what may be edited in place. */
  function revive(value) {
    const { songs, charts: _charts, song: _song, ...rest } = value,
      project = C.clone(rest);
    project.songs = songs.map(({ charts, ...item }) => ({
      ...C.clone(item),
      charts: charts.map((copy) => {
        if (item.id === value.activeSongId) return C.clone(copy);
        // The chart it was made from, if that is still unchanged: then nothing needs to be written.
        const live = origin.get(copy);
        return live && frozen.get(live) === copy ? live : copy;
      }),
    }));
    DCProject.activate(project, value.activeSongId);
    return project;
  }
  /** A song is opened: its charts that belong to snapshots are copied before they can be edited. */
  function own(item) {
    if (!item?.charts.some((ch) => shared.has(ch))) return;
    item.charts = item.charts.map((ch) => (shared.has(ch) ? C.clone(ch) : ch));
    if (item.id === session.activeSongId) DCProject.activate(session, item.id);
  }
  return { snapshot, revive, own };
})();
const snapshot = () => DCHistory.snapshot();
function beforeChange() {
  // The song gets its backup copy before the first change (DCBackups).
  DCBackups.ensure(session.activeSongId);
  history.push(snapshot());
  if (history.length > 45) history.shift();
  future = [];
}
function rebuildCaches() {
  const ch = chart();
  previewChartId = ch.id;
  unitIndex = chartUnitIndex(ch);
  showEngine = isShow()
    ? DCShowPreview.create(DCShow.previewSource(ch), settings().noteSpeed || 5.6, settings(), unitIndex)
    : null;
  preloadGeneration++;
  preloadedWindow = null;
  chordIds = ch.txtMerge === false ? new Set() : C.chordHighlights(ch.notes);
  scrollCache = C.scrollNodes(ch);
  noteCache = ch.notes.map((n) => ({
    n,
    time: C.beatToTime(ch, n.beat),
    end: n.end === null ? null : C.beatToTime(ch, n.end),
  }));
  for (const n of noteCache) {
    n.scroll = C.scrollIntegral(scrollCache, 0, n.time);
    n.endScroll = n.end === null ? null : C.scrollIntegral(scrollCache, 0, n.end);
  }
  if (showEngine) {
    noteCache = showEngine.events;
    scrollCache = showEngine.nodes;
    previewIndex = showEngine.index;
  } else
    previewIndex = new DCRhythm.PreviewIndex(
      noteCache,
      scrollCache,
      DCPreview.motionRate(settings().noteSpeed),
    );
  refreshGridOnsets();
  updatePreloadStatus();
  drawDirty = true;
}
function changed() {
  Object.assign(chart(), C.validateChart(chart()));
  selection = new Set([...selection].filter((id) => allEntries().some((n) => n.id === id)));
  DCProject.sync(session);
  rebuildCaches();
  syncUI();
  save();
}
async function restoreSnapshot(value) {
  DCShowEdit.cancel();
  drag = null;
  pause();
  cancelAnalysis();
  const previousRecord = assetRecord(chart().audioName),
    assetChanged =
      assets.size !== value.assets.size ||
      [...assets].some(([k, v]) => !DCMedia.same(value.assets.get(k), v));
  // 6.14.0: a snapshot may hold stubs of songs edited since: what waits for the autosave is written first.
  if (saveTimer) flushSave(false);
  session = DCHistory.revive(value.project);
  librarySignature = '';
  // A copy: loading bytes into the live map must not touch the snapshot.
  assets = new Map(value.assets);
  await DCMedia.ensureSong(activeSong());
  selection = new Set(session.view.selection || []);
  if (assetChanged) {
    await persistAssets();
    if (!DCMedia.same(assetRecord(chart().audioName), previousRecord)) {
      audioBuffer = null;
      loadedAudioName = '';
      analysis = null;
    }
  }
  position = +session.view.position || 0;
  setTool(session.view.tool || 'tap');
  applyTheme();
  rebuildCaches();
  syncUI();
  await loadChartAssets();
  save();
}
function undo() {
  if (task?.type === 'generation') {
    toast('请先暂停并取消生成，再撤销');
    return;
  }
  if (!history.length) return;
  future.push(snapshot());
  restoreSnapshot(history.pop());
}
function redo() {
  if (task?.type === 'generation') return;
  if (!future.length) return;
  history.push(snapshot());
  restoreSnapshot(future.pop());
}
