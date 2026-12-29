/*
 * 6.18.8 头像缓存: each official account's avatar and avatar frame kept on this device (IndexedDB, keyed by the
 * account's user ID), so the account picker shows them when the login has run out or there is no network.
 * The pictures are fetched again only when the official address changes. The official image hosts allow
 * cross-origin reads (Access-Control-Allow-Origin: *).
 */
'use strict';
(function (root) {
  const DB = 'dancecube-faces',
    STORE = 'faces',
    MAX = 3 * 1024 * 1024;
  const urls = new Map(); // id → { face, frame } object URLs of the kept pictures
  let opened = null,
    loaded = null;
  function db() {
    if (opened) return opened;
    opened = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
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
    });
  }
  const key = (id) => String(Number(id) || '');
  function show(id, record) {
    const old = urls.get(id);
    if (old) for (const u of Object.values(old)) if (u) URL.revokeObjectURL(u);
    urls.set(id, {
      face: record?.face ? URL.createObjectURL(record.face) : '',
      frame: record?.frame ? URL.createObjectURL(record.frame) : '',
      at: record?.at || 0,
    });
  }
  /** Reads every kept picture once (at start); afterwards `get` answers at once. */
  function load() {
    if (loaded) return loaded;
    loaded = (async () => {
      try {
        const keys = await run('readonly', (s) => s.getAllKeys());
        for (const id of keys || []) show(String(id), await run('readonly', (s) => s.get(id)));
      } catch {}
    })();
    return loaded;
  }
  /** { face, frame } object URLs kept for this user ID ('' when none). */
  const get = (id) => urls.get(key(id)) || { face: '', frame: '' };
  /** When this account's pictures were last checked (ms), 0 when never. */
  const checked = (id) => urls.get(key(id))?.at || 0;
  async function fetchPicture(url) {
    if (!url) return null;
    const answer = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!answer.ok) throw Error('HTTP ' + answer.status);
    const blob = await answer.blob();
    if (!/^image\//.test(blob.type) || blob.size > MAX) throw Error('不是可用的图片');
    return blob;
  }
  /** Keeps the account's current avatar and frame (official addresses, already checked by mediaURL).
      6.18.19: the two pictures are kept on their own — a picture that cannot be read keeps the copy there was
      (or none) without dropping the other — and a missing copy is read again. The picture is kept as the
      official file, so moving (animated) frames keep moving. */
  async function remember(id, faceUrl, frameUrl) {
    const k = key(id);
    if (!k) return false;
    await load();
    faceUrl = faceUrl || '';
    frameUrl = frameUrl || '';
    const old = (await run('readonly', (s) => s.get(k)).catch(() => null)) || {};
    const keep = async (name, url) => {
      if (!url) return { url: '', blob: null };
      if (old[name + 'Url'] === url && old[name]) return { url, blob: old[name] };
      try {
        return { url, blob: await fetchPicture(url) };
      } catch {
        // offline or refused: the old copy, if any, stays shown
        return { url: old[name] ? old[name + 'Url'] : '', blob: old[name] || null, failed: true };
      }
    };
    let f = await keep('face', faceUrl),
      fr = await keep('frame', frameUrl);
    // when a read failed (likely offline), an empty address does not clear the copy kept before either
    const failed = f.failed || fr.failed,
      kept = (name) => ({ url: old[name] ? old[name + 'Url'] : '', blob: old[name] || null });
    if (failed && !faceUrl) f = kept('face');
    if (failed && !frameUrl) fr = kept('frame');
    const record = { faceUrl: f.url, face: f.blob, frameUrl: fr.url, frame: fr.blob, at: Date.now() };
    const changed = record.face !== (old.face || null) || record.frame !== (old.frame || null);
    // a failed read is tried again next time (not counted as checked)
    if (failed) record.at = old.at || 0;
    await run('readwrite', (s) => s.put(record, k)).catch(() => {});
    if (changed || !urls.get(k)) show(k, record);
    else urls.get(k).at = record.at;
    if (changed) root.dispatchEvent?.(new CustomEvent('dc-account-faces', { detail: { id: k } }));
    return changed;
  }
  async function forget(id) {
    const k = key(id);
    if (!k) return;
    await run('readwrite', (s) => s.delete(k)).catch(() => {});
    show(k, null);
    urls.delete(k);
  }
  root.DCAccountFaces = { load, get, checked, remember, forget };
  load();
})(window);
