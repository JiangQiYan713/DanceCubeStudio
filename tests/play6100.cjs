'use strict';
/* 6.10.0: the editor opens in 浏览模式; the playtest setup as items and details with its new defaults,
   kept setups moved to them; the key test with its own zone display, note start and end, counters and a
   40 ms multi press. Invented data only. */
process.env.DC_TEST_BROWSE = '1';
const assert = require('node:assert/strict');
const store = {
  allSize: 3,
  allDistance: 1,
  slideSize: 1.6,
  slideDistance: 1.3,
  slideStretch: 50,
  hitSoundVolume: 60,
  answerSound: false,
  answerSoundVolume: 60,
  statusTaper: 0.55,
  statusOpacity: 85,
  statusSize: 1.2, // changed by the player: kept
  speed: 7,
  pads: Array.from({ length: 6 }, (_, i) => ({ key: 'Digit' + (i + 1), distance: 1, size: 3 })),
};
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id),
  input = (id, value, type = 'input') => {
    $(id).value = value;
    $(id).dispatchEvent(new w.Event(type, { bubbles: true }));
  };
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    w.localStorage.setItem('dc-studio-play-prefs', JSON.stringify(store));

    // Editor: browse mode first; tools, undo, redo and the nudges grey; keys do not switch tools.
    assert.equal($('browseModeBtn').getAttribute('aria-pressed'), 'true');
    assert.equal($('editModeBtn').getAttribute('aria-pressed'), 'false');
    assert(!$('panModeBtn'), 'the old drag button is gone');
    const tools = [...doc.querySelectorAll('[data-tool], [data-nudge]')];
    assert(tools.length >= 10);
    assert(
      tools.every((b) => b.disabled),
      'tools grey',
    );
    assert($('undoBtn').disabled && $('redoBtn').disabled);
    const before = doc.querySelector('[data-tool].active').dataset.tool;
    doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: '2', bubbles: true }));
    assert.equal(doc.querySelector('[data-tool].active').dataset.tool, before, 'no tool switch');
    $('editModeBtn').click();
    assert(
      tools.every((b) => !b.disabled),
      'tools back',
    );
    assert.equal($('editModeBtn').getAttribute('aria-pressed'), 'true');
    doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: '2', bubbles: true }));
    assert.equal(doc.querySelector('[data-tool].active').dataset.tool, 'hold');
    $('browseModeBtn').click();
    assert(tools.every((b) => b.disabled));

    // Setup: seven items on the left, one shown at a time.
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup');
    const tabs = [...doc.querySelectorAll('[data-play-page]')];
    assert.deepEqual(
      tabs.map((b) => b.textContent.replace(/^\d/, '')),
      ['选择谱面', '游玩范围与计分', '画面与校准', '声音', '判定区与热键', '键位状态提示区', '键位测试'],
    );
    const shown = () => [...doc.querySelectorAll('.play-section[data-page]')].filter((e) => !e.hidden);
    assert.equal(shown().length, 1);
    assert.equal(shown()[0].dataset.page, 'pick');
    tabs[4].click();
    assert.equal($('playSetup').dataset.page, 'pads');
    assert.equal(shown()[0].dataset.page, 'pads');
    assert.equal(tabs[4].getAttribute('aria-selected'), 'true');
    doc
      .querySelector('.play-nav')
      .dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    assert.equal(shown()[0].dataset.page, 'status');

    // A kept setup with the old defaults moves to the new ones; what the player changed stays.
    assert.equal($('playAllSize').value, '3.5');
    assert.equal($('playAllDistance').value, '1', '6.10.1: click zones back at 1');
    assert.equal($('playSlideSize').value, '1.5');
    assert.equal($('playSlideDistance').value, '1.7');
    assert.equal($('playSlideStretch').value, '75');
    const pads = (key) => [...doc.querySelectorAll(`[data-property="${key}"]`)].map((e) => e.value);
    // 六轨统一大小 is on, so every lane follows the shared size.
    assert(pads('size').every((v) => v === '3.5'));
    assert(pads('distance').every((v) => v === '1'));
    // 6.21.1: the sounds are the website's (设置 › 声音): 节拍音 and 正解音 at 100%, 打击音 at 0% (off)
    assert($('playAnswerSound').checked && !$('playHitSound').checked && $('playBeatSound').checked);
    assert.equal($('playAnswerSoundVolume').value, '100');
    assert.equal($('playHitSoundVolume').value, '0');
    assert.equal($('playBeatSoundVolume').value, '100');
    assert.equal($('playHitSoundType').value, 'clap');
    const status = (key) => doc.querySelector(`[data-status="${key}"]`).value;
    assert.equal(status('statusTaper'), '0.75');
    assert.equal(status('statusSize'), '1.2', 'changed by the player');
    assert.equal(status('statusDistance'), '1.3');
    assert.equal(status('statusInset'), '3.5');
    assert.equal(status('statusOpacity'), '68');
    assert.equal($('playSpeed').value, '7');
    // Reset gives the new defaults.
    $('playResetLayout').click();
    assert(pads('size').every((v) => v === '3.5'));
    assert.equal(status('statusSize'), '1.3');
    assert(!$('playStart').disabled, 'the new zones do not overlap');

    // Key test options: "at the judgement point" only goes with "from the centre".
    tabs[6].click();
    assert($('playKeyTestPads').checked);
    assert.equal($('playKeyTestSpawn').value, 'judge');
    assert($('playKeyTestVanish').querySelector('[value="judge"]').disabled);
    input('playKeyTestSpawn', 'centre', 'change');
    assert(!$('playKeyTestVanish').querySelector('[value="judge"]').disabled);
    input('playKeyTestVanish', 'judge', 'change');
    assert($('playKeyTestHint').textContent.includes('到判定点消失'));
    $('playKeyTestPads').checked = false;

    $('playKeyTest').click();
    await until(() => $('playKeyTestScreen'), 'key test');
    const screen = $('playKeyTestScreen'),
      key = (type, code) => screen.dispatchEvent(new w.KeyboardEvent(type, { code, bubbles: true }));
    assert.equal($('keyTestPads').textContent, '显示判定区', 'zones off for the test');
    key('keydown', 'Digit1');
    key('keydown', 'Digit2');
    await until(() => $('keyTestHeld').textContent === '2', 'two lanes held');
    assert.equal($('keyTestTotal').textContent, '2');
    assert.equal($('keyTestRate').textContent, '2');
    key('keyup', 'Digit1');
    key('keyup', 'Digit2');
    key('keydown', 'Digit3');
    await until(() => $('keyTestTotal').textContent === '3' && $('keyTestHeld').textContent === '1', 'third');
    key('keyup', 'Digit3');
    $('keyTestPads').click();
    assert.equal($('keyTestPads').textContent, '隐藏判定区');
    key('keydown', 'Escape');
    assert(!$('playKeyTestScreen'));
    // Without note generation a press makes no note but still counts.
    $('playKeyTestNotes').checked = false;
    $('playKeyTestNotes').dispatchEvent(new w.Event('change'));
    assert($('playKeyTestSpawn').disabled && $('playKeyTestVanish').disabled);
    assert($('playKeyTestHint').textContent.includes('不生成音符'));
    $('playKeyTestNotes').checked = true;
    $('playKeyTestNotes').dispatchEvent(new w.Event('change'));
    // Kept with the setup.
    const L0 = w.DCPlayLab,
      kept = JSON.parse(w.localStorage.getItem('dc-studio-play-prefs'));
    assert.equal(kept.keyTestSpawn, 'centre');
    assert.equal(kept.keyTestVanish, 'judge');
    assert.equal(kept.keyTestPads, false);
    assert.equal(kept.prefsVersion, 3);
    assert.equal(kept.keyTestNotes, true);
    // A setup kept by 6.10.0 with its click distance 1.3 goes back to 1; other values stay.
    const v2 = L0.upgradePrefs({
      prefsVersion: 2,
      allDistance: 1.3,
      slideDistance: 1.7,
      pads: [
        { key: 'Digit1', distance: 1.3, size: 3.5 },
        { key: 'Digit2', distance: 2, size: 3.5 },
      ],
    });
    assert.equal(v2.allDistance, 1);
    assert.deepEqual(
      v2.pads.map((p) => p.distance),
      [1, 2],
    );
    assert.equal(v2.slideDistance, 1.7);
    assert.equal(L0.upgradePrefs({ prefsVersion: 3, allDistance: 1.3 }).allDistance, 1.3, 'chosen later');
    const quiet = L0.startKeyTest({ skin: () => null }, { ...kept, keyTestNotes: false });
    quiet.move('key:Digit5', 4);
    quiet.move('key:Digit5', null);
    assert.equal(quiet.bars.length, 0, 'no note');
    assert.equal(quiet.stats().total, 1, 'still counted');
    // 6.10.3: a touch shows a cross-hair while it lasts; its first and last frame each start a ring.
    const touch = (type, x, y) => {
      const e = new w.MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
      Object.defineProperty(e, 'pointerId', { value: 7 });
      doc.getElementById('playKeyTestScreen').dispatchEvent(e);
    };
    touch('pointerdown', 30, 40);
    assert.equal(quiet.pointers.size, 1, 'cross-hair');
    assert.equal(quiet.ripples.length, 1);
    assert.equal(quiet.ripples[0].end, false);
    touch('pointermove', 60, 80);
    touch('pointerup', 60, 80);
    assert.equal(quiet.pointers.size, 0, 'cross-hair gone');
    assert.equal(quiet.ripples.length, 2);
    assert.deepEqual([quiet.ripples[1].x, quiet.ripples[1].y, quiet.ripples[1].end], [60, 80, true]);
    await wait(600);
    assert.equal(quiet.ripples.length, 0, 'the rings fade out');
    quiet.close();
    $('modal').close();

    // Where a note is: distances from the judgement point, outwards positive. 1 / rate seconds for the way
    // in, 100 px long; the first 20 % of it the note hatches at the start, growing.
    const L = w.DCPlayLab;
    assert.equal(L.TEST_MULTI, 0.04);
    const centre = { keyTestSpawn: 'centre', keyTestVanish: 'judge' },
      out = { keyTestSpawn: 'centre', keyTestVanish: 'screen' },
      judge = { keyTestSpawn: 'judge', keyTestVanish: 'screen' },
      at = (b, t, cfg) => {
        const v = L.testNote(b, t, 1, 100, 1000, cfg, 0.2);
        return v && JSON.parse(JSON.stringify(v));
      };
    // Hatching: still at the start, half grown.
    assert.deepEqual(at({ start: 0, end: null }, 0.1, centre), {
      head: -100,
      tail: -100,
      tap: false,
      headSize: 0.5,
      tailSize: 0.5,
    });
    // Then on its way: half of the rest of the time is half of the way.
    assert.deepEqual(at({ start: 0, end: null }, 0.6, centre), {
      head: -50,
      tail: -100,
      tap: false,
      headSize: 1,
      tailSize: 1,
    });
    // The head stops at the judgement point; once the tail gets there the note is gone.
    assert.equal(at({ start: 0, end: null }, 2, centre).head, 0);
    assert.equal(at({ start: 0, end: 0.5 }, 1.6, centre), null);
    // Out of the screen: it goes on past the judgement point at the same speed.
    assert.equal(at({ start: 0, end: 0.5 }, 1.6, out).head, 75);
    assert.equal(at({ start: 0, end: 0.5 }, 1.6, out).tail, 12.5);
    assert.equal(at({ start: 0, end: 0.5 }, 12, out), null);
    // From the judgement point, as before: full size at once; a short press is a tap.
    assert.deepEqual(at({ start: 0, end: 0.05 }, 1, judge), {
      head: 100,
      tail: 100,
      tap: true,
      headSize: 1,
      tailSize: 1,
    });

    // 6.10.4: the preview index works a quarter second out once and keeps it, also without preloading.
    const R = w.DCRhythm,
      nodes = [{ time: 0, beat: 0, bpm: 120, scroll: 1 }],
      items = Array.from({ length: 40 }, (_, i) => ({
        n: { id: 'n' + i, lane: i % 6, beat: i },
        time: i * 0.5,
        end: i % 5 ? null : i * 0.5 + 1,
        scroll: i * 0.5,
        endScroll: i % 5 ? null : i * 0.5 + 1,
      })),
      index = new R.PreviewIndex(items, nodes, 1);
    const once = index.query(3.1);
    assert.equal(index.query(3.2), once, 'the same quarter is not worked out again');
    assert.equal(index.buckets.size, 1);
    await index.preload(
      2,
      4,
      async () => {},
      () => {},
    );
    assert.equal(index.buckets.get(12), once, 'preloading keeps what is there');

    // Show-style holds by default, also for settings kept from before; another cursor keeps round heads.
    const S = w.DCSettings;
    assert.equal(S.normalize({}).classicShowHolds, true);
    assert.equal(S.normalize({ classicShowHolds: false }).classicShowHolds, true, 'old default moves');
    assert.equal(S.normalize({ classicShowHolds: false, holdsRevision: 1 }).classicShowHolds, false);
    const drawn = [],
      assets = w.DCPreviewAssets,
      real = assets.draw;
    assets.draw = (...a) => (drawn.push(a[1]), true);
    const V = w.DCPreview,
      l = V.layout(600, 600, null, {}),
      ctx = doc.createElement('canvas').getContext('2d'),
      item = { n: { lane: 0, beat: 0, end: 1 }, time: 1, end: 1.5 },
      draw = (prefs) => {
        drawn.length = 0;
        V.drawClassicNote(ctx, null, l, item, { time: 1.2, scrollNow: 0, speed: 5.6, prefs });
        return drawn.length;
      };
    assert(draw({ classicShowHolds: true }) > 0, 'hexagon head and tail');
    assert.equal(draw({ classicShowHolds: true, cursorOverride: true }), 0, 'not with another cursor');
    assets.draw = real;
    // Frame rate: no limit by default; the old default moves to it once.
    assert.equal(S.normalize({}).targetFps, 0);
    assert.equal(S.normalize({ targetFps: 120 }).targetFps, 0);
    assert.equal(S.normalize({ targetFps: 60 }).targetFps, 60, 'chosen on the web');
    assert.equal(S.normalize({ targetFps: 120, fpsRevision: 1 }).targetFps, 120);

    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS 6.10.0: browse mode first, setup items, new defaults and kept setups, key test options, counters and note path.',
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
