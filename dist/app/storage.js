/* IndexedDB / localStorage persistence, default project and migration of old saves.
 *
 * 6.11.0 – what IndexedDB ('dancecube-studio-v2', store 'store') holds:
 *   'session-v3'                    the library outline: songs, groups, settings, view; chart ids per song
 *   'chart:<song>:<chart>'          one chart each
 *   'media-index'                   name → { mime, size, crc } of every media file (DCMedia)
 *   'asset:<name>'                  one media file each: { data, mime } (DCMedia)
 *   'backup:<song>'                 a copy of a song while it is in use (DCBackups)
 *   'analysis:<audio>:<crc>:<bpm>'  audio analysis, compact (DCAnalysisCache)
 *   'analysis-index'                key → { bytes, used } of the analyses above
 *   'skin', 'recipes', …            unchanged
 * Before 6.11.0 all media sat in one record 'assets' and every song had a second copy as a ZIP
 * ('package:<song>'); before 6.10.5 the library was one record 'session'. Those are read once and removed.
 */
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
/** The plain store: one call per job, each one transaction. */
const DCStore = {
  async get(key) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const r = d.transaction('store').objectStore('store').get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  },
  /** Several records in one read. Missing ones are undefined. */
  async getMany(keys) {
    if (!keys.length) return [];
    const d = await db();
    return new Promise((resolve, reject) => {
      const st = d.transaction('store').objectStore('store'),
        out = new Array(keys.length);
      let left = keys.length;
      keys.forEach((k, i) => {
        const r = st.get(k);
        r.onsuccess = () => {
          out[i] = r.result;
          if (!--left) resolve(out);
        };
        r.onerror = () => reject(r.error);
      });
    });
  },
  /** Every key that starts with prefix ('' for all). */
  async keys(prefix = '') {
    const d = await db();
    return new Promise((resolve, reject) => {
      const st = d.transaction('store').objectStore('store'),
        r = prefix ? st.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')) : st.getAllKeys();
      r.onsuccess = () => resolve(r.result.map(String));
      r.onerror = () => reject(r.error);
    });
  },
  /**
   * One write transaction: put [[key, value]], del [key], prefixes [prefix] (every key starting with it),
   * keep { prefix, keys:Set } (every key under prefix not in keys is deleted). All or nothing.
   */
  async write({ put = [], del = [], prefixes = [], keep = null } = {}) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction('store', 'readwrite'),
        st = tx.objectStore('store');
      for (const [k, v] of put) st.put(v, k);
      for (const k of del) st.delete(k);
      for (const p of prefixes) st.delete(IDBKeyRange.bound(p, p + '\uffff'));
      if (keep) {
        const cursor = st.openKeyCursor(IDBKeyRange.bound(keep.prefix, keep.prefix + '\uffff'));
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          if (!keep.keys.has(String(c.key))) st.delete(c.key);
          c.continue();
        };
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || Error('缓存写入被中断'));
    });
  },
};
const dbGet = (key) => DCStore.get(key),
  dbPut = (entries) => DCStore.write({ put: entries });
/*
 * The library is saved in pieces (6.10.5). An ordinary save (after an edit, 160 ms later) writes the
 * outline and the charts that changed: the chart being edited, charts that are new or were replaced
 * (undo, import, merge) and charts marked by hand (a new song file or picture changes every difficulty).
 * A full save (flushSave() without argument, after imports, deletions and resets) writes the same and in
 * addition drops the records of charts that no longer exist. localStorage keeps a synchronous copy of the
 * outline and the chart being edited ('dc-studio-session-v3'), for the moment the page closes.
 */
const SKELETON_KEY = 'session-v3',
  LOCAL_KEY = 'dc-studio-session-v3',
  chartKey = (songId, chartId) => 'chart:' + songId + ':' + chartId,
  songOfKey = (key) => key.split(':')[1],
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
/** A chart record that can be used. strict runs the full chart check (slow; used for a second try). */
function usableChart(value, strict = false) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.notes) || !(value.bpm > 0)) return false;
  if (!strict) return true;
  try {
    C.validateChart(value);
    return true;
  } catch {
    return false;
  }
}
/**
 * Reads a 6.10.5+ save. A chart record that is missing or broken is taken from the song's backup copy
 * (DCBackups) when there is one; a broken record is kept aside under 'quarantine:<key>' and never
 * deleted. A copy that loses no chart is preferred; otherwise the best one comes back with `lost` set,
 * and the caller decides (an older complete save wins over it). Returns { value, stored, repaired, lost }
 * or null when there is no save in pieces.
 */
