/* 6.12.0 曲库同步到外部存储 (Android only, window.DCSync is SyncBridge.java). A copy of the library in a
   folder the user chose: 分组/歌曲-id/ with the charts (.mc, dc-show.json) and media, the same files as an
   exported package. Written a few seconds after a save, only for songs that changed and only the files
   that changed. What this page wrote is listed in localStorage, so a song deleted or moved to another
   group takes its old folder along, and nothing else in the chosen folder is touched. */
'use strict';
const DCLibrarySync = (() => {
  const INDEX_KEY = 'dc-studio-sync-index',
    PIECE = 768 * 1024;
  const dirty = new Set();
  let timer = null,
    running = null,
    last = { at: 0, songs: 0, files: 0, error: '' },
    listeners = new Set();
  const native = () => (window.DCSync && typeof window.DCSync.status === 'function' ? window.DCSync : null);
  function status() {
    const bridge = native();
    if (!bridge) return { available: false };
    try {
      return { available: true, ...JSON.parse(bridge.status()) };
    } catch {
      return { available: true };
    }
  }
  const ready = () => {
    const s = status();
    return !!(s.available && s.enabled && s.granted);
  };
  function readIndex() {
    try {
      const value = JSON.parse(localStorage.getItem(INDEX_KEY) || 'null');
      if (value && typeof value.songs === 'object') return value;
    } catch {}
    return { songs: {} };
  }
  function writeIndex(index) {
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify(index));
    } catch {}
  }
  const tell = () => listeners.forEach((f) => f(last));
  const signature = (data) => data.length + ':' + C.crc32(data);
  const meta = (item) =>
    String(
      C.crc32(
        new TextEncoder().encode(JSON.stringify([item.song, item.groupId, item.charts.map((c) => c.id)])),
      ),
    );

  function base64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768)
      text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  }
  async function writeFile(path, data) {
    const bridge = native();
    if (!bridge.begin(path)) throw Error('无法写入 ' + path);
    for (let i = 0; i < data.length || i === 0; i += PIECE) {
      if (!bridge.chunk(base64(data.subarray(i, i + PIECE)))) throw Error('写入中断：' + path);
      await new Promise((r) => setTimeout(r, 0));
      if (!data.length) break;
    }
    if (!bridge.finish()) throw Error('无法完成写入 ' + path);
  }
  const remove = (path) => native().remove(path.replace(/\/+$/, ''));

  /** Songs whose charts were just stored (flushSave) are copied a few seconds later. */
  function noteWritten(keys) {
    for (const key of keys || []) if (String(key).startsWith('chart:')) dirty.add(String(key).split(':')[1]);
    schedule();
  }
  function schedule(ms = 8000) {
    if (!ready()) return;
    clearTimeout(timer);
    timer = setTimeout(() => run().catch(() => {}), ms);
  }

  /** all: every song again (after choosing a folder). progress(done, total, title). */
  function run(all = false, progress = () => {}) {
    // One copy at a time: a request made meanwhile runs after it, with its own options.
    if (running) return running.then(() => run(all, progress));
    if (!ready()) return Promise.resolve(last);
    running = (async () => {
      const index = readIndex(),
        songs = session.songs,
        ids = new Set(songs.map((s) => s.id));
      let files = 0,
        changed = 0;
      try {
        for (const [id, entry] of Object.entries(index.songs))
          if (!ids.has(id)) {
            remove(entry.folder);
            delete index.songs[id];
            writeIndex(index);
          }
        for (let i = 0; i < songs.length; i++) {
          const item = songs[i],
            folder = songFolder(item),
            sig = meta(item);
          let entry = index.songs[item.id];
          progress(i, songs.length, item.song.title);
          if (!all && entry && entry.folder === folder && entry.meta === sig && !dirty.has(item.id)) continue;
          if (entry && entry.folder !== folder) {
            remove(entry.folder);
            entry = null;
          }
          // 6.14.0: the charts are read for this song and let go again after it (trimCharts).
          pinSong(item.id, 'sync');
          let list;
          try {
            const live = await ensureCharts(item.id);
            await DCMedia.ensureSong(live);
            list = songEntries(live, live.charts, folder, 'zip');
          } finally {
            unpinSong(item.id, 'sync');
          }
          const next = {};
          for (const f of list) {
            const name = f.name.slice(folder.length),
              s = signature(f.data);
            next[name] = s;
            if (entry?.files?.[name] === s) continue;
            await writeFile(f.name, f.data);
            files++;
          }
          for (const name of Object.keys(entry?.files || {})) if (!(name in next)) remove(folder + name);
          index.songs[item.id] = { folder, meta: sig, files: next };
          writeIndex(index);
          dirty.delete(item.id);
          changed++;
          list = null;
          trimCharts();
          if (item.id !== session.activeSongId || !inEditor())
            DCMedia.trim(inEditor() ? [session.activeSongId] : []);
        }
        progress(songs.length, songs.length, '');
        last = { at: Date.now(), songs: changed, files, error: '' };
      } catch (e) {
        last = { at: Date.now(), songs: changed, files, error: String(e.message || e) };
      } finally {
        DCMedia.trim(inEditor() ? [session.activeSongId] : []);
      }
      return last;
    })();
    // Cleared here, not inside: a copy with nothing to do ends before `running` is even assigned.
    const mine = running;
    mine.finally(() => {
      if (running === mine) running = null;
      tell();
    });
    return running;
  }
  /** Forgets what was written (another folder was chosen: everything is written there anew). */
  function forget() {
    try {
      localStorage.removeItem(INDEX_KEY);
    } catch {}
  }
  return {
    status,
    ready,
    run,
    schedule,
    noteWritten,
    forget,
    onChange(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    get last() {
      return last;
    },
    get running() {
      return !!running;
    },
  };
})();
window.DCLibrarySync = DCLibrarySync;
