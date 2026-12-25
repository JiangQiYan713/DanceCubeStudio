'use strict';
/* 6.15.0: 自动写谱 as an optional component (asked, checked against files.json, kept or dropped on a new
   version); the library's song window (music preview with its state, a click outside cancels, 自动写谱
   button, 分组管理 beside the group tabs); the editor (歌曲库 button back to the difficulty choice,
   figures in 歌曲信息, 编辑区设置 with editor items only); 满分 / 全连 as records / all records.
   Invented data only; no request leaves the test. */
process.env.DC_TEST_OPTIONAL = '1';
const assert = require('node:assert/strict');
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);

// The music preview: jsdom has no media playback.
const playing = new Set();
w.HTMLMediaElement.prototype.play = async function () {
  playing.add(this);
};
w.HTMLMediaElement.prototype.pause = function () {
  playing.delete(this);
};

(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const C = w.DCCore;

    // ---- 可选组件: 自动写谱 is not part of the site, it comes when first used ----
    assert.equal(w.DCCharting, undefined, 'not loaded with the site');
    assert(!doc.querySelector('script[src*="charting"]'), 'no script tag for it');
    const manifest = JSON.parse(
      require('node:fs').readFileSync(require('node:path').join(__dirname, '../dist/files.json'), 'utf8'),
    );
    // Two files since 6.17.14: the engine and the 手序编排.
    const entries = ['optional/autochart/hands-writer.js', 'optional/autochart/charting.js'].map((p) =>
        manifest.files.find((f) => f.path === p),
      ),
      entry = { size: entries.reduce((a, f) => a + f.size, 0) };
    assert(
      entries.every((f) => f?.optional),
      'marked optional in files.json (the Android update leaves it out)',
    );
    let ready = w.DCOptional.ensure('autochart');
    await until(() => $('modal').open && $('optionalYes'), 'asked first');
    assert.match($('modalBody').textContent, /不随网站更新下载/);
    assert.equal($('optionalKeep').checked, false, 'not kept over an update by default');
    $('optionalNo').click();
    assert.equal(await ready, false, 'declined');
    assert.equal(w.DCCharting, undefined);
    ready = w.DCOptional.ensure('autochart');
    assert.equal($('modal').open, false);
    await until(() => $('modal').open && $('optionalYes'), 'asked again');
    $('optionalYes').click();
    const got = await ready;
    assert.equal(got, true, 'downloaded, checked and run: ' + $('taskLog')?.textContent);
    assert.equal(typeof w.DCCharting.generatePlan, 'function');
    assert.equal(typeof w.DCHandsWriter.assign, 'function');
    const [part] = await w.DCOptional.list();
    assert.equal(part.stored, true);
    assert.equal(part.size, entry.size);
    // A kept copy from another version goes at start, unless the user keeps it.
    await w.DCOptional.tidy();
    assert.equal((await w.DCOptional.list())[0].stored, true, 'same version stays');
    const realVersion = doc.querySelector('.version').textContent;
    for (const v of doc.querySelectorAll('.version')) v.textContent = '9.9.9';
    await w.DCOptional.tidy();
    for (const v of doc.querySelectorAll('.version')) v.textContent = realVersion;
    assert.equal((await w.DCOptional.list())[0].stored, false, 'dropped on a new version');

    // ---- A song with music, for the preview ----
    const ch = w.DC.currentChart,
      zip = C.zipStore([
        {
          name: 'p.mc',
          data: new TextEncoder().encode(
            JSON.stringify(
              C.toMC(
                { ...ch, audioName: 'p.ogg', filename: 'p.mc' },
                { title: 'Preview', artist: 'Fixture' },
              ),
            ),
          ),
        },
        { name: 'p.ogg', data: new Uint8Array(4096).map((_, i) => i & 255) },
      ]);
    await w.__qa.importFiles([new w.File([zip], 'preview.zip', { type: 'application/zip' })]);
    await until(() => w.DC.state.songs.some((s) => s.song.title === 'Preview'), 'import');
    const preview = w.DC.state.songs.find((s) => s.song.title === 'Preview');

    // ---- The editor: 歌曲库 goes back to choose a difficulty of this song ----
    assert.match($('homeBtn').textContent, /歌曲库/);
    assert.match($('songStats').textContent, /物量/);
    assert(
      !doc.querySelector('.song-summary #songStats') || $('songStats').closest('.song-summary-text'),
      'in the text, not on the cover',
    );
    $('homeBtn').click();
    assert.equal(w.DCPages.current, 'library');
    assert.equal(w.DCPages.picked, w.DC.state.activeSongId);
    assert.equal($('libSheet').hidden, false);

    // ---- 分组管理 beside the group tabs, after a | ----
    const row = $('libGroupTabs').parentElement;
    assert(row.classList.contains('lib-tab-row'));
    assert.equal(row.querySelector('.lib-tab-sep').textContent, '|');
    assert(row.contains($('libGroupsBtn')));
    assert.match($('libGroupsBtn').textContent, /分组管理/);
    // 6.16.0: ⚙ 歌曲整理 and ＋ 新建歌曲, with their words on every device.
    assert.match($('libManageBtn').textContent, /歌曲整理/);
    assert($('libManageBtn').querySelector('use[href="#i-settings"]'));
    assert.match($('libNewBtn').textContent, /新建歌曲/);
    assert($('libSortBtn').closest('.lib-search-row').contains($('libSearch')), '排序 beside the search');

    // ---- Choosing a song plays its music from the start, over and over ----
    doc.querySelector('[data-lib-song="' + preview.id + '"]').click();
    assert.equal(w.DCPages.picked, preview.id);
    assert.match($('libPreview').textContent, /音乐加载中/);
    await until(() => /音乐播放中/.test($('libPreview')?.textContent || ''), 'playing');
    assert.equal(playing.size, 1);
    const audio = [...playing][0];
    assert.equal(audio.loop, true, 'loops');
    assert.equal(audio.currentTime, 0, 'from the start');
    assert($('libAutoChart'), '自动写谱 in the song window');
    assert.match($('libAutoChart').textContent, /自动写谱/);
    // A click on the page outside the cards and the window cancels the choice and stops the music.
    $('libraryPage').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.equal(w.DCPages.picked, null);
    assert.equal($('libSheet').hidden, true);
    assert.equal(playing.size, 0, 'stopped on cancelling');
    // Choosing again, then opening the editor, stops it too.
    doc.querySelector('[data-lib-song="' + preview.id + '"]').click();
    await until(() => playing.size === 1, 'playing again');
    // 6.16.0: a song with one difficulty starts with it chosen; a second tap takes the choice back.
    const chip = () => doc.querySelector('[data-lib-chart]');
    if (chip().getAttribute('aria-checked') === 'true') chip().click();
    assert.equal(chip().getAttribute('aria-checked'), 'false', 'choice taken back');
    assert($('libOpenEditor').disabled && $('libOpenPlay').disabled, '编辑 / 试玩 need a difficulty');
    for (const id of ['libAddClassic', 'libAddShow', 'libDeleteChart', 'libAutoChart'])
      assert.equal($(id).disabled, false, id + ' without a choice');
    assert.equal($('libMerge').disabled, w.DC.state.songs.length < 2, '合并 needs another song');
    assert(!doc.querySelector('.lib-chart-delete'), 'no × on the difficulties');
    assert.match($('libDeleteChart').textContent, /删除难度/);
    assert($('libDeleteChart').parentElement.contains($('libAddClassic')), 'in one row with 新增');
    $('libDeleteChart').click();
    await until(() => $('modal').open && doc.querySelector('[data-delete-chart]'), 'which difficulty');
    $('modal').close();
    chip().click();
    assert.equal(chip().getAttribute('aria-checked'), 'true');
    assert.equal($('libOpenEditor').disabled, false);
    for (const id of ['libAddClassic', 'libAddShow', 'libDeleteChart', 'libAutoChart', 'libMerge'])
      assert.equal($(id).disabled, true, id + ' greyed while a difficulty is chosen');
    assert.equal(playing.size, 1, 'choosing a difficulty keeps it');
    $('libOpenEditor').click();
    assert.equal(playing.size, 0, 'stopped on opening');
    await until(() => w.DCPages.current === 'editor', 'editor');

    // ---- 编辑区设置: in the page tabs, with the editor's settings only ----
    const editorSettings = doc.querySelector('[data-editor-settings]');
    assert(editorSettings, 'a page button');
    assert.equal($('settingsBtn').hidden, true, 'not top right any more');
    editorSettings.click();
    await until(() => $('modal').open && /编辑区设置/.test($('modalBody').textContent), 'editor settings');
    const tabs = [...$('modalBody').querySelectorAll('[data-settings-tab]')].filter((b) => !b.hidden);
    assert(tabs.length >= 1 && tabs.length <= 3, 'editor pages only: ' + tabs.map((b) => b.textContent));
    assert(!/保存与同步|应用更新/.test(tabs.map((b) => b.textContent).join()), 'no app-wide pages');
    $('modal').close();
    assert(!doc.querySelector('#moreMenu:not([hidden]) [data-menu="account"]'), 'one account entry');

    // ---- 满分 / 全连: records / all records, the total smaller ----
    const groups = w.DCAccountProfile.profileGroups({}, {}, null, {
      charts: 120,
      songs: 80,
      full: 40,
      perfect: 12,
      fullRate: 0.33,
      perfectRate: 0.1,
      average: 95,
    });
    // 6.17.0: official charts first (the official 全连率 counts only them), custom charts after.
    const perfect = groups[0].items.find((x) => x.label === '满分成绩 · 官谱');
    assert.equal(perfect.value, '12');
    assert.equal(perfect.of, '120');

    assert.equal(uiErrors.length, 0, uiErrors.map(String).join('\n'));
    console.log(
      '6.15.0 batch: optional 自动写谱, music preview, 分组管理, 歌曲库 button, 编辑区设置, records / all',
    );
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();
