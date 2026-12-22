/* IndexedDB / localStorage persistence, default project and migration of old saves. */
'use strict';
function db() {
  if (!databasePromise)
    databasePromise = new Promise((resolve, reject) => {
      const r = indexedDB.open('dancecube-studio-v2', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('store');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  return databasePromise;
}
async function dbGet(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction('store').objectStore('store').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function dbPut(entries) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('store', 'readwrite'),
      s = tx.objectStore('store');
    for (const [k, v] of entries) s.put(v, k);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('缓存写入被中断'));
  });
}
/*
 * 6.10.5: the library is no longer written as one piece. IndexedDB keeps
 *   'session-v3'                   the library without the notes: songs, settings, groups, view, and for
 *                                  every song the ids of its charts (chartIds), in order;
 *   'chart:<song id>:<chart id>'   one chart each.
 * An ordinary save (after an edit, 160 ms later) writes the library outline and only the charts that
 * changed: the chart being edited, charts that are new or were replaced (undo, import, merge), and charts
 * marked by hand (a new song file or picture changes every difficulty of the song). flushSave() with no
 * argument, used after imports, deletions and resets, writes everything and drops the records of deleted
 * charts. localStorage keeps a synchronous copy of the outline and the chart being edited
 * ('dc-studio-session-v3'), for the moment the page closes. Saves from before 6.10.5 ('session' and
 * 'dc-studio-session-v2') are still read, and replaced by the first full save.
 */
const SKELETON_KEY = 'session-v3',
  LOCAL_KEY = 'dc-studio-session-v3',
  chartKey = (songId, chartId) => 'chart:' + songId + ':' + chartId,
  writtenCharts = new Map(),
  dirtyCharts = new Set();
