'use strict';
/* 6.11.0 storage: media one record each and in memory only for the song in use; backup copies of songs
   in use, repair from them; the analysis cache packed and limited; undo snapshots that share unchanged
   charts; the 存储明细 panel; deleting a song removes its files. Invented data only. */
const assert = require('node:assert/strict');
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id),
  same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m),
  keys = (prefix = '') =>
    new Promise((resolve, reject) => {
      const r = w.indexedDB.open('dancecube-studio-v2', 1);
      r.onsuccess = () => {
        const all = r.result.transaction('store').objectStore('store').getAllKeys();
        all.onsuccess = () => {
          r.result.close();
          resolve(all.result.map(String).filter((k) => k.startsWith(prefix)));
        };
        all.onerror = () => reject(all.error);
      };
      r.onerror = () => reject(r.error);
    });
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const C = w.DCCore,
      first = w.DC.state.activeSongId;
    await wait(1800); // stage 5 (tidy) has run

    // Media: one record each, an index, no single 'assets' record.
    const stored = await keys('asset:');
    assert(stored.length >= 2, 'one record per file');
    assert(!(await keys()).includes('assets'));
    assert((await keys()).includes('media-index'));
    same([...w.DC.loadedMedia].sort(), [...w.DC.assetNames].sort(), 'one song: all its files in memory');

    // A second song: after the import it is in use and the first song's bytes leave memory.
    const ch = w.DC.currentChart,
      audio = new Uint8Array(4096).map((_, i) => (i * 7) & 255),
      picture = new Uint8Array(2048).map((_, i) => (i * 3) & 255),
      zip = C.zipStore([
        {
          name: 'b.mc',
          data: new TextEncoder().encode(
            JSON.stringify(
              C.toMC(
                { ...ch, audioName: 'b.ogg', backgroundName: 'b.jpg', filename: 'b.mc' },
                {
                  title: 'Second',
                  artist: 'Fixture',
                },
              ),
            ),
          ),
        },
        { name: 'b.ogg', data: audio },
        { name: 'b.jpg', data: picture },
      ]);
    await w.__qa.importFiles([new w.File([zip], 'second.zip', { type: 'application/zip' })]);
    await until(() => w.DC.state.songs.length === 2 && w.DC.state.activeSongId !== first, 'import');
    const second = w.DC.state.activeSongId;
    await wait(200);
    const loaded = w.DC.loadedMedia;
    assert(loaded.length >= 2 && loaded.every((k) => k.startsWith('song-' + second)), 'only the new song');
    assert((await keys('asset:')).length >= stored.length + 2, 'new files stored');

    // Back to the first song: its files are read again.
    doc.querySelector(`[data-song-select="${first}"]`).click();
    await until(() => w.DC.state.activeSongId === first, 'switch');
    await until(() => w.DC.loadedMedia.some((k) => !k.startsWith('song-')), 'first song media read');
    assert(!w.DC.loadedMedia.some((k) => k.startsWith('song-' + second)), 'second song let go');

    // Backups: an edit makes the copy of the song in use; five quiet minutes (forced here) remove it.
    w.DCBackups.ensure(first);
    await wait(100);
    assert((await keys('backup:')).includes('backup:' + first));
    await wait(1000); // the switch has finished its own saves
    await w.DCBackups.sweep();
    assert(!(await keys('backup:')).length, 'copies gone after the quiet time');

    // Repair: a broken chart record is taken from the copy, the broken record kept aside.
    w.DCBackups.ensure(first);
    w.DC.flushSave();
    await wait(200);
    const chartKey = (await keys('chart:' + first + ':'))[0];
    await new Promise((resolve) => {
      const r = w.indexedDB.open('dancecube-studio-v2', 1);
      r.onsuccess = () => {
        const tx = r.result.transaction('store', 'readwrite');
        tx.objectStore('store').put({ broken: true }, chartKey);
        tx.oncomplete = () => {
          r.result.close();
          resolve();
        };
      };
    });
    w.localStorage.removeItem('dc-studio-session-v3');
    const back = await w.DC.savedPieces();
    same([...back.repaired], [first], 'repaired from the copy');
    assert.equal(back.lost.length, 0);
    assert(
      back.value.songs.find((s) => s.id === first).charts.every((c) => Array.isArray(c.notes)),
      'every chart usable',
    );
    assert((await keys('quarantine:')).includes('quarantine:' + chartKey), 'broken record kept');
    w.DC.flushSave();
    await wait(200);

    // Analysis cache: packed and unpacked unchanged; the oldest goes when the limit is reached.
    const A = w.DCAnalysisCache,
      frames = Array.from({ length: 2000 }, (_, i) => ({
        bandFlux: Array(1200).fill(i % 7),
        rms: 0.25,
        peak: 0.5,
        db: -12,
        bands: Array(1200).fill(0.5),
        flux: 0.125,
        onset: i % 2,
      })),
      analysis = { version: 4, duration: 10, hop: 0.005, frames, onsetTimes: [{ time: 1, strength: 1 }] },
      round = A.unpack(A.pack(analysis));
    same(round.frames[3], frames[3], 'pack and unpack');
    A.setLimitMB(50);
    await A.put('x.ogg:1:120', analysis);
    await A.put('x.ogg:2:120', analysis);
    await A.get('x.ogg:1:120'); // used again: now the newer one
    await A.put('x.ogg:3:120', analysis);
    const left = (await A.entries()).map((e) => e.key).sort();
    same(left, ['x.ogg:1:120', 'x.ogg:3:120'], 'the one used longest ago went');
    assert(!(await keys('analysis:')).includes('analysis:x.ogg:2:120'));
    await A.clear();
    A.setLimitMB(300);

    // Undo across songs: snapshots share unchanged charts, the restored state is right.
    const lanes = () => JSON.stringify(w.DC.currentChart.notes.map((n) => n.lane)),
      mirror = () => {
        $('mirrorScope').value = 'all';
        doc.querySelector('[data-mirror="horizontal"]').click();
      };
    $('editModeBtn').click();
    const firstBefore = lanes();
    mirror();
    assert.notEqual(lanes(), firstBefore, 'mirrored');
    const firstMirrored = lanes();
    doc.querySelector(`[data-song-select="${second}"]`).click();
    await until(() => w.DC.state.activeSongId === second, 'switch 2');
    const secondBefore = lanes();
    mirror();
    assert.notEqual(lanes(), secondBefore);
    $('undoBtn').click();
    await until(() => lanes() === secondBefore, 'undo in song 2');
    const written = w.DC.flushSave(false).written;
    assert(written.length <= 1, 'undo rewrote only the chart in use: ' + written.length);
    const firstChart = () => {
      const s = w.DC.state.songs.find((x) => x.id === first);
      return JSON.stringify(s.charts.find((c) => c.id === s.activeChartId).notes.map((n) => n.lane));
    };
    assert.equal(firstChart(), firstMirrored, 'the other song keeps its change');
    $('undoBtn').click();
    await until(() => firstChart() === firstBefore, 'undo in song 1');
    $('redoBtn').click();
    await until(() => firstChart() === firstMirrored, 'redo');

    // 存储明细
    const report = await w.DCStorageReport.measure();
    assert.equal(report.songs.length, 2);
    assert(report.songs.every((s) => s.media > 0 && s.chartBytes > 0));
    assert(report.totals.media >= 4096 + 2048);
    $('storageBtn').click();
    await until(
      () => doc.querySelectorAll('.storage-table tbody tr:not(.storage-group)').length === 2,
      'panel',
    );
    assert($('analysisLimit'));
    $('modal').close();

    // Deleting the second song removes its files and its copy at once.
    const secondFiles = (await keys('asset:')).filter((k) => k.includes('song-' + second));
    assert(secondFiles.length >= 2);
    if (w.DC.state.activeSongId !== second) {
      doc.querySelector(`[data-song-select="${second}"]`).click();
      await until(() => w.DC.state.activeSongId === second, 'switch 3');
    }
    $('deleteSongBtn').click();
    $('deleteLocalSaved').checked = true;
    $('deleteLocalSaved').dispatchEvent(new w.Event('change'));
    $('deleteLocalConfirm').click();
    await until(() => w.DC.state.songs.length === 1, 'delete');
    await wait(300);
    assert(!(await keys('asset:')).some((k) => k.includes('song-' + second)), 'files removed');
    assert(!(await keys('backup:')).includes('backup:' + second));

    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log('PASS 6.11.0 storage: media per record and per song, backups, analysis limit, undo, panel.');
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