async function loadSplitSession(backups = new Map(), strict = false) {
  let local = null;
  try {
    local = JSON.parse(localStorage.getItem(LOCAL_KEY));
  } catch {}
  const stored = await DCStore.get(SKELETON_KEY).catch(() => null),
    tries = [];
  if (local?.skeleton && (!stored || (local.skeleton.savedAt || 0) > (stored.savedAt || 0)))
    tries.push([local.skeleton, local.charts || {}]);
  if (stored) tries.push([stored, {}]);
  let lossy = null;
  for (const [base, extra] of tries) {
    if (!Array.isArray(base.songs) || !base.songs.length) continue;
    const keys = base.songs.flatMap((s) => (s.chartIds || []).map((id) => chartKey(s.id, id))),
      needed = keys.filter((k) => !extra[k]),
      found = await DCStore.getMany(needed).catch(() => null);
    if (!keys.length || !found) continue;
    const byKey = new Map(needed.map((k, i) => [k, found[i]]));
    for (const k of keys) if (extra[k]) byKey.set(k, extra[k]);
    const repaired = new Set(),
      replaced = new Set(),
      lost = [],
      quarantine = [];
    for (const k of keys) {
      if (usableChart(byKey.get(k), strict)) continue;
      replaced.add(k);
      if (byKey.get(k)) quarantine.push(['quarantine:' + k, byKey.get(k)]);
      const copy = backups.get(songOfKey(k))?.item?.charts?.find((c) => chartKey(songOfKey(k), c.id) === k);
      if (usableChart(copy, strict)) {
        byKey.set(k, copy);
        repaired.add(songOfKey(k));
      } else {
        byKey.delete(k);
        lost.push(k);
      }
    }
    if (quarantine.length) await DCStore.write({ put: quarantine }).catch(() => {});
    const { storage: _storage, ...rest } = base,
      value = {
        ...rest,
        songs: base.songs
          .map(({ chartIds, ...item }) => ({
            ...item,
            charts: (chartIds || []).map((id) => byKey.get(chartKey(item.id, id))).filter(Boolean),
          }))
          .filter((item) => item.charts.length),
      };
    if (!value.songs.length) continue;
    const item = value.songs.find((s) => s.id === value.activeSongId) || value.songs[0];
    value.activeSongId = item.id;
    value.song = item.song;
    value.charts = item.charts;
    value.activeChartId = item.charts.some((c) => c.id === item.activeChartId)
      ? item.activeChartId
      : item.charts[0].id;
    value.view = item.view || value.view;
    // Charts read from IndexedDB unchanged are known to be stored; the rest is written again.
    const result = { value, stored: needed.filter((k) => !replaced.has(k)), repaired: [...repaired], lost };
    if (!lost.length) return result;
    lossy = lossy || result;
  }
  return lossy;
}
/** After loading: which charts are already in IndexedDB, as the objects that were loaded. */
function rememberStored(keys) {
  writtenCharts.clear();
  dirtyCharts.clear();
  const charts = new Map();
  for (const item of session.songs) for (const c of item.charts) charts.set(chartKey(item.id, c.id), c);
  for (const k of keys) if (charts.has(k)) writtenCharts.set(k, charts.get(k));
}
/** Charts are written when they changed; full also drops the records of charts that are gone. */
function flushSave(full = true) {
  if (!ready || deletionBusy) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const parts = sessionParts(),
    writes = [...parts.charts].filter(
      ([k, c]) => k === parts.activeKey || dirtyCharts.has(k) || writtenCharts.get(k) !== c,
    ),
    keep = full ? new Set(parts.charts.keys()) : null,
    localOK = writeLocal(parts);
  dirtyCharts.clear();
  // A song gets its backup copy before the first write that changes it (DCBackups).
  for (const k of new Set(writes.map(([k]) => songOfKey(k)))) DCBackups.ensure(k);
  writeChain = writeChain
    .catch(() => {})
    .then(() =>
      DCStore.write({
        put: [[SKELETON_KEY, parts.skeleton], ...writes],
        keep: keep && { prefix: 'chart:', keys: keep },
      }),
    )
    .then(() => {
      for (const [k, c] of writes) writtenCharts.set(k, c);
      if (keep) for (const k of [...writtenCharts.keys()]) if (!keep.has(k)) writtenCharts.delete(k);
      if (full)
        try {
          localStorage.removeItem('dc-studio-session-v2');
        } catch {}
      // A change made while this was being written is still waiting for its own save.
      $('saveState').textContent = saveTimer
        ? DCAutosave.waiting()
        : localOK
          ? '已自动保存'
          : '已保存到本机数据库';
      if (DCAutosave.noticeNext) toast('已自动保存');
      DCAutosave.noticeNext = false;
      window.DCLibrarySync?.noteWritten(writes.map(([k]) => k));
    })
    .catch(() => {
      for (const [k] of writes) dirtyCharts.add(k);
      $('saveState').textContent = localOK ? '谱面已保存 · 资源缓存异常' : '保存失败 · 请导出备份';
      toast('本机存储写入失败，请导出完整 ZIP 备份');
    });
  DCBackups.activity();
  lastSave = performance.now();
  return { written: writes.map(([k]) => k), full };
}
/**
 * 6.12.0 自动保存: a change is written at most `seconds` later (default 60; 0 = right after each change,
 * as before). Leaving the editor, switching songs, hiding or closing the page, and the Android app going
 * to the background still write at once. Kept on this device (localStorage), like the analysis switch.
 */
