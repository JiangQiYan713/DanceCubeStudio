/* Undo / redo snapshots and the caches that must be rebuilt after a chart changes. */
'use strict';
function snapshot() {
  DCProject.sync(session);
  const value = DCProject.normalize(session);
  value.view.position = position;
  value.view.tool = tool;
  value.view.selection = [...selection];
  return { project: value, assets: new Map(assets) };
}
function beforeChange() {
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
  nativeDirty.add(session.activeSongId);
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
      assets.size !== value.assets.size || [...assets].some(([k, v]) => value.assets.get(k) !== v);
  session = validateSession(value.project);
  for (const song of session.songs) nativeDirty.add(song.id);
  librarySignature = '';
  assets = value.assets;
  selection = new Set(session.view.selection || []);
  if (assetChanged) {
    await persistAssets();
    if (assetRecord(chart().audioName) !== previousRecord) {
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
