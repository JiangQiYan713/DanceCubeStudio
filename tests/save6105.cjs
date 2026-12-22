'use strict';
/* 6.10.5: the library is saved in pieces. A full save writes the outline and every chart; an ordinary save
   writes the outline and the chart being edited only; the pieces read back into the same library; the old
   single-piece copy in localStorage goes. Invented data only. */
const assert = require('node:assert/strict');
const { w, uiErrors, until, wait } = require('./app-harness.cjs');
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
const keysInDB = () =>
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
(async () => {
  try {
    await until(() => w.DC?.state && w.document.getElementById('boot').hidden, 'boot');
    const state = w.DC.state,
      expected = state.songs.flatMap((s) => s.charts.map((c) => 'chart:' + s.id + ':' + c.id)),
      activeKey = 'chart:' + state.activeSongId + ':' + state.activeChartId;
    assert(expected.length >= 2, 'more than one chart to tell the saves apart');
    w.localStorage.setItem('dc-studio-session-v2', '{"old":true}');

    const full = w.DC.flushSave();
    assert.equal(full.full, true);
    // 6.11.0: a full save writes only what changed (the start already stored every chart) and drops
    // the records of charts that are gone.
    same([...full.written], [activeKey]);
    await wait(200);
    const keys = await keysInDB();
    assert(keys.includes('session-v3'));
    same(keys.filter((k) => k.startsWith('chart:')).sort(), [...expected].sort());
    assert.equal(w.localStorage.getItem('dc-studio-session-v2'), null, 'old copy removed');

    // An ordinary save: the chart being edited only.
    const light = w.DC.flushSave(false);
    same([...light.written], [activeKey]);
    await wait(150);
    const local = JSON.parse(w.localStorage.getItem('dc-studio-session-v3'));
    same(Object.keys(local.charts), [activeKey], 'localStorage holds one chart');
    assert(local.skeleton.songs.every((s) => Array.isArray(s.chartIds) && !s.charts));
    assert(!local.skeleton.charts, 'no notes in the outline');

    // Read back the way a start reads it.
    const back = await w.DC.savedPieces();
    assert(back);
    assert.equal(back.value.songs.length, state.songs.length);
    for (const song of state.songs) {
      const again = back.value.songs.find((s) => s.id === song.id);
      assert.equal(
        JSON.stringify(again.charts.map((c) => [c.id, c.notes.length])),
        JSON.stringify(song.charts.map((c) => [c.id, c.notes.length])),
      );
    }
    assert.equal(back.value.activeChartId, state.activeChartId);
    assert.equal(back.value.charts.length, state.charts.length);

    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log('PASS 6.10.5: saved in pieces, ordinary saves write one chart, read back whole.');
  } finally {
    w.__qa?.pause();
    w.close();
  }
})()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
