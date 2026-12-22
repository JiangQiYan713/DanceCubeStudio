'use strict';
/* 6.11.0: a start from a save of an older version (the library as one record 'session', all media in one
   record 'assets', a ZIP copy per song 'package:<id>') ends in the new layout with nothing lost, and the
   old records are removed. Two app windows share one database. Invented data only. */
const assert = require('node:assert/strict');
const harness = require.resolve('./app-harness.cjs');
const pageKeys = (w) =>
  new Promise((resolve, reject) => {
    const r = w.indexedDB.open('dancecube-studio-v2', 1);
    r.onsuccess = () => {
      const all = r.result.transaction('store').objectStore('store').getAllKeys();
      all.onsuccess = () => {
        r.result.close();
        resolve(all.result.map(String));
      };
      all.onerror = () => reject(all.error);
    };
    r.onerror = () => reject(r.error);
  });
function store(w, job) {
  return new Promise((resolve, reject) => {
    const r = w.indexedDB.open('dancecube-studio-v2', 1);
    r.onsuccess = () => {
      const tx = r.result.transaction('store', 'readwrite'),
        st = tx.objectStore('store'),
        out = job(st);
      tx.oncomplete = () => {
        r.result.close();
        resolve(out);
      };
      tx.onerror = () => reject(tx.error);
    };
    r.onerror = () => reject(r.error);
  });
}
(async () => {
  let w;
  try {
    // First window: the current layout, then rewritten by hand into the old one.
    let h = require(harness);
    w = h.w;
    await h.until(() => w.DC?.state && w.document.getElementById('boot').hidden, 'first boot');
    await h.wait(2200); // its stage 5 is through before the database is rewritten
    const state = w.DC.state,
      names = w.DC.assetNames;
    const media = await new Promise((resolve) => {
      const r = w.indexedDB.open('dancecube-studio-v2', 1);
      r.onsuccess = () => {
        const st = r.result.transaction('store').objectStore('store'),
          out = [];
        let left = names.length;
        for (const n of names) {
          const g = st.get('asset:' + n);
          g.onsuccess = () => {
            out.push([n, { data: g.result.data, mime: g.result.mime }]);
            if (!--left) {
              r.result.close();
              resolve(out);
            }
          };
        }
      };
    });
    assert.equal(media.length, names.length);
    w.__qa?.pause();
    await store(w, (st) => {
      st.clear();
      st.put(state, 'session');
      st.put(media, 'assets');
      st.put({ format: 'zip', blob: new w.Blob([new Uint8Array(10)]) }, 'package:' + state.activeSongId);
    });
    // The first window stays open and idle: closing it would leave its timers without a page.

    // Second window: starts from the old layout.
    delete require.cache[harness];
    h = require(harness);
    w = h.w;
    await h.until(() => w.DC?.state && w.document.getElementById('boot').hidden, 'second boot');
    const again = w.DC.state;
    assert.equal(again.songs.length, state.songs.length);
    assert.equal(
      JSON.stringify(again.songs.map((s) => s.charts.map((c) => [c.id, c.notes.length]))),
      JSON.stringify(state.songs.map((s) => s.charts.map((c) => [c.id, c.notes.length]))),
      'every chart kept',
    );
    assert.equal(JSON.stringify([...w.DC.assetNames].sort()), JSON.stringify([...names].sort()));
    assert(w.DC.audioDuration > 0 || w.DC.loadedMedia.length > 0, 'music of the song in use read');
    await h.wait(2200); // stage 5
    const keys = await pageKeys(w);
    assert(keys.includes('session-v3') && keys.includes('media-index'));
    assert.equal(keys.filter((k) => k.startsWith('asset:')).length, names.length, 'one record per file');
    assert(!keys.includes('session') && !keys.includes('assets'), 'old records removed');
    assert(!keys.some((k) => k.startsWith('package:')), 'old ZIP copies removed');
    assert.equal(h.uiErrors.length, 0, h.uiErrors.map(String).join(';'));
    console.log('PASS 6.11.0 migration: old single records split, nothing lost, leftovers removed.');
  } finally {
    w?.__qa?.pause();
    w?.close();
  }
})()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
