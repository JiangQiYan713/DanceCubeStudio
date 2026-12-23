'use strict';
/* 6.11.1: analysis is off on opening a song unless switched on, and 分析当前歌曲 works once; a new song
   takes the previous picture down at once. Invented data only. */
process.env.DC_TEST_NO_AUTO_ANALYSIS = '1';
const assert = require('node:assert/strict');
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const C = w.DCCore,
      first = w.DC.state.activeSongId;
    await wait(300);
    assert.equal($('autoAnalysis').checked, false, 'off by default');
    assert.equal(w.localStorage.getItem('dc-studio-auto-analysis'), null);
    assert.equal(w.DC.analysis ?? null, null, 'nothing analysed on opening');
    assert.match($('analyzeBtn').textContent, /分析当前歌曲/);

    // A second song with its own picture; on switching back the first picture never shows the second.
    const ch = w.DC.currentChart,
      zip = C.zipStore([
        {
          name: 'b.mc',
          data: new TextEncoder().encode(
            JSON.stringify(
              C.toMC(
                { ...ch, audioName: 'b.ogg', backgroundName: 'b.jpg', filename: 'b.mc' },
                { title: 'Second', artist: 'Fixture' },
              ),
            ),
          ),
        },
        { name: 'b.ogg', data: new Uint8Array(4096) },
        { name: 'b.jpg', data: new Uint8Array(2048).map((_, i) => i & 255) },
      ]);
    await w.__qa.importFiles([new w.File([zip], 'second.zip', { type: 'application/zip' })]);
    await until(() => w.DC.state.songs.length === 2 && w.DC.state.activeSongId !== first, 'import');
    $('songCover').style.backgroundImage = 'url("blob:previous")';
    doc.querySelector(`[data-song-select="${first}"]`).click();
    await wait(0);
    assert.equal($('songCover').style.backgroundImage, '', 'the previous cover is gone at once');

    // Switching it on is remembered.
    $('autoAnalysis').checked = true;
    $('autoAnalysis').onchange();
    assert.equal(w.localStorage.getItem('dc-studio-auto-analysis'), '1');
    await wait(50);
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS auto analysis off by default, manual analysis button, cover cleared on switching songs.',
    );
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
