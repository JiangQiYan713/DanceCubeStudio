'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const ctx = {
  console,
  TextEncoder,
  TextDecoder,
  Blob,
  Response,
  DecompressionStream,
  setTimeout,
  clearTimeout,
  queueMicrotask,
  crypto: crypto.webcrypto,
};
ctx.window = ctx;
vm.createContext(ctx);
for (const name of [
  'core',
  'project',
  'formats',
  'rhythm',
  'mui',
  'skin',
  'preview-assets',
  'preview-shared',
  'account-core',
  'show',
  'show-preview',
])
  vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const C = ctx.DCCore,
  P = ctx.DCPreview,
  V = ctx.DCShowPreview,
  S = ctx.DCShow,
  plain = (x) => JSON.parse(JSON.stringify(x));
const start = [-50, 0],
  end = [-282, 0],
  item = { time: 1, end: 3, scroll: 1, endScroll: 3, n: { id: 'hold', lane: 1, beat: 2, end: 6 } };
const small = P.ordinary(item, 0.705, 0.705, 1 / 0.3, start, end, 0.2),
  larger = P.ordinary(item, 0.73, 0.73, 1 / 0.3, start, end, 0.2),
  moving = P.ordinary(item, 0.85, 0.85, 1 / 0.3, start, end, 0.2);
assert(small.head.size > 0 && small.head.size < larger.head.size && larger.head.size < 1);
assert.equal(small.head.x, start[0]);
assert.equal(larger.head.x, start[0], 'appearance grows while stationary');
assert(moving.head.x < start[0]);
assert.equal(moving.head.size, 1);
assert.equal(moving.tail.x, start[0]);
assert.equal(moving.tail.size, 1, 'tail remains full-size before its own spawn');
assert.equal(small.tail.size, small.head.size, 'head and tail grow together');
const holding = P.ordinary(item, 1.5, 1.5, 1 / 0.3, start, end, 0.2);
assert.equal(holding.head.x, end[0]);
assert.equal(holding.tail.x, start[0]);
assert.equal(holding.tail.size, 1);
const ending = P.ordinary(item, 2.85, 2.85, 1 / 0.3, start, end, 0.2);
assert(ending.tail.x < start[0] && ending.tail.x > end[0]);
assert.equal(ending.head.x, end[0]);
const tap = P.ordinary(
  { ...item, end: null, n: { ...item.n, end: null } },
  0.73,
  0.73,
  1 / 0.3,
  start,
  end,
  0.2,
);
assert.equal(tap.tail, null);
const source = S.parseTXT('1-2\nA-2\nB-3\n23-4-8\nCD-4-8\n1-5\nF-5-5\n4R60-6-7\n', {
    bpm: 120,
    slot: 105,
    level: 0,
  }),
  engine = V.create(source, 8),
  g = V.geometry(500),
  outer = engine.events.find((i) => i.position === '1' && i.time === 1),
  inner = engine.events.find((i) => i.position === 'A'),
  single = engine.events.find((i) => i.position === 'B');
assert(outer.multi && inner.multi, 'outer and inner notes jointly affect multi styling');
assert(!single.multi);
assert(
  !engine.events.find((i) => i.position === '1' && i.time === 2.5).multi,
  'a same-time fake cannot recolor a real tap',
);
assert.equal(engine.recent(9, 'F'), null, 'fake keys create no hit effect');
assert.equal(engine.recent(9, '4'), null, 'slides create no ordinary hit effect');
const a = engine.note(outer, 0.66, g),
  b = engine.note(outer, 0.7, g);
assert(a.size > 0 && b.size > a.size && b.size <= g.w);
assert.equal(a.radius, b.radius);
const innerA = engine.note(inner, 0.64, g),
  innerB = engine.note(inner, 0.65, g);
assert.equal(innerA.radius, innerB.radius);
assert(innerB.size > innerA.size);
const hold = engine.events.find((i) => i.position === 'C');
assert.equal(engine.note(hold, 1.9, g, true).size, g.w);
assert.equal(
  engine.note(hold, 1.9, g, true).visible,
  true,
  'the hold tail exists as soon as its head appears',
);
const calls = [],
  images = [],
  drawing = {
    globalAlpha: 1,
    filter: 'none',
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    beginPath() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    fillText() {},
    drawImage(image, ...args) {
      images.push({ name: image.name, args, filter: this.filter });
    },
  },
  cfg = {
    frame: 'HitFX/0-31',
    frame2: 'PressFX/0-31',
    frame3: 'LightFX/0-31',
    interval: '70',
    size: '654.55,709.1',
  },
  innerOverrides = {};