const DCAutosave = {
  KEY: 'dc-studio-autosave-seconds',
  NOTICE_KEY: 'dc-studio-save-notice',
  CHOICES: [0, 10, 30, 60, 120, 300],
  noticeNext: false,
  seconds() {
    try {
      const raw = localStorage.getItem(this.KEY),
        value = Number(raw);
      return raw !== null && this.CHOICES.includes(value) ? value : 60;
    } catch {
      return 60;
    }
  },
  notice() {
    try {
      return localStorage.getItem(this.NOTICE_KEY) === '1';
    } catch {
      return false;
    }
  },
  waiting() {
    return '有未保存的修改 · ' + this.seconds() + ' 秒内自动保存';
  },
  set(seconds, notice) {
    try {
      if (this.CHOICES.includes(+seconds)) localStorage.setItem(this.KEY, String(+seconds));
      if (notice !== undefined) localStorage.setItem(this.NOTICE_KEY, notice ? '1' : '0');
    } catch {}
  },
};
window.DCAutosave = DCAutosave;
function save() {
  if (!ready || deletionBusy) return;
  DCBackups.activity();
  const wait = DCAutosave.seconds();
  if (!wait) {
    $('saveState').textContent = '正在保存…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => flushSave(false), 160);
    return;
  }
  $('saveState').textContent = DCAutosave.waiting();
  // The first unsaved change starts the count; later changes wait for the same save.
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    DCAutosave.noticeNext = DCAutosave.notice();
    flushSave(false);
  }, wait * 1000);
}
/**
 * After an operation that rebuilt the whole library (merge, delete, REC): songs it did not touch get back
 * their old chart objects, so the next save writes only what really changed.
 */
function keepUnchanged(next, touched = []) {
  for (const item of next.songs) {
    if (touched.includes(item.id)) continue;
    const old = session.songs.find((s) => s.id === item.id);
    if (
      old &&
      old.charts.length === item.charts.length &&
      old.charts.every((c, i) => c.id === item.charts[i].id)
    )
      item.charts = old.charts;
  }
  const active = next.songs.find((s) => s.id === next.activeSongId);
  if (active) DCProject.activate(next, active.id);
  return next;
}
/** The media files: written one record each by DCMedia (media.js). */
async function persistAssets(next = assets) {
  await DCMedia.persist(next);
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
