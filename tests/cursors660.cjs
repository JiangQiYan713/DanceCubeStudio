'use strict';
/* 6.6.0: built-in cursors (cold for single taps, warm for doubles, inner ring keeps the skin), the
   two-level web settings, and the chosen cursor in the classic editor too. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { w, doc, uiErrors, until } = require('./app-harness.cjs');
const napi = require(
  require.resolve('@napi-rs/canvas', {
    paths: [__dirname, process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
  }),
);
const dist = path.join(__dirname, '../dist/');
w.Image = class {
  set src(value) {
    Promise.resolve()
      .then(() => napi.loadImage(fs.readFileSync(path.join(dist, value))))
      .then((image) => {
        Object.defineProperty(image, 'naturalWidth', { value: image.width, configurable: true });
        this.width = this.naturalWidth = image.width;
        this.height = this.naturalHeight = image.height;
        this.image = image;
        this.onload?.();
      })
      .catch(() => this.onerror?.());
  }
};
/** The colour temperature of a picture, as the build judged it: weighted mean hue of saturated pixels. */
async function hue(file) {
  const image = await napi.loadImage(fs.readFileSync(file)),
    c = napi.createCanvas(image.width, image.height),
    g = c.getContext('2d');
  g.drawImage(image, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x = 0,
    y = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const r = d[i] / 255,
      gg = d[i + 1] / 255,
      b = d[i + 2] / 255,
      mx = Math.max(r, gg, b),
      mn = Math.min(r, gg, b),
      dd = mx - mn,
      l = (mx + mn) / 2;
    if (!dd) continue;
    const h = (mx === r ? ((gg - b) / dd + 6) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4) * 60,
      wgt = (dd / (1 - Math.abs(2 * l - 1))) * (1 - Math.abs(2 * l - 1));
    x += Math.cos((h * Math.PI) / 180) * wgt;
    y += Math.sin((h * Math.PI) / 180) * wgt;
  }
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const cold = (h) => h >= 90 && h < 300;
(async () => {
  try {
    await until(() => w.DC?.state && doc.getElementById('boot').hidden, 'boot');
    const K = w.DCCursors;
    assert.equal(K.BUILTIN.length, 40);
    let unnamed = 0;
    for (const [i, set] of K.BUILTIN.entries()) {
      assert.equal(set.id, 'b' + String(i + 1).padStart(2, '0'));
      if (set.name.startsWith('未命名光标'))
        assert.equal(set.name, '未命名光标' + ++unnamed, 'numbered in order');
      assert(/^c?w?$/.test(set.made));
      const files = [set.urls.tap, set.urls.multi].map((u) => path.join(dist, u));
      for (const f of files) assert(fs.statSync(f).size < 40000, f);
      assert(cold(await hue(files[0])), set.name + ': single taps are cold');
      assert(!cold(await hue(files[1])), set.name + ': doubles are warm');
    }
    assert(K.BUILTIN.some((s) => s.name === '麻将光标' && s.made === 'w'));
    assert(K.BUILTIN.some((s) => s.name === '万圣节光标' && s.made === ''));

    // The settings: three groups, each with its pages; the cursor page lists the built-in ones.
    w.DCWebSettings.open();
    const groups = [...doc.querySelectorAll('[data-settings-group]')];
    assert.deepEqual(
      groups.map((b) => b.textContent),
      ['外观', '演出与编辑', '声音', '游玩与判定', '存储与数据', '更新与诊断'],
    );
    groups[1].click();
    const visible = () =>
      [...doc.querySelectorAll('[data-settings-tab]')].filter((t) => !t.hidden).map((t) => t.textContent);
    // 6.18.7: 谱面编辑区 / 预览画面 only in the editor's 编辑区设置; here a pointer to it
    assert.deepEqual(visible(), ['3D 演出', '编辑区设置']);
    assert(!doc.querySelector('[data-settings-page="stage"]').hidden);
    groups[0].click();
    doc.querySelector('[data-settings-tab="cursor"]').click();
    assert.deepEqual(visible(), ['外观主题', '字体', '网站背景', '光标', '布局与操作', '趣味']);
    await until(
      () => doc.querySelectorAll('.builtin-cards [data-cursor-use]').length === 40,
      'built-in cards',
    );
    assert(doc.querySelector('.builtin-cards').textContent.includes('双押（暖色）由客户端蒙版换色'));
    doc.querySelector('[data-cursor-use="b06"]').click();
    await until(() => w.DC.state.settings.cursorSet === 'b06', 'chosen');
    assert.equal(w.DC.state.settings.cursorName, '万圣节光标');

    // Drawing: both outer kinds from the built-in pictures, the inner ring left to the skin.
    const drawn = [],
      target = { drawImage: (...a) => drawn.push(a) };
    await until(() => K.draw(target, 'tap', 50, 50, 40, 40), 'pictures loaded');
    assert(K.draw(target, 'multi', 50, 50, 40, 40));
    assert(!K.draw(target, 'inner', 50, 50, 40, 40) && !K.draw(target, 'innerMulti', 50, 50, 40, 40));
    assert.notEqual(drawn[0][0], drawn[1][0]);

    // The classic editor asks for the chosen cursor as well (6.5.0 only had preview and playtest).
    const calls = [],
      original = w.DCWebSettings.drawCursor;
    w.DCWebSettings.drawCursor = (...a) => {
      calls.push(a[5]);
      return original(...a);
    };
    const canvas = doc.getElementById('editorCanvas'),
      box = { width: 420, height: 900, top: 0, left: 0, right: 420, bottom: 900, x: 0, y: 0 };
    canvas.getBoundingClientRect = () => box;
    Object.defineProperty(canvas.parentElement, 'clientWidth', { value: 420, configurable: true });
    Object.defineProperty(canvas.parentElement, 'clientHeight', { value: 900, configurable: true });
    w.__qa.draw();
    w.DCWebSettings.drawCursor = original;
    assert(calls.length > 0, 'editor notes go through the cursor setting');
    assert(calls.every((k) => ['tap', 'multi'].includes(k.slot)));

    // A tap no longer flashes the browser's blue highlight.
    assert.match(
      fs.readFileSync(path.join(dist, 'css/base.css'), 'utf8'),
      /-webkit-tap-highlight-color: transparent/,
    );
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS 6.6.0 cursors: 40 built-in pairs with the right temperatures, two-level settings, editor cursor.',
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