const skin = {
  webConfig: {},
  config(name) {
    if (name === '_bg') return { tex: 'custom-line.png', size: '654.5,709.1' };
    if (name.startsWith('note-'))
      return {
        tex: 'custom-tap.png',
        tex4: 'custom-multi.png',
        tex2: 'custom-body.png',
        tex3: 'custom-tail.png',
        size: '52.8,52.8',
      };
    if (name.startsWith('hit-')) return { ...cfg, rotate: name === 'hit-1' ? '60' : '0' };
    if (name.startsWith('judge-')) return { frame: 'Judge/0-3', size: '87.27,23.64' };
    return {};
  },
  innerConfig(role, key) {
    return role === 'note' ? innerOverrides[key] || {} : {};
  },
  innerPosition(role, key, fallback) {
    return fallback;
  },
  position(name, fallback) {
    return fallback;
  },
  hasFrame(name) {
    return /^custom-|^own-/.test(name);
  },
  draw(c, name, x, y, w, h, rotation = 0, alpha = 1) {
    calls.push({ name, x, y, w, h, rotation, alpha });
    return true;
  },
  drawHold(c, name, x, y, tx, ty, width) {
    calls.push({ name, x, y, tx, ty, width, body: true });
    return true;
  },
  animationFrame(pattern, index) {
    const m = String(pattern || '').match(/^(.+)\/(\d+)-(\d+)$/);
    return m ? m[1] + '-' + Math.min(Number(m[3]), Number(m[2]) + index) + '.png' : null;
  },
};
for (const name of [
  ...ctx.DCPreviewAssets.HIT_FRAMES,
  '10065.png',
  '10066.png',
  '10067.png',
  '10068.png',
  '10069.png',
])
  ctx.DCPreviewAssets.sprites.set(name, { name, complete: true, naturalWidth: 60, naturalHeight: 60 });
for (const name of [...Array.from({ length: 8 }, (_, i) => 'cursor' + (i + 1) + '.png'), ...'abcd']
  .map((x) => (x.endsWith('.png') ? x : 'changan' + x + '.png'))
  .concat('long.png'))
  V.sprites.set(name, { name, complete: true, naturalWidth: 60 });
V.draw(drawing, 600, 600, engine, 0.9, { skin, playing: true, labels: false });
assert(
  calls.some((c) => c.name === 'custom-multi.png'),
  'show outer notes use the selected classic skin',
);
assert(
  calls.filter((c) => c.name === 'custom-line.png').length === 2,
  'outer and inner judgement lines use the selected skin',
);
assert(
  images.some((c) => c.name === 'cursor4.png'),
  'joint inner multi uses the original official cursor4',
);
assert(!images.some((c) => c.filter.includes('source-in')));
calls.length = images.length = 0;
V.draw(drawing, 600, 600, engine, 1.35, { skin, labels: false });
assert(
  images.some((c) => c.name === 'cursor3.png'),
  'inner single uses original official cursor3',
);
calls.length = images.length = 0;
V.draw(drawing, 600, 600, engine, 1.9, { skin, labels: false });
assert(
  images.filter((c) => c.name === '10069.png').length >= 4,
  'inner multi holds draw same magenta hexagon at head AND persistent tail',
);
assert(
  images.some((c) => c.name === 'changand.png'),
  'inner multi body uses original official horizontal texture',
);
calls.length = images.length = 0;
V.draw(drawing, 600, 600, engine, 1.05, { skin, playing: true, hitFx: 100, labels: false });
const fx = calls.filter((c) => c.name.startsWith('HitFX-'));
assert.equal(fx.length, 1, 'outer hit uses the classic skin HitFX');
assert(
  images.some((c) => c.name === '10050.png'),
  'inner hit uses the original seven-frame sequence',
);
assert(calls.some((c) => c.name.startsWith('LightFX-')));
calls.length = 0;
V.draw(drawing, 600, 600, engine, 2.1, { skin, playing: true, hitFx: 100, labels: false });
assert(calls.some((c) => c.name.startsWith('PressFX-')));
calls.length = 0;
V.draw(drawing, 600, 600, engine, 2.1, { skin, playing: true, hitFx: 0, labels: false });
assert(
  !calls.some((c) => /^(?:HitFX|PressFX|LightFX|Judge)-/.test(c.name)),
  'intensity zero disables all skin FX',
);
innerOverrides.A = {
  tex: 'own-single.png',
  tex4: 'own-multi.png',
  tex2: 'own-body.png',
  tex3: 'own-tail.png',
};
calls.length = images.length = 0;
V.draw(drawing, 600, 600, engine, 0.9, { skin, labels: false });
assert(calls.some((c) => c.name === 'own-multi.png'));
assert(
  !images.some((c) => c.name === 'cursor4.png'),
  'explicit inner skin assets take priority over bundled defaults',
);
const preload = P.skinFrames(skin);
assert(
  preload.includes('own-multi.png') &&
    preload.includes('PressFX-31.png') &&
    preload.includes('custom-line.png'),
);
const manifest = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../dist/assets/show/manifest.json'), 'utf8'),
);
assert.equal(manifest.files.length, 13);
for (const file of manifest.files) {
  const bytes = fs.readFileSync(path.join(__dirname, '../dist/assets/show', file.filename));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), file.sha256);
  assert.equal(file.matches_apk, true);
  assert(file.official_url.startsWith('https://dancewebdemo.shenghuayule.com/dance/static/demoShow/'));
}
const urls = [];
ctx.Image = class {
  set src(value) {
    urls.push(value);
    this.name = value.split('/').pop();
    this.complete = true;
    this.naturalWidth = 60;
    queueMicrotask(() => this.onload());
  }
};
(async () => {
  V.create(source, 8);
  const assets = await V.loadSprites();
  assert.equal(assets.loaded, 13);
  assert(
    urls.every((u) => u.startsWith('assets/show/')),
    'preview default images load from the local site, not an external API',
  );
  console.log(
    'PASS v3.6: stationary appearance growth, persistent growing hold tails, joint inner/outer grouping, original APK-verified local PNGs, selected classic lines/notes, ordered inner FX, inner overrides, FX rotation/intensity/fake/slide exclusions, unified preload and no external default-sprite requests.',
  );
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
