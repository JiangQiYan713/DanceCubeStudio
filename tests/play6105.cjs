'use strict';
/* 6.10.5: one size and position for the whole playfield in the playtest and the key test. Sliders under
   the key test button and over the test, kept in the play setup; touches are mapped back before hit
   testing. Invented data only. */
const assert = require('node:assert/strict');
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id),
  slide = (el, value) => {
    el.value = value;
    el.dispatchEvent(new w.Event('input', { bubbles: true }));
  },
  prefs = () => JSON.parse(w.localStorage.getItem('dc-studio-play-prefs'));
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const L = w.DCPlayLab;
    $('playLabBtn').click();
    await until(() => $('playStart') && !$('playStart').disabled, 'setup');
    doc.querySelector('[data-play-page="keytest"]').click();
    const field = (k) => doc.querySelector(`[data-view="${k}"]`);
    assert(doc.querySelector('#playViewFields'), 'under the key test button');
    assert.deepEqual(
      ['viewScale', 'viewX', 'viewY'].map((k) => +field(k).value),
      [100, 0, 0],
      'defaults',
    );
    slide(field('viewScale'), 80);
    assert.equal(prefs().viewScale, 80, 'kept at once');
    assert.equal(doc.querySelector('[data-view-out="viewScale"]').textContent, '80%');

    // Inside the test: the same values, and a change goes back to the setup.
    $('playKeyTest').click();
    await until(() => $('playKeyTestScreen'), 'key test');
    assert($('keyTestAdjustPanel').hidden);
    $('keyTestAdjust').click();
    assert(!$('keyTestAdjustPanel').hidden);
    const inside = (k) => doc.querySelector(`[data-key-view="${k}"]`);
    assert.equal(+inside('viewScale').value, 80);
    slide(inside('viewScale'), 60);
    slide(inside('viewX'), 10);
    slide(inside('viewY'), -5);
    assert.equal(doc.querySelector('[data-key-view-out="viewX"]').textContent, '+10%');
    $('keyTestClose').click();
    assert(!$('playKeyTestScreen'));
    assert.deepEqual(
      ['viewScale', 'viewX', 'viewY'].map((k) => +field(k).value),
      [60, 10, -5],
      'seen again under the key test',
    );
    const kept = prefs();
    assert.deepEqual([kept.viewScale, kept.viewX, kept.viewY], [60, 10, -5]);
    $('modal').close();

    // Out of range values are refused.
    assert.throws(() => L.validConfig({ ...kept, viewScale: 250 }), /整体大小/);
    assert.throws(() => L.validConfig({ ...kept, viewX: 60 }), /左右偏移/);
    assert.throws(() => L.validConfig({ ...kept, viewY: -51 }), /上下偏移/);

    // The mapping: scaled around the centre of the screen, moved by a share of the short side.
    const v = L.viewOf({ viewScale: 50, viewX: 10, viewY: -10 }, 1000, 600);
    assert.deepEqual([...L.toScreen(v, 500, 300)], [560, 240]);
    assert.deepEqual([...L.toScreen(v, 300, 100)], [460, 140]);
    assert.deepEqual([...L.fromScreen(v, 460, 140)], [300, 100]);

    // A touch where lane 1 is drawn now presses lane 1.
    // The test harness gives every element a 600 × 600 box.
    const W = 600,
      H = 600,
      test = L.startKeyTest({ skin: () => null }, { ...kept, keyTestNotes: false }),
      pad = L.tapZones(kept, W, H)[0],
      [sx, sy] = L.toScreen(L.viewOf(kept, W, H), pad.x, pad.y),
      touch = (type, x, y) => {
        const e = new w.MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
        Object.defineProperty(e, 'pointerId', { value: 3 });
        $('playKeyTestScreen').dispatchEvent(e);
      };
    touch('pointerdown', sx, sy);
    assert.equal(test.held()[0], true, 'lane 1 where it is drawn');
    assert.deepEqual([test.ripples[0].x, test.ripples[0].y], [sx, sy], 'the ring stays under the finger');
    touch('pointerup', sx, sy);
    assert.equal(test.held()[0], false);
    touch('pointerdown', pad.x, pad.y);
    assert.notEqual(test.held()[0], true, 'not where it was before moving');
    touch('pointerup', pad.x, pad.y);
    test.close();
    await wait(50);

    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS 6.10.5: playfield size and offset, shared by key test and setup, kept, touches mapped.',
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
