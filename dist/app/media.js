/*
 * Media files of the library (music, pictures, show resources), 6.11.0.
 *
 * Each file is one IndexedDB record 'asset:<name>' ({ data, mime, crc }); 'media-index' lists all of them
 * as name → { mime, size, crc }. The `assets` map keeps every name, but only the songs in use hold their
 * bytes: the others hold a stub { stub: true, mime, size, crc } and are read when needed (ensureSong).
 * Code that reads the bytes of another song (export, merge, playtest, REC) calls ensureSongs first.
 *
 * Records are written when they are new or changed (persist). Within a session a record is never deleted
 * because undo may bring its name back; names nobody uses any more are removed at the next start (gc),
 * and deleting a song removes its files at once (drop).
 */
'use strict';
const DCMedia = (() => {
  const INDEX = 'media-index',
    PREFIX = 'asset:',
    written = new Map(); // name → the record or stub known to be stored
  const isStub = (r) => !!r?.stub;
  /** mime, size and checksum of a record or stub; the checksum is worked out once per record. */
  function meta(r) {
    if (!r) return null;
    if (isStub(r)) return { mime: r.mime || '', size: r.size || 0, crc: r.crc };
    if (r.crc === undefined)
      try {
        r.crc = C.crc32(r.data);
      } catch {
        r.crc = 0;
      }
    return { mime: r.mime || '', size: r.data?.byteLength ?? r.data?.length ?? 0, crc: r.crc };
  }
  const stubOf = (m) => ({ stub: true, mime: m.mime, size: m.size, crc: m.crc });
  /** Same file: the same record, or the same size and checksum. */
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    const x = meta(a),
      y = meta(b);
    return x.size === y.size && x.crc === y.crc;
  }
  function keysOf(item) {
    return DCLocalLibrary.scoped(item, session.songs, assets).map((f) => f.key);
  }
  /** Writes new and changed records of `next` and the index, in one transaction. */
  async function persist(next = assets) {
    const put = [],
      index = {};
    for (const [k, r] of next) {
      index[k] = meta(r);
      if (isStub(r) || written.get(k) === r) continue;
      put.push([PREFIX + k, { data: r.data, mime: r.mime || '', crc: index[k].crc }]);
    }
    const run = writeChain.catch(() => {}).then(() => DCStore.write({ put: [...put, [INDEX, index]] }));
    writeChain = run.catch(() => {});
    await run;
    for (const [k] of put) written.set(k.slice(PREFIX.length), next.get(k.slice(PREFIX.length)));
  }
  /** Reads the bytes of the given names into `assets` where they are stubs. Missing records stay stubs. */
  async function load(keys) {
    const want = keys.filter((k) => isStub(assets.get(k)));
    if (!want.length) return;
    const found = await DCStore.getMany(want.map((k) => PREFIX + k));
    want.forEach((k, i) => {
      const r = found[i],
        current = assets.get(k);
      if (!r?.data || !isStub(current)) return;
      const record = { data: r.data, mime: r.mime || current.mime, crc: r.crc ?? current.crc };
      assets.set(k, record);
      written.set(k, record);
    });
  }
  const ensureSong = (item) => (item ? load(keysOf(item)) : Promise.resolve());
  const ensureSongs = (items) => load(items.flatMap((item) => keysOf(item)));
  /** Lets go of the bytes of every song but the given ones (only bytes that are stored). */
  function trim(keep = [session.activeSongId]) {
    const kept = new Set(session.songs.filter((s) => keep.includes(s.id)).flatMap(keysOf));
    for (const [k, r] of assets)
      if (!kept.has(k) && !isStub(r) && written.get(k) === r) {
        const stub = stubOf(meta(r));
        assets.set(k, stub);
        written.set(k, stub);
      }
  }
  /** A copy of `assets` for the undo history: other songs keep stubs only. */
  function snapshotMap() {
    const kept = new Set(keysOf(activeSong())),
      out = new Map();
    for (const [k, r] of assets)
      out.set(k, !kept.has(k) && !isStub(r) && written.get(k) === r ? stubOf(meta(r)) : r);
    return out;
  }
  /** One record by name, without keeping it in `assets` (song covers). */
  async function read(key) {
    const r = await DCStore.get(PREFIX + key);
    return r?.data ? r : null;
  }
  /**
   * At start: the stubs of every stored file. A save from before 6.11.0 (one record 'assets') is
   * split into records first; returns { map, migrated }.
   */
  async function start() {
    written.clear();
    let index = await DCStore.get(INDEX).catch(() => null),
      migrated = false;
    if (!index) {
      const old = await DCStore.get('assets').catch(() => null);
      index = {};
      if (Array.isArray(old) && old.length) {
        // Written in parts of about 32 MB so one transaction never holds the whole library.
        let part = [],
          bytes = 0;
        for (const [k, r] of old) {
          if (!r?.data) continue;
          const m = meta(r);
          index[k] = m;
          part.push([PREFIX + k, { data: r.data, mime: r.mime || '', crc: m.crc }]);
          bytes += m.size;
          if (bytes > 32 * 1048576) {
            await DCStore.write({ put: part });
            part = [];
            bytes = 0;
          }
        }
        await DCStore.write({ put: [...part, [INDEX, index]], del: ['assets'] });
        migrated = true;
      }
    }
    const map = new Map();
    for (const [k, m] of Object.entries(index)) {
      const stub = stubOf(m);
      map.set(k, stub);
      written.set(k, stub);
    }
    return { map, migrated };
  }
  /** Fresh records that are not stored yet count as unwritten (a reset or the first start). */
  function forget() {
    written.clear();
  }
  /** Deletes the records of the given names now (deleting a song). */
  async function drop(keys) {
    if (!keys.length) return;
    const index = {};
    for (const [k, r] of assets) if (!keys.includes(k)) index[k] = meta(r);
    await DCStore.write({ del: keys.map((k) => PREFIX + k), put: [[INDEX, index]] });
    for (const k of keys) written.delete(k);
  }
  /** At start, with an empty undo history: records no name points to any more. Returns bytes freed. */
  async function gc() {
    const stored = await DCStore.keys(PREFIX),
      orphans = stored.filter((k) => !assets.has(k.slice(PREFIX.length)));
    if (orphans.length) await DCStore.write({ del: orphans });
    return orphans.length;
  }
  /** name → { mime, size, crc } of the library as it is now. */
  function sizes() {
    const out = new Map();
    for (const [k, r] of assets) out.set(k, meta(r));
    return out;
  }
  return {
    isStub,
    meta,
    same,
    keysOf,
    persist,
    load,
    ensureSong,
    ensureSongs,
    trim,
    snapshotMap,
    read,
    start,
    forget,
    drop,
    gc,
    sizes,
  };
})();
window.DCMedia = DCMedia;
