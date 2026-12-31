'use strict';
/* 6.7.0 on the whole page: the song panel in the order song → song info → difficulty → editor, the
   about heading, the playtest setup in sections with group → song → difficulty and the practice range
   sliders, the key test, both kinds of result picture, the shop group question, built-in templates. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id),
  input = (id, value, type = 'input') => {
    $(id).value = value;
    $(id).dispatchEvent(new w.Event(type, { bubbles: true }));
  };
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const version = fs.readFileSync(path.join(__dirname, '../VERSION'), 'utf8').trim();

    // Tools menu: the documents are "about" this version.
    assert(
      doc
        .querySelector('#menuList .menu-title:last-of-type')
        .textContent.includes('关于 DanceCube Studio v' + version),
    );
    // Song panel: song info before the difficulties, editor settings last, the start button at the end.
    const panel = doc.querySelector('.library-detail'),
      headings = [...panel.querySelectorAll('.step-heading span')].map((s) =>
        s.textContent.replace(/\s*\d+$/, '').trim(),
      );
    assert.deepEqual(
      headings.map((t) => t.replace(/\s.*$/, '')),
      ['歌曲信息', '难度', '编辑区设定'],
    );
    const order = [...panel.children].map((e) => e.id || e.dataset.group || e.className);
    assert(order.indexOf('song') < order.indexOf('chart'), 'song info first');
    assert(order.indexOf('chart') < order.indexOf('timing'), 'timing belongs to the difficulty');
    assert(order.indexOf('timing') < order.indexOf('display'));
    assert(order.indexOf('display') < order.indexOf('startEditBtn'));

    // Sorting: added → title → artist → added.
    assert.equal(w.DC.state.library.sort, 'added');
    // 6.14.0: on the library page, as a menu.
    w.DCPages.show('library');
    $('libSortBtn').click();
    doc.querySelector('[data-lib-sort="artist"]').click();
    assert.equal(w.DC.state.library.sort, 'artist');
    assert.match($('libSortName').textContent, /艺术家/);
    $('libSortBtn').click();
    doc.querySelector('[data-lib-sort="added"]').click();
    w.DCPages.show('editor');

    // Built-in templates are listed, read-only, and can be copied.
    $('recipesBtn').click();
    await until(() => $('recipeList'), 'recipes');
    assert($('recipeList').textContent.includes('内置模板'));
    doc.querySelector('[data-recipe-id="builtin-01"]').click();
    assert($('recipeName').readOnly);
    assert(!$('recipeRemove'));
    $('recipeCopy').click();
    await until(() => $('recipeList').textContent.includes('我的模板 1'), 'copied');
    assert(!$('recipeName').readOnly, 'the copy is editable');
    $('modal').close();

    // The shop question: last choice first, and "do not ask again" uses it silently.
    const ask = w.DCShopGroups.ask,
      first = ask({ title: '堂吉诃德的信念', owner: '兮' });
    await until(() => $('shopGroupAsk'), 'shop question');
    assert($('shopGroupAsk').textContent.includes('谱师 · 兮'));
    assert(doc.querySelector('#shopGroupAsk [name=shopGroup][value=""]').checked, 'first time: no group');
    doc.querySelector('#shopGroupAsk [name=shopGroup][value="谱师 · 兮"]').checked = true;
    doc.querySelector('#shopGroupAsk form').requestSubmit();
    assert.equal(await first, '谱师 · 兮');
    const second = ask({ title: 'x', owner: 'y' });
    await until(() => $('shopGroupAsk'), 'asked again');
    assert(
      doc.querySelector('#shopGroupAsk [name=shopGroup][value="谱师 · 兮"]').checked,
      'last choice first',
    );
    $('shopGroupStop').checked = true;
    doc.querySelector('#shopGroupAsk form').requestSubmit();
    assert.equal(await second, '谱师 · 兮');
    assert.equal(await ask({ title: 'z' }), '谱师 · 兮', 'not asked any more');
    assert(!$('shopGroupAsk'));
    const third = (w.localStorage.setItem('dc-shop-group', JSON.stringify({ name: '', ask: true })), ask({}));
    await until(() => $('shopGroupAsk'), 'asked once more');
    doc.querySelector('[data-shop-cancel]').click();
    assert.equal(await third, null, 'cancel');

    // Playtest setup: seven sections (6.10.0); group, song and difficulty; the cover; the current song chosen.
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup');
    assert.deepEqual(
      [...doc.querySelectorAll('.play-section > h4')].map((h) => h.textContent.replace(/^\d/, '')),
      ['选择谱面', '游玩范围与计分', '画面与校准', '声音', '判定区与热键', '键位状态提示区', '键位测试'],
    );
    assert.equal($('playGroup').options[0].textContent, '全部歌曲');
    assert.equal($('playSong').value, w.DC.state.activeSongId);
    assert.equal($('playChart').value, w.DC.state.activeChartId);
    assert($('playArt'));
    // Practice range: the sliders and the numbers follow each other; the small window draws.
    input('playRange', 'part', 'change');
    assert(!$('playRangeFields').hidden);
    const end = +$('playToSlider').max;
    assert(end > 1);
    input('playFromSlider', String(end * 0.25));
    assert.equal(+$('playFrom').value, +(end * 0.25).toFixed(3));
    input('playToSlider', String(end * 0.2));
    assert(+$('playTo').value > +$('playFrom').value, 'the end stays after the start');
    input('playTo', (end * 0.75).toFixed(3));
    assert.equal(+$('playToSlider').value, +(end * 0.75).toFixed(3));
    $('playMiniStart').click();
    assert.equal($('playMiniTime').textContent, $('playSelection').textContent.split('～')[0]);
    $('playMiniPlay').click();
    assert.equal($('playMiniPlay').getAttribute('aria-pressed'), 'true');
    await wait(60);
    $('playMiniPlay').click();
    assert.equal($('playMiniPlay').getAttribute('aria-pressed'), 'false');
    // Status area settings, checked like the rest of the form.
    const opacity = doc.querySelector('[data-status="statusOpacity"]');
    opacity.value = '60';
    opacity.dispatchEvent(new w.Event('input'));
    assert.equal(doc.querySelector('[data-status-value="statusOpacity"]').textContent, '60%');

    // Key test: a press sends a hold note out; release ends it; nothing is recorded; Esc leaves.
    const before = w.localStorage.getItem('dc-play-best');
    $('playKeyTest').click();
    await until(() => $('playKeyTestScreen'), 'key test');
    const screen = $('playKeyTestScreen');
    screen.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'Digit1', bubbles: true }));
    assert($('keyTestState').textContent.includes('轨道 1'));
    await wait(40);
    screen.dispatchEvent(new w.KeyboardEvent('keyup', { code: 'Digit1', bubbles: true }));
    assert(!$('keyTestState').textContent.includes('轨道 1'));
    screen.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    assert(!$('playKeyTestScreen'), 'closed');
    assert($('playSetup'), 'back on the setup page');
    assert.equal(w.localStorage.getItem('dc-play-best'), before);
    $('modal').close();

    // Result pictures for both kinds of play.
    const result = (practice) => ({
        practice,
        start: practice ? 10 : 0,
        end: practice ? 20 : 60,
        score: 95000,
        maxScore: 100000,
        completion: 0.95,
        total: 1000,
        maxCombo: 800,
        perfectTiers: [600, 200],
        bounds: [40, 60, 80, 99],
        stats: Object.fromEntries(
          ['perfect', 'great', 'good', 'miss'].map((g, i) => [
            g,
            { notes: 200 - i * 40, units: 250 - i * 50 },
          ]),
        ),
        record: practice
          ? null
          : { isNew: true, previous: { completion: 0.9, score: 90000 }, best: { completion: 0.95 } },
      }),
      data = {
        song: { title: '歌', artist: '艺术家' },
        model: { chart: { tier: 2, level: 13, name: 'EX' } },
        config: { mode: 'standard', offset: 0, visualOffset: 0 },
        buffer: { duration: 60 },
      };
    for (const practice of [false, true]) {
      const canvas = doc.createElement('canvas');
      w.DCPlayLab.drawResultImage(canvas, data, result(practice));
      assert.deepEqual([canvas.width, canvas.height], [1080, 1920]);
      w.DCPlayLab.drawResultImage(canvas, data, result(practice), null, 'landscape');
      assert.deepEqual([canvas.width, canvas.height], [1920, 1080]);
    }
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS 6.7.0 page: song panel order, about, sort, built-in templates, shop group, playtest setup, key test, result pictures.',
    );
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
