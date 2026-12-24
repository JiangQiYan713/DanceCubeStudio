'use strict';
/* 6.13.0: the task terminal (shown only for slow work, 停止, errors, the record of an interrupted task),
   the library page without a loaded song (group tabs, sort menu, 新建 menu, a difficulty before 编辑,
   ⚙ 管理 with moving, exporting and deleting several songs), export song by song, and the converter's
   rules (MP3 passes, other music asks first, the component goes after 24 hours unless kept, converted
   copies after their days). Invented data only. */
process.env.DC_TEST_HOME = '1';
const assert = require('node:assert/strict');
const { w, doc, downloads, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);
const plain = (x) => JSON.parse(JSON.stringify(x));
const cards = () => doc.querySelectorAll('[data-lib-song]');
async function idb(run) {
  const d = await new Promise((resolve, reject) => {
    const r = w.indexedDB.open('dancecube-tools', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return new Promise((resolve, reject) => {
    const tx = d.transaction('files', 'readwrite'),
      r = run(tx.objectStore('files'));
    tx.oncomplete = () => {
      d.close();
      resolve(r?.result);
    };
    tx.onerror = () => reject(tx.error);
  });
}
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const qa = w.__qa,
      T = w.DCTask;

    // Start: 主页, and no song's music or pictures read.
    assert.equal(doc.documentElement.dataset.appPage, 'home');
    assert.equal(qa.loadedMedia(), 0, 'nothing loaded at start');
    assert.equal(qa.decoded(), false);

    // The task terminal: quick work never shows it; slow work does, and 停止 ends it at once.
    let result = await T.run('quick', async () => 7);
    assert.deepEqual(plain(result), { ok: true, value: 7 });
    assert(!$('taskDialog')?.open, 'quick work shows nothing');
    let reached = false;
    const slow = T.run('slow fixture', async (t) => {
      t.step('第一步');
      await wait(600);
      t.check();
      reached = true;
    });
    await until(() => $('taskDialog')?.open, 'terminal shown');
    assert.match($('taskLog').textContent, /第一步/);
    assert.equal((await T.run('second', async () => 1)).busy, true, 'one task at a time');
    $('taskStop').click();
    result = await slow;
    assert.equal(result.stopped, true);
    await wait(700);
    assert.equal(reached, false, 'the work stops at its next check');
    assert(!$('taskDialog').open);
    result = await T.run('failing fixture', async () => {
      throw Error('fixture failure');
    });
    assert.equal(result.error.message, 'fixture failure');
    assert($('taskDialog').open, 'an error stays on screen');
    assert.equal($('taskClose').hidden, false);
    $('taskClose').click();
    const history = T.history();
    assert.deepEqual(plain(history.slice(0, 3).map((h) => h.result)), ['error', 'stopped', 'ok']);
    assert.equal(history[1].steps[0][0], '第一步');
    // A task still marked as running at start is reported once, then kept in the record.
    w.localStorage.setItem('dc-studio-task-running', JSON.stringify({ title: '导出', step: '(3/9)', at: 1 }));
    assert.equal(T.interrupted().step, '(3/9)');
    assert.equal(T.interrupted(), null);
    assert.equal(T.history()[0].result, 'interrupted');

    // 6.14.0: 工具 has no 导入 / 导出 (the library page's ＋ 新建 and ⚙ 管理 do that).
    w.DCPages.show('tools');
    assert(!doc.querySelector('[data-page-tool="export"],[data-page-tool="import"]'));
    // Export from the library page (no song open): every song, built song by song.
    w.DCPages.show('library');
    $('libManageBtn').click();
    $('libPickAll').click();
    $('libExportPicked').click();
    assert(
      ![...$('exportScope').options].some((o) => o.value === 'song'),
      'no "current song" outside the editor',
    );
    let before = downloads.length;
    $('packageExportForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => downloads.length > before && !T.busy, 'library export');
    const zip = downloads.at(-1);
    assert.equal(qa.loadedMedia(), 0, 'export lets go of each song');
    assert.match(T.history()[0].title, /导出《/);
    $('libManageDone').click();

    // A second song in a group: tabs 全部 / the group / 未分组.
    const group = qa.groupFor('收藏 A');
    await qa.importFiles(
      [new w.File([await zip.arrayBuffer()], 'copy.zip', { type: 'application/zip' })],
      group,
    );
    assert.equal(w.DC.state.songs.length, 2);
    assert.equal(qa.loadedMedia(), 0, 'an import from outside the editor only stores the files');
    w.DCPages.show('library');
    const tabs = [...doc.querySelectorAll('[data-lib-tab]')].map((b) =>
      b.textContent.replace(/\s+/g, ' ').trim(),
    );
    assert.deepEqual(tabs, ['全部 2', '收藏 A 1', '未分组 1']);
    assert.equal(cards().length, 2);
    doc.querySelector('[data-lib-tab="' + group + '"]').click();
    assert.equal(cards().length, 1);
    assert.equal(w.DCPages.tab, group);
    doc.querySelector('[data-lib-tab="all"]').click();
    assert(!doc.querySelector('.lib-card.current'), 'no 编辑中 mark');

    // 排序 opens its choices; one click picks one.
    $('libSortBtn').click();
    assert.equal($('libSortMenu').hidden, false);
    assert.equal(doc.querySelectorAll('[data-lib-sort]').length, 3);
    doc.querySelector('[data-lib-sort="artist"]').click();
    assert.equal(w.DC.state.library.sort, 'artist');
    assert.equal($('libSortMenu').hidden, true);
    assert.match($('libSortName').textContent, /艺术家/);
    // ＋新建: blank song or files.
    $('libNewBtn').click();
    assert.equal($('libNewMenu').hidden, false);
    assert.deepEqual(plain([...doc.querySelectorAll('[data-lib-new]')].map((b) => b.dataset.libNew)), [
      'blank',
      'package',
      'media',
    ]);
    assert.match($('libNewMenu').textContent, /自制谱商店直接下载到本地歌曲库/);
    doc.body.click();
    assert.equal($('libNewMenu').hidden, true);

    // The sheet: a difficulty first, then 编辑 / 试玩 with their marks.
    cards()[0].click();
    assert.equal($('libSheet').hidden, false);
    const song = w.DC.state.songs.find((s) => s.id === w.DCPages.picked);
    if (song.charts.length > 1) assert($('libOpenEditor').disabled && $('libOpenPlay').disabled);
    doc.querySelector('[data-lib-chart="' + song.charts[0].id + '"]').click();
    assert.match($('libOpenEditor').textContent, /✏️\s*编辑/);
    assert.match($('libOpenPlay').textContent, /🎮\s*试玩/);
    assert.equal(qa.loadedMedia(), 0, 'choosing reads nothing');
    $('libOpenEditor').click();
    await until(() => w.DCPages.current === 'editor', 'editor');
    assert.equal(w.DC.state.activeSongId, song.id);
    assert.equal(w.DC.currentChart.id, song.charts[0].id);
    assert(qa.loadedMedia() > 0 && qa.decoded(), 'the song is read when it opens');
    assert.match(T.history()[0].title, /^编辑：/);
    w.DCPages.show('library');
    assert.equal(qa.loadedMedia(), 0, 'leaving the editor lets go of the song');
    assert.equal(qa.decoded(), false);

    // ⚙ 管理: tick, move, export several, delete several.
    $('libManageBtn').click();
    assert.equal($('libManageBar').hidden, false);
    assert($('libSheet').hidden, 'no sheet while managing');
    assert(doc.querySelector('.lib-tick'));
    assert($('libExportPicked').disabled);
    $('libPickAll').click();
    assert.match($('libPickedCount').textContent, /已选 2 首/);
    $('libMoveTo').value = group;
    $('libMoveTo').dispatchEvent(new w.Event('change'));
    assert(w.DC.state.songs.every((s) => s.groupId === group));
    $('libPickAll').click();
    $('libExportPicked').click();
    assert.equal($('exportScope').value, 'chosen');
    $('exportFormat').value = 'zip';
    before = downloads.length;
    $('packageExportForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => downloads.length > before && !T.busy, 'export of the ticked songs');
    const files = await w.DCCore.unzip(await downloads.at(-1).arrayBuffer());
    assert(files.some((f) => f.name === 'dc-library.json'));
    assert.equal(new Set(files.filter((f) => /\.mc$/.test(f.name)).map((f) => f.name.split('/')[1])).size, 2);
    assert(files.every((f) => f.name === 'dc-library.json' || f.name.startsWith('收藏 A/')));
    $('libPickNone').click();
    cards()[1].click();
    const doomed = cards()[1].dataset.libSong;
    $('libDeletePicked').click();
    assert.match($('modalBody').textContent, /删除 1 首歌曲/);
    $('deleteManySaved').checked = true;
    $('deleteManySaved').dispatchEvent(new w.Event('change'));
    $('deleteManyConfirm').click();
    await until(() => w.DC.state.songs.length === 1 && !T.busy, 'deleted');
    assert(!w.DC.state.songs.some((s) => s.id === doomed));
    assert.equal($('libManageBar').hidden, true, 'done after deleting');
    assert.equal(cards().length, 1);

    // The converter: MP3 passes; other music asks; leaving it out adds nothing.
    const C = w.DCConvert,
      mp3 = new w.File([new Uint8Array([1, 2, 3])], 'a.mp3', { type: 'audio/mpeg' }),
      flac = new w.File([new Uint8Array([1, 2, 3])], 'b.flac', { type: 'audio/flac' });
    assert(C.isMP3(mp3) && !C.isMP3(flac) && C.isMedia(flac));
    assert(C.isVideo(new w.File([], 'c.mkv')) && !C.isMedia(new w.File([], 'd.zip')));
    assert.equal((await C.prepareMusic(mp3)).name, 'a.mp3');
    const asking = C.prepareMusic(flac);
    await until(() => $('convertYes'), 'asked');
    assert($('convertAsIs'), 'music may be kept as it is');
    $('convertSkip').click();
    assert.equal(await asking, null);
    // The component: gone after 24 hours unused, unless kept; converted copies after their days.
    const day = 86400000,
      now = Date.now();
    await idb((st) => {
      st.put({ version: C.CORE.version, keep: false, lastUsed: now - 25 * 3600000 }, 'core:meta');
      st.put(new w.Blob(['js']), 'core:js');
      st.put(new w.Blob(['wasm']), 'core:wasm');
      st.put({ name: 'old.mp3', createdAt: now - 8 * day, blob: new w.Blob(['x']) }, 'out:1');
      st.put({ name: 'new.mp3', createdAt: now - day, blob: new w.Blob(['x']) }, 'out:2');
    });
    assert.equal(C.keepDays(), 7);
    await C.tidy(now);
    assert.equal(await C.meta(), undefined, 'unused for 24 hours: removed');
    assert.deepEqual(plain(await idb((st) => st.getAllKeys())), ['out:2']);
    await idb((st) => {
      st.put({ version: C.CORE.version, keep: true, lastUsed: now - 30 * day }, 'core:meta');
    });
    await C.tidy(now);
    assert.equal((await C.meta()).keep, true, 'kept on this device');
    w.localStorage.setItem('dc-studio-convert-keep-days', '0');
    await C.tidy(now);
    assert.deepEqual(plain(await idb((st) => st.getAllKeys())), ['core:meta'], 'not kept: copies go');

    await wait(50);
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS task terminal, library page without a loaded song (tabs, sort, 新建, difficulty, ⚙ 管理), export song by song, converter rules (6.13.0).',
    );
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
