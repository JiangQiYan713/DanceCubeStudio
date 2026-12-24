/* 6.14.0 官方曲绘缓存: covers of official songs, found by song number through the official ranking list
   (account page, 官方公开数据), are kept on this device with the picture itself, so they are neither
   asked for nor downloaded again while they are fresh. Default 24 hours; the user picks the time, 0
   keeps nothing; 清除 removes them at once. Own IndexedDB database, apart from the library. */
'use strict';
(function (root) {
  const DB = 'dancecube-official-cache',
    STORE = 'covers',
    KEY = 'dc-studio-official-cover-hours',
    CHOICES = [0, 1, 6, 24, 72, 168, 720],
    DEFAULT = 24,
    urls = new Map(), // song id → object URL of the kept picture, for this page
    pending = new Map();
  let opened = null;
  function hours() {
    try {
      const raw = localStorage.getItem(KEY),
        value = Number(raw);
      return raw !== null && CHOICES.includes(value) ? value : DEFAULT;
    } catch {
      return DEFAULT;
    }
  }
  function setHours(value) {
    if (!CHOICES.includes(+value)) return;
    try {
      localStorage.setItem(KEY, String(+value));
    } catch {}
    if (+value === 0) clear().catch(() => {});
    else tidy().catch(() => {});
  }
  function db() {
    if (opened) return opened;
    opened = new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(Error('IndexedDB 不可用'));
      const r = root.indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch((e) => {
      opened = null;
      throw e;
    });
    return opened;
  }
  async function run(mode, work) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, mode),
        r = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  const fresh = (record, now = Date.now()) => record && now - record.at < hours() * 3600000;
  function show(id, record) {
    if (!record?.blob) return record?.url || '';
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(record.blob));
    return urls.get(id);
  }
  async function keep(id, url) {
    let blob = null;
    if (url)
      try {
        const response = await fetch(url, {
          mode: 'cors',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (response.ok && /^image\//.test(response.headers.get('content-type') || 'image/'))
          blob = await response.blob();
      } catch {}
    const record = { id, url: url || '', blob, at: Date.now() };
    await run('readwrite', (s) => s.put(record, id)).catch(() => {});
    return record;
  }
  /**
   * The cover of song `id`. `lookup()` answers its address (asks the official service); it is called only
   * when nothing fresh is kept. Returns an address for <img> (a kept picture, or the official one), or ''.
   */
  async function get(id, lookup) {
    id = Number(id);
    if (!(id > 0)) return '';
    if (hours() === 0) return (await lookup()) || '';
    if (pending.has(id)) return pending.get(id);
    const job = (async () => {
      const record = await run('readonly', (s) => s.get(id)).catch(() => null);
      if (fresh(record)) return show(id, record);
      urls.delete(id);
      const url = await lookup();
      return show(id, await keep(id, url));
    })();
    pending.set(id, job);
    try {
      return await job;
    } finally {
      pending.delete(id);
    }
  }
  /** A cover whose address is already known (a ranking list gives it): kept the same way. */
  function fromURL(id, url) {
    return get(id, async () => url);
  }
  async function stats() {
    const all = (await run('readonly', (s) => s.getAll()).catch(() => [])) || [];
    return { count: all.length, bytes: all.reduce((n, r) => n + (r?.blob?.size || 0), 0) };
  }
  async function clear() {
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
    await run('readwrite', (s) => s.clear()).catch(() => {});
  }
  /** Removes what is older than the chosen time (at start and when the time changes). */
  async function tidy(now = Date.now()) {
    if (hours() === 0) return clear();
    const keys = (await run('readonly', (s) => s.getAllKeys()).catch(() => [])) || [],
      all = (await run('readonly', (s) => s.getAll()).catch(() => [])) || [],
      old = keys.filter((k, i) => !fresh(all[i], now));
    if (old.length) await run('readwrite', (s) => old.forEach((k) => s.delete(k))).catch(() => {});
    // The address list of 6.6.0–6.13.0 (30 days in localStorage) is replaced by this cache.
    try {
      localStorage.removeItem('dc-official-covers');
    } catch {}
  }
  const label = (h) => (h === 0 ? '不保留' : h < 24 ? h + ' 小时' : h / 24 + ' 天');
  root.DCOfficialCovers = { get, fromURL, hours, setHours, stats, clear, tidy, CHOICES, label, KEY };
})(window);
