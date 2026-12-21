'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const ctx = { console, URL, location: { href: 'https://example.invalid/' } };
ctx.window = ctx;
vm.createContext(ctx);
for (const file of [
  'core',
  'settings-core',
  'project',
  'preview-assets',
  'preview-shared',
  'account-core',
  'account-profile',
])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/' + file + '.js'), 'utf8'), ctx);
const S = ctx.DCSettings,
  P = ctx.DCPreview,
  A = ctx.DCAccountCore,
  plain = (x) => JSON.parse(JSON.stringify(x)),
  near = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`),
  defaults = ctx.DCProject.DEFAULT_SETTINGS;
const custom = S.normalize({
  ...defaults,
  theme: 'custom',
  customColors: { accent: '#123abc' },
  lineStyles: { sub4: { color: '#e32279', width: 2.3, opacity: 42, cap: 'round', pattern: 'dotted' } },
  previewOffsets: { outer: 17, inner: -9, spawn: 6, holdFx: 3 },
});
assert.equal(custom.customColors.accent, '#123abc');
assert.equal(custom.customColors.bg, defaults.customColors.bg);
assert.equal(custom.lineStyles.sub4.cap, 'round');
assert.equal(custom.lineStyles.sub4.width, 2.3);
assert.equal(custom.lineStyles.sub2.cap, 'butt');
assert.equal(S.LINES.length, 19);
for (const [beat, key] of [
  [0, 'bar'],
  [4, 'bar'],
  [3, 'beat'],
  [0.5, 'sub2'],
  [0.25, 'sub4'],
  [0.75, 'sub4'],
  [1 / 3, 'sub3'],
  [5 / 6, 'sub6'],
  [3 / 8, 'sub8'],
  [1 / 64, 'sub64'],
])
  assert.equal(S.keyForBeat(beat), key);
const packed = S.pack({
  ...custom,
  access_token: 'MUST_NOT_LEAVE',
  account: { token: 'MUST_NOT_LEAVE' },
  background: { ...custom.background, access_token: 'MUST_NOT_LEAVE' },
  songs: [{ title: 'private' }],
});
assert(!JSON.stringify(packed).includes('MUST_NOT_LEAVE'));
assert(!('songs' in packed.settings));
assert.deepEqual(plain(S.unpack(packed)), plain(custom));
assert.throws(() => S.unpack({ format: 'other', settings: {} }));
assert.throws(() => S.effectiveURL('javascript:alert(1)'));
assert.equal(S.effectiveURL('http://example.com/a.png'), 'https://example.com/a.png');
assert.equal(S.backgroundKind({ type: 'auto', url: 'https://a/a.mp4?x=1' }), 'video');
assert.equal(S.backgroundKind({ type: 'auto', url: 'https://a/a.webp' }), 'image');
assert.equal(S.backgroundKind({ type: 'auto', url: S.DEFAULTS.background.url }), 'page');
assert.equal(S.DEFAULTS.background.opacity, 30);
const safe = S.normalize({
  ...defaults,
  targetFps: 0,
  preload: 'invalid',
  previewOffsets: { outer: 'NaN' },
  background: { opacity: 300, zoom: -2 },
  lineStyles: { sub4: { width: -2, opacity: 900, color: 'url(x)', cap: 'evil' } },
});
assert.equal(safe.targetFps, 60);
assert.equal(safe.preload, 'off');
assert.equal(safe.previewOffsets.outer, 0);
assert.equal(safe.background.opacity, 100);
assert.equal(safe.background.zoom, 0.1);
assert.equal(safe.lineStyles.sub4.width, 0);
assert.equal(safe.lineStyles.sub4.opacity, 100);
assert.equal(safe.lineStyles.sub4.cap, 'butt');
const chart = ctx.DCCore.validateChart({ bpm: 120, notes: [] }),
  session = ctx.DCProject.normalize({
    format: 'dc-studio-3',
    song: { title: 'Fixture' },
    charts: [chart],
    settings: { gridColor: '#112233', gridWidth: 1.4, gridOpacity: 30 },
  });
assert.equal(session.settings.lineStyles.sub8.color, '#112233');
assert.equal(session.settings.lineStyles.sub8.width, 1.4);
assert.equal(session.settings.lineStyles.sub8.opacity, 15);
const strokes = [],
  canvas = {
    save() {},
    restore() {},
    setLineDash(v) {
      this.dash = v;
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      strokes.push({
        width: this.lineWidth,
        alpha: this.globalAlpha,
        cap: this.lineCap,
        color: this.strokeStyle,
        dash: this.dash,
      });
    },
  };
S.stroke(canvas, custom, 'sub4', 0, 0, 10, 0);
assert.deepEqual(plain(strokes[0]), {
  width: 2.3,
  alpha: 0.42,
  cap: 'round',
  color: '#e32279',
  dash: [1, 4],
});
for (const side of [360, 600, 960]) {
  const base = P.layout(side, side, null),
    changed = P.layout(side, side, null, custom),
    measure = (before, after) => Math.hypot(after[0] - before[0], after[1] - before[1]) * base.scale;
  for (let i = 0; i < 6; i++) {
    near(measure(base.points[i], changed.points[i]), 17 * base.picture.scale);
    near(measure(base.innerEnd[i], changed.innerEnd[i]), 9 * base.picture.scale);
    near(measure(base.starts[i], changed.starts[i]), 6 * base.picture.scale);
    for (const inner of [false, true])
      for (const multi of [false, true]) {
        const size = [52.8, 52.8],
          target = P.noteEnd(changed, i, inner, multi, size, { hex: true }),
          boundary = inner ? changed.innerBoundary[i] : changed.boundary[i],
          len = Math.hypot(...boundary),
          normal = [boundary[0] / len, boundary[1] / len],
          front = inner ? normal.map((x) => -x) : normal,
          support = ctx.DCPreviewAssets.support(ctx.DCPreviewAssets.name(inner, multi), size, front);
        near((boundary[0] - target[0]) * front[0] + (boundary[1] - target[1]) * front[1], 0);
      }
  }
}
for (const [raw, expected] of [
  [8000, 8],
  [250, 0.25],
  [0, 0],
  [-3250, -3.25],
])
  assert.equal(ctx.DCAccountProfile.settingDisplay({ type: 4 }, raw), expected);
assert.equal(ctx.DCAccountProfile.settingPlan({}, 'MusicSpeed', 1000).params.speed, 1000000);
assert.equal(ctx.DCAccountProfile.settingPlan({}, 13, -3.25).params.value, -3250);
assert.throws(() => ctx.DCAccountProfile.settingPlan({}, 13, Infinity));
const now = Date.now();
assert(A.expiry({ ExpireTime: new Date(now + 7 * 86400000).toISOString() }, now).soon);
assert(!A.expiry({ ExpireTime: new Date(now + 7 * 86400000 + 1).toISOString() }, now).soon);
assert(!A.expiry({ ExpireTime: new Date(now - 1).toISOString() }, now).soon);
assert(!A.expiry({ ExpireTime: null }, now).soon);
const stored = JSON.parse(fs.readFileSync(path.join(__dirname, '../dist/assets/web-defaults.json'), 'utf8'));
assert.deepEqual(plain(S.unpack(stored)), plain(S.pack(defaults).settings));
assert(!fs.existsSync(path.join(__dirname, '../dist/assets/web-background/index.html')));
assert(
  !fs
    .readFileSync(path.join(__dirname, '../dist/web-settings.js'), 'utf8')
    .includes('assets/web-background/index.html'),
);
console.log(
  'PASS v3.8 preferences: theme/line settings, rational line classes, portable JSON without credentials, legacy migration, finite bounds, reference-pixel geometry at 3 sizes, center-aligned hexes, 7-day expiry and external wallpaper without bundled snapshot.',
);
