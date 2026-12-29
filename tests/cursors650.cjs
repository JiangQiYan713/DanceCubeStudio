'use strict';
/* Local cursor library: trimming, derived kinds, drawing, portable form, and the settings page. */
const assert = require('node:assert/strict');
const { w, doc, uiErrors, until } = require('./app-harness.cjs');
const { createCanvas } = require(
  require.resolve('@napi-rs/canvas', {
    paths: [__dirname, process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
  }),
);
const { loadImage } = require(
  require.resolve('@napi-rs/canvas', {
    paths: [__dirname, process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
  }),
);
const urls = new Map();
w.URL.createObjectURL = (blob) => {
  const url = 'blob:https://fixture.invalid/' + (urls.size + 1);
  urls.set(url, blob);
  return url;
};
w.Image = class {
  set src(value) {
    Promise.resolve(urls.get(value)?.arrayBuffer())
      .then((b) => loadImage(Buffer.from(b)))
      .then((image) => {
        // The harness draws napi images directly, so hand its own object on.
        Object.defineProperty(image, 'naturalWidth', { value: image.width, configurable: true });
        this.image = image;
        this.width = this.naturalWidth = image.width;
        this.height = this.naturalHeight = image.height;
        this.onload?.();
      })
      .catch(() => this.onerror?.());
  }
};
(async () => {
  try {
    await until(() => w.DC?.state && doc.getElementById('boot').hidden, 'boot');
    const K = w.DCCursors;
    assert.deepEqual(
      [...K.SLOTS].map((s) => s.id),
      ['tap', 'multi', 'inner', 'innerMulti'],
    );
    assert.throws(() => K.fromPortable({ name: 'x', slots: {} }), /不是光标文件/);
    const canvas = createCanvas(256, 256),
      c = canvas.getContext('2d');
    c.fillStyle = '#ff0000';
    c.fillRect(96, 96, 64, 64); // a wide empty margin
    const record = {
        name: '测试 <i>光标',
        data: new Uint8Array(canvas.toBuffer('image/png')),
        mime: 'image/png',
      },
      set = await K.addPicture({ ...record, resourceId: 9 });
    assert.equal((await K.addPicture({ ...record, resourceId: 9 })).id, set.id, 'the same item is replaced');
    assert.equal(w.DC.state.settings.cursorSet, set.id);
    await assert.rejects(
      K.save({ name: 'broken', slots: { tap: { ...record, data: new Uint8Array([1, 2]) } } }),
    );

    // Every kind is drawn as a centred square; classic holds follow only when wanted.
    const drawn = [],
      target = { drawImage: (...args) => drawn.push(args) };
    for (const { id } of K.SLOTS) assert(K.draw(target, id, 100, 100, 60, 50));
    assert.deepEqual(drawn[0].slice(1), [75, 75, 50, 50]);
    const at = (picture, x, y) => [...picture.getContext('2d').getImageData(x, y, 1, 1).data],
      tap = drawn[0][0];
    assert.equal(at(tap, 20, 128)[3], 255, 'the empty margin is trimmed');
    assert.deepEqual(at(tap, 128, 128).slice(0, 3), [255, 0, 0]);
    assert.notEqual(drawn[1][0], tap, 'the double tap has a picture of its own');
    await K.save({ ...set, size: 400, holds: false, derive: 'nonsense' });
    assert(!K.draw(target, 'tap', 0, 0, 50, 50, true));
    drawn.length = 0;
    K.draw(target, 'tap', 0, 0, 50, 50);
    assert.equal(drawn[0][3], 80, 'the size is limited to 160 %');

    const portable = JSON.parse(JSON.stringify(K.portable(set))),
      again = await K.save(K.fromPortable(portable));
    assert.notEqual(again.id, set.id);
    assert.deepEqual([...again.slots.tap.data], [...record.data]);
    // The settings page lists it as text, with nothing sent anywhere.
    w.DCWebSettings.open();
    assert.equal(doc.querySelectorAll('[data-settings-tab]').length, 18); // 6.19.0: 字体; 6.12.0: 保存与同步; 6.14.0: 制谱须知; 6.17.10: 3D 演出, 键位测试, 存储明细, 运行记录 in, 制谱须知 out; 6.18.7: 编辑区设置, 可选组件
    // 6.18.7: the cursor page is filled when it is first shown
    doc.querySelector('[data-settings-tab="cursor"]').click();
    assert(doc.querySelectorAll('[data-cursor-use]').length >= 1);
    assert(doc.getElementById('modal').textContent.includes('测试 <i>光标'));
    await K.remove(set.id);
    assert(
      !w.DC.state.settings.cursorOverride && !K.draw(target, 'tap', 0, 0, 50, 50),
      'the skin draws again',
    );
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log('PASS local cursors: added picture, portable round trip, settings page.');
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
