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
function sessionText() {
  DCProject.sync(session);
  session.view.tool = tool;
  session.view.selection = [...selection];
  session.clipboard = clipboard;
  session.view.position = position;
  session.savedAt = Date.now();
  return JSON.stringify(session);
}
function flushSave() {
  if (!ready || deletionBusy) return;
  scheduleNativeCache();
  clearTimeout(saveTimer);
  const text = sessionText();
  let localOK = true;
  try {
    localStorage.setItem('dc-studio-session-v2', text);
  } catch (e) {
    localOK = false;
  }
  const captured = JSON.parse(text);
  writeChain = writeChain
    .catch(() => {})
    .then(() => dbPut([['session', captured]]))
    .then(() => {
      $('saveState').textContent = localOK ? '已自动保存' : '已保存到本机数据库';
    })
    .catch(() => {
      $('saveState').textContent = localOK ? '谱面已保存 · 资源缓存异常' : '保存失败 · 请导出备份';
      toast('本机存储写入失败，请导出完整 MCZ 备份');
    });
  lastSave = performance.now();
}
function save() {
  if (!ready || deletionBusy) return;
  $('saveState').textContent = '正在保存…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 160);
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
