'use strict';
/* 6.18.6 官方曲绘格式 (js/core/cover-format.js) and the 替换歌曲背景 window. */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  { createCanvas } = require(
    process.env.DC_CANVAS ||
      require.resolve('@napi-rs/canvas', {
        paths: [__dirname, process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES].filter(Boolean),
      }),
  );
require(path.join(__dirname, '../dist/js/core/cover-format.js'));
const F = globalThis.DCCoverFormat,
  make = (w, h) => createCanvas(w, h);

(async () => {
  // A square picture with fine stripes: the top layer shows all of it (700 × 700, centred); above and below,
  // the blurred filling layer — the stripes are gone there.
  const src = createCanvas(1080, 1080),
    g = src.getContext('2d');
  for (let x = 0; x < 1080; x += 6) {
    g.fillStyle = (x / 6) % 2 ? '#ff2060' : '#20a0ff';
    g.fillRect(x, 0, 6, 1080);
  }
  const out = F.officialCover(src, make);
  assert.deepEqual([out.width, out.height], [700, 808]);
  const px = out.getContext('2d').getImageData(0, 0, 700, 808).data,
    spread = (y) => {
      let lo = 255,
        hi = 0;
      for (let x = 100; x < 600; x++) {
        const v = px[(y * 700 + x) * 4];
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return hi - lo;
    };
  assert(spread(20) < 30, 'the band above is blurred: ' + spread(20));
  assert(spread(790) < 30, 'and the one below');
  assert(spread(404) > 60, 'the picture itself keeps its stripes: ' + spread(404));
  // A wide picture: full width, bands above and below; a tall one: full height, bands at the sides.
  const wide = F.officialCover(createCanvas(1600, 400), make),
    tall = F.officialCover(createCanvas(300, 1200), make);
  assert.deepEqual([wide.width, wide.height, tall.width, tall.height], [700, 808, 700, 808]);
  // Enlarging a small picture goes through the sharpening path without errors.
  assert.equal(F.officialCover(createCanvas(200, 160), make).width, 700);
  // The JPEG fits in 250 KB, trying lower quality when needed.
  const noisy = createCanvas(700, 808),
    n = noisy.getContext('2d'),
    img = n.createImageData(700, 808);
  for (let i = 0; i < img.data.length; i++) img.data[i] = i % 4 === 3 ? 255 : (Math.random() * 256) | 0;
  n.putImageData(img, 0, 0);
  noisy.convertToBlob = async ({ quality }) => {
    const buf = await noisy.encode('jpeg', Math.round(quality * 100));
    return { size: buf.length, buf };
  };
  const jpg = await F.toJpeg(noisy);
  assert(jpg.size <= F.MAX_BYTES, 'under 250 KB: ' + jpg.size);
  assert.equal(F.NAME, '可显示区域.jpg');

  // The window: the button opens it (no bare file picker), and the live preview paints the picture placed.
  const html = fs.readFileSync(path.join(__dirname, '../dist/index.html'), 'utf8');
  assert(html.includes('js/core/cover-format.js') && html.includes('app/background-dialog.js'));
  const actions = fs.readFileSync(path.join(__dirname, '../dist/app/chart-actions.js'), 'utf8'),
    dialog = fs.readFileSync(path.join(__dirname, '../dist/app/background-dialog.js'), 'utf8'),
    preview = fs.readFileSync(path.join(__dirname, '../dist/app/preview.js'), 'utf8');
  assert.match(actions, /\$\('backgroundBtn'\)\.onclick = \(\) => backgroundDialog\(\);/);
  assert.match(dialog, /将原图转换为官方认可的曲绘格式/);
  assert.match(preview, /function paintPreview\(el, picture = null\)/);
  // No gap: the picture is clamped to cover the frame whatever zoom and offset are asked.
  const rect = new Function(
    preview.slice(preview.indexOf('function backgroundRect')) + '; return backgroundRect;',
  )();
  const p = { x: 0, y: 0, w: 700, h: 808 };
  for (const place of [
    { zoom: 1, dx: 0.4, dy: -0.4 },
    { zoom: 2, dx: 5, dy: 5 },
    { zoom: 3, dx: -5, dy: 0.1 },
    { zoom: 0.2, dx: 0, dy: 0 },
  ])
    for (const image of [
      { width: 1080, height: 1080 },
      { width: 1920, height: 400 },
      { width: 300, height: 1500 },
    ]) {
      const r = rect(p, image, place);
      assert(r.x <= 1e-6 && r.y <= 1e-6, 'no gap left / top');
      assert(r.x + r.w >= 700 - 1e-6 && r.y + r.h >= 808 - 1e-6, 'no gap right / bottom');
    }
  console.log('cover6186 ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