function stampSession() {
  DCProject.sync(session);
  session.view.tool = tool;
  session.view.selection = [...selection];
  session.clipboard = clipboard;
  session.view.position = position;
  session.savedAt = Date.now();
}
function sessionText() {
  stampSession();
  return JSON.stringify(session);
}
/** The library without the notes, and every chart by its key. */
function sessionParts() {
  stampSession();
  const { charts: _charts, song: _song, ...rest } = session,
    charts = new Map(),
    skeleton = {
      ...rest,
      storage: 3,
      songs: session.songs.map(({ charts: list, ...item }) => {
        for (const c of list) charts.set(chartKey(item.id, c.id), c);
        return { ...item, chartIds: list.map((c) => c.id) };
      }),
    };
  return { skeleton, charts, activeKey: chartKey(session.activeSongId, chart().id) };
}
/** Every difficulty of the active song is written with the next save (new music or picture). */
function markSongCharts() {
  for (const c of activeSong().charts) dirtyCharts.add(chartKey(session.activeSongId, c.id));
}
function writeLocal(parts = sessionParts()) {
  try {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({
        skeleton: parts.skeleton,
        charts: { [parts.activeKey]: parts.charts.get(parts.activeKey) },
      }),
    );
    return true;
  } catch {
    return false;
  }
}
async function dbSave(entries, keep = null) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('store', 'readwrite'),
      s = tx.objectStore('store');
    for (const [k, v] of entries) s.put(v, k);
    if (keep) {
      const cursor = s.openKeyCursor(IDBKeyRange.bound('chart:', 'chart:\uffff'));
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return;
        if (!keep.has(String(c.key))) s.delete(c.key);
        c.continue();
      };
    }
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('缓存写入被中断'));
  });
}
/** Reads a 6.10.5 save; null when there is none or a chart is missing. */
async function loadSplitSession() {
  let local = null;
  try {
    local = JSON.parse(localStorage.getItem(LOCAL_KEY));
  } catch {}
  const stored = await dbGet(SKELETON_KEY).catch(() => null),
    tries = [];
  if (local?.skeleton && (!stored || (local.skeleton.savedAt || 0) > (stored.savedAt || 0)))
    tries.push([local.skeleton, local.charts || {}]);
  if (stored) tries.push([stored, {}]);
  for (const [base, extra] of tries) {
    if (!Array.isArray(base.songs) || !base.songs.length) continue;
    const keys = base.songs.flatMap((s) => (s.chartIds || []).map((id) => chartKey(s.id, id))),
      found = await Promise.all(keys.map((k) => (extra[k] ? extra[k] : dbGet(k).catch(() => null)))),
      byKey = new Map(keys.map((k, i) => [k, found[i]]));
    if (!keys.length || found.some((c) => !c)) continue;
    const { storage: _storage, ...rest } = base,
      value = {
        ...rest,
        songs: base.songs.map(({ chartIds, ...item }) => ({
          ...item,
          charts: chartIds.map((id) => byKey.get(chartKey(item.id, id))),
        })),
      },
      item = value.songs.find((s) => s.id === value.activeSongId) || value.songs[0];
    value.activeSongId = item.id;
    value.song = item.song;
    value.charts = item.charts;
    value.activeChartId = item.activeChartId;
    value.view = item.view || value.view;
    // Charts that came from localStorage are written again; the others are known to be stored.
    return { value, stored: keys.filter((k) => !extra[k]) };
  }
  return null;
}
/** After loading: which charts are already in IndexedDB, as the objects that were loaded. */
function rememberStored(keys) {
  writtenCharts.clear();
  dirtyCharts.clear();
  const charts = new Map();
  for (const item of session.songs) for (const c of item.charts) charts.set(chartKey(item.id, c.id), c);
  for (const k of keys) if (charts.has(k)) writtenCharts.set(k, charts.get(k));
}
function flushSave(full = true) {
  if (!ready || deletionBusy) return;
  scheduleNativeCache();
  clearTimeout(saveTimer);
  const parts = sessionParts(),
    writes = [...parts.charts].filter(
      ([k, c]) => full || k === parts.activeKey || dirtyCharts.has(k) || writtenCharts.get(k) !== c,
    ),
    keep = full ? new Set(parts.charts.keys()) : null,
    localOK = writeLocal(parts);
  dirtyCharts.clear();
  writeChain = writeChain
    .catch(() => {})
    .then(() => dbSave([[SKELETON_KEY, parts.skeleton], ...writes], keep))
    .then(() => {
      for (const [k, c] of writes) writtenCharts.set(k, c);
      if (keep) for (const k of [...writtenCharts.keys()]) if (!keep.has(k)) writtenCharts.delete(k);
      // The old single-piece copy is not needed any more and only takes localStorage room.
      if (full)
        try {
          localStorage.removeItem('dc-studio-session-v2');
        } catch {}
      $('saveState').textContent = localOK ? '已自动保存' : '已保存到本机数据库';
    })
    .catch(() => {
      for (const [k] of writes) dirtyCharts.add(k);
      $('saveState').textContent = localOK ? '谱面已保存 · 资源缓存异常' : '保存失败 · 请导出备份';
      toast('本机存储写入失败，请导出完整 MCZ 备份');
    });
  lastSave = performance.now();
  return { written: writes.map(([k]) => k), full };
}
function save() {
  if (!ready || deletionBusy) return;
  $('saveState').textContent = '正在保存…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flushSave(false), 160);
}
async function persistAssets(next = assets) {
  await dbPut([['assets', [...next.entries()]]]);
}
function validateSession(value) {
  return DCProject.normalize(value);
}
async function defaultSession() {
  const r = await fetch('assets/default-charts.json');
  if (!r.ok) throw Error('默认谱面读取失败');
  const sourceCharts = await r.json(),
    charts = sourceCharts.map((f) => C.fromMC(f.mc, f.filename));
  charts.sort((a, b) => b.level - a.level);
  referenceProfiles = C.learn(charts);
  return DCProject.normalize({
    format: 'dc-studio-3',
    song: { title: sourceCharts[0].mc.meta.song.title, artist: sourceCharts[0].mc.meta.song.artist },
    charts,
    activeChartId: charts[0].id,
    settings: { ...DEFAULT_SETTINGS },
    view: { bottomBeat: null, position: 0 },
    savedAt: 0,
  });
}
async function defaultAssets() {
  const names = ['1738076956.ogg', 'Crush BETA(VIP).jpg'];
  const pairs = await Promise.all(
    names.map(async (name) => {
      const r = await fetch('assets/' + encodeURIComponent(name));
      if (!r.ok) throw Error('默认资源读取失败：' + name);
      return [
        name,
        {
          data: new Uint8Array(await r.arrayBuffer()),
          mime: name.endsWith('ogg') ? 'audio/ogg' : 'image/jpeg',
        },
      ];
    }),
  );
  return new Map(pairs);
}
function migrateLegacy(old) {
  if (
    old.title === 'Neon Horizon' &&
    old.demo &&
    old.notes?.length === 96 &&
    old.bpm === 150 &&
    old.offset === 0
  )
    return null;
  const notes = (old.notes || []).map((n) => ({ ...n, lane: [0, 1, 2, 5, 4, 3][n.lane] }));
  const c = C.validateChart({
    id: C.uid(),
    filename: 'legacy.mc',
    name: old.difficulty + ' Lv.' + old.level,
    creator: old.creator,
    level: old.level,
    bpm: old.bpm,
    timings: old.timings || [],
    effects: [],
    offset: -(old.offset || 0),
    audioBeat: 0,
    audioName: old.audioName || '',
    backgroundName: '',
    beats: old.beats,
    notes,
  });
  return {
    format: 'dc-studio-2',
    song: { title: old.title === 'Neon Horizon' ? 'DanceCube Studio' : old.title, artist: old.artist || '' },
    charts: [c],
    activeChartId: c.id,
    settings: { ...DEFAULT_SETTINGS },
    view: { bottomBeat: null, position: 0 },
    savedAt: Date.now(),
  };
}
async function legacyAudio() {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open('dc-studio-audio');
      request.onupgradeneeded = () => {
        request.transaction.abort();
        resolve(null);
      };
      request.onerror = () => resolve(null);
      request.onsuccess = () => {
        const old = request.result;
        if (!old.objectStoreNames.contains('assets')) {
          old.close();
          resolve(null);
          return;
        }
        const r = old.transaction('assets').objectStore('assets').get('current');
        r.onsuccess = () => {
          old.close();
          resolve(r.result);
        };
        r.onerror = () => {
          old.close();
          resolve(null);
        };
      };
    } catch (e) {
      resolve(null);
    }
  });
}
