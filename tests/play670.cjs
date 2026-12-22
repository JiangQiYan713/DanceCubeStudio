'use strict';
const distFile = require('./dist-file.cjs');
/* 6.7.0 playtest rules and pieces without a page: how a finger takes, keeps and lets go of a lane, the
   key status trapezoids, local best records, and the built-in recipe templates. */
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  v = { console, TextEncoder, TextDecoder, Blob };
vm.createContext(v);
for (const f of ['core', 'units', 'play-core', 'play-results', 'preview-shared', 'play-status', 'recipes'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), v);
const C = v.DCCore,
  P = v.DCPlayCore,
  R = v.DCPlayResults,
  S = v.DCPlayStatus,
  T = v.DCRecipes;

/* Zones as the playtest makes them by default: tap ×3 at distance 1, slide ×1.6 at 1.3, 50 % longer. */
const tapSet = Array.from({ length: 6 }, () => ({ distance: 1, size: 3 })),
  slideSet = Array.from({ length: 6 }, () => ({ distance: 1.3, size: 1.6, stretch: 0.5 })),
  fit = P.fitScale([...tapSet, ...slideSet]),
  tap = P.pads(1000, 1000, tapSet, fit),
  slide = P.pads(1000, 1000, slideSet, fit),
  lanesOf = (events) => events.map((e) => e.lane).join();
const centre = { x: 500, y: 500 },
  inTap = (lane, x, y) => P.hitPad(x, y, [tap[lane]]) !== null,
  inSlide = (lane, x, y) => P.hitPad(x, y, [slide[lane]]) !== null;

// A press takes the tap zone it lands in; in an overlap, the nearest centre wins.
for (const p of tap) assert.equal(P.hitPad(p.x, p.y, tap), p.lane);
// A press in the middle, outside every tap zone, takes nothing.
assert.equal(P.hitPad(centre.x, centre.y, tap), null, 'the centre is outside the tap zones');

// Sliding from lane 1 straight into lane 4's slide zone takes lane 4 at once.
{
  const a = slide[1],
    b = slide[4];
  const events = P.traceInput(tap[1].x, tap[1].y, b.x, b.y, 1, tap, slide, 'tap');
  assert.equal(events.at(-1).lane, 4);
  assert.equal(events.at(-1).origin, 'slide');
  assert(!events.some((e) => e.lane !== null && e.lane !== 4), 'no other lane is taken on the way');
  void a;
}
// A press that took nothing starts only by entering a slide zone, never by moving into a tap zone.
{
  // Find a point inside lane 0's tap zone but outside every slide zone.
  let only = null;
  for (let r = 0; r < 1 && !only; r += 0.02)
    for (let k = 0; k <= 1; k += 0.05) {
      const x = tap[0].x + (tap[0].x - centre.x) * r * k,
        y = tap[0].y + (tap[0].y - centre.y) * r * k + tap[0].r * r;
      if (inTap(0, x, y) && P.hitPad(x, y, slide) === null && P.hitPad(x, y, tap) === 0) {
        only = { x, y };
        break;
      }
    }
  assert(only, 'a point in a tap zone that no slide zone covers');
  // From far outside the field into that point: no lane.
  const outside = { x: 1, y: 1 };
  assert.equal(P.hitPad(outside.x, outside.y, tap), null);
  const path = P.traceInput(outside.x, outside.y, only.x, only.y, null, tap, slide, 'tap'),
    crossed = path.some((e) => e.lane !== null);
  // The straight path may cross a slide zone on its way; if it does not, nothing may be taken.
  let touched = false;
  for (let t = 0; t <= 1; t += 0.002)
    if (P.hitPad(outside.x + (only.x - outside.x) * t, outside.y + (only.y - outside.y) * t, slide) !== null)
      touched = true;
  if (!touched) assert(!crossed, 'moving into a tap zone does not start a lane');
  // Starting in the centre and moving out along lane 4: its slide zone is entered, lane 4 starts.
  const out = P.traceInput(centre.x, centre.y, slide[4].x, slide[4].y, null, tap, slide, 'tap');
  assert.equal(lanesOf(out), '4');
}
// A lane taken by a press is let go when the finger leaves its tap zone, even inside its slide zone.
{
  // Small tap zones and long slide zones, so that a slide zone reaches past its tap zone.
  const tapSet2 = Array.from({ length: 6 }, () => ({ distance: 1, size: 1.4 })),
    slideSet2 = Array.from({ length: 6 }, () => ({ distance: 1.3, size: 1.6, stretch: 0.8 })),
    fit2 = P.fitScale([...tapSet2, ...slideSet2]),
    tap = P.pads(1000, 1000, tapSet2, fit2),
    slide = P.pads(1000, 1000, slideSet2, fit2),
    inTap = (lane, x, y) => P.hitPad(x, y, [tap[lane]]) !== null,
    inSlide = (lane, x, y) => P.hitPad(x, y, [slide[lane]]) !== null;
  // A point in lane 2's slide zone (the stretched part) outside its tap zone.
  const s = slide[2];
  const fits = [];
  for (let k = 0; k <= 1; k += 0.01) {
    const x = s.tip[0] + (s.x - s.tip[0]) * k,
      y = s.tip[1] + (s.y - s.tip[1]) * k;
    if (inSlide(2, x, y) && !inTap(2, x, y)) fits.push({ x, y });
  }
  const spot = fits[Math.floor(fits.length / 2)] || null;
  assert(spot, 'the stretched slide zone reaches past the tap zone');
  const pressed = P.traceInput(tap[2].x, tap[2].y, spot.x, spot.y, 2, tap, slide, 'tap');
  assert.equal(pressed.length, 1, 'a pressed lane is let go outside its tap zone');
  assert.equal(pressed[0].lane, null);
  // Taken by sliding: the same spot keeps it (the player's choice for 6.7.0).
  const slid = P.traceInput(spot.x, spot.y, spot.x + 0.1, spot.y, 2, tap, slide, 'slide');
  assert.equal(slid.length, 0, 'a slid lane is kept inside its slide zone');
  // Leaving both zones lets go of it.
  const away = P.traceInput(spot.x, spot.y, centre.x, centre.y, 2, tap, slide, 'slide');
  assert.equal(away.at(-1).lane, null);
}
// Tap origin: leaving the tap zone while in no slide zone lets go.
{
  const far = { x: tap[4].x + tap[4].r * 3, y: tap[4].y };
  const out = P.traceInput(tap[4].x, tap[4].y, far.x, far.y, 4, tap, slide, 'tap');
  assert.equal(out.at(-1).lane, null);
}

// Status trapezoids: the wide side faces the frame, the narrow side the centre; the fill sits inside.
{
  const l = v.DCPreview.layout(800, 800, null, {});
  const shapes = S.shapes(l, S.DEFAULTS);
  assert.equal(shapes.length, 6);
  for (const shape of shapes) {
    const [a, b, c2, d] = shape.points,
      cx = l.cx + (l.origin?.[0] || 0) * l.scale,
      cy = l.cy + (l.origin?.[1] || 0) * l.scale,
      dist = (p) => Math.hypot(p[0] - cx, p[1] - cy),
      wide = Math.hypot(a[0] - b[0], a[1] - b[1]),
      narrow = Math.hypot(c2[0] - d[0], c2[1] - d[1]);
    assert(Math.abs(narrow / wide - S.DEFAULTS.statusTaper) < 1e-9, 'taper');
    assert(dist([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) > dist([(c2[0] + d[0]) / 2, (c2[1] + d[1]) / 2]));
    // Every corner of the fill is 2 px inside: its distance to each border line is at least 2 px.
    for (const p of shape.fill)
      for (let i = 0; i < 4; i++) {
        const q = shape.points[i],
          r = shape.points[(i + 1) % 4],
          len = Math.hypot(r[0] - q[0], r[1] - q[1]),
          away = Math.abs((r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0])) / len;
        assert(away >= 2 - 1e-6, 'fill keeps its distance from the border');
      }
  }
  // Size and distance move the shapes as asked.
  const far = S.shapes(l, { ...S.DEFAULTS, statusDistance: 1.6 }),
    big = S.shapes(l, { ...S.DEFAULTS, statusSize: S.DEFAULTS.statusSize * 2 });
  assert(
    Math.hypot(far[0].label[0] - 400, far[0].label[1] - 400) >
      Math.hypot(shapes[0].label[0] - 400, shapes[0].label[1] - 400),
  );
  const width = (s) => Math.hypot(s.points[0][0] - s.points[1][0], s.points[0][1] - s.points[1][1]);
  assert(Math.abs(width(big[0]) / width(shapes[0]) - 2) < 1e-9);
  assert.throws(() => S.validate({ statusTaper: 2 }), /梯度/);
  assert.throws(() => S.validate({ statusOpacity: 101 }), /不透明度/);
  assert.equal(S.validate({}).statusInset, 3.5);
  assert.equal(S.validate({}).statusOpacity, 68);
  // On draws the fill and a bold number; off draws neither.
  const calls = [],
    ctx = new Proxy(
      {},
      {
        get: (o, k) =>
          k in o
            ? o[k]
            : k === 'fill' || k === 'fillText' || k === 'stroke'
              ? (...a) => calls.push([k, ctx.font, ...a])
              : typeof k === 'string' && /^(save|restore|beginPath|moveTo|lineTo|closePath)$/.test(k)
                ? () => {}
                : undefined,
        set: (o, k, value) => ((o[k] = value), true),
      },
    );
  S.draw(ctx, l, S.DEFAULTS, [true]);
  assert.equal(calls.filter((x) => x[0] === 'fill').length, 1, 'only lane 1 is filled');
  const numbers = calls.filter((x) => x[0] === 'fillText');
  assert(numbers[0][1].startsWith('800'), 'the pressed number is bold');
  assert(numbers[1][1].startsWith('500'));
  assert.deepEqual(
    numbers.map((x) => x[2]),
    ['1', '2', '3', '4', '5', '6'],
  );
  calls.length = 0;
  S.draw(ctx, l, { ...S.DEFAULTS, statusShow: false }, [true]);
  assert.equal(calls.length, 0);
}

// Local best: only what beats the record is kept, separately per scoring mode and chart contents.
{
  const store = new Map(),
    storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, x) => store.set(k, x) },
    chart = { notes: [{ lane: 0, beat: [0, 0, 1], end: null }] },
    res = (score, miss = 0) => ({
      score,
      maxScore: 100,
      completion: score / 100,
      maxCombo: 1,
      stats: Object.fromEntries(
        ['perfect', 'great', 'good', 'miss'].map((g) => [g, { notes: g === 'miss' ? miss : 0 }]),
      ),
    }),
    key = R.bestKey({ songId: 's', chartId: 'c', chart, mode: 'standard' });
  assert.notEqual(key, R.bestKey({ songId: 's', chartId: 'c', chart, mode: 'professional' }));
  assert.notEqual(key, R.bestKey({ songId: 's', chartId: 'c', chart: { notes: [] }, mode: 'standard' }));
  assert.notEqual(
    R.bestKey({ songId: 's', chartId: 'c', chart, mode: 'custom', custom: [1, 2, 3, 4] }),
    R.bestKey({ songId: 's', chartId: 'c', chart, mode: 'custom', custom: [1, 2, 3, 5] }),
  );
  const first = R.recordBest(key, res(80), storage);
  assert(first.isNew && !first.previous);
  const worse = R.recordBest(key, res(70), storage);
  assert(!worse.isNew);
  assert.equal(worse.best.score, 80);
  const better = R.recordBest(key, res(90), storage);
  assert(better.isNew);
  assert.equal(better.previous.score, 80);
  assert.equal(R.readBest(storage)[key].score, 90);
}

// Built-in recipe templates: valid, start at beat 0, no notes on top of each other, read-only ids.
{
  assert(T.BUILTIN.length >= 12);
  for (const r of T.BUILTIN) {
    assert(T.isBuiltin(r));
    assert(r.tags.includes('内置'));
    const notes = T.instantiate(r, { beat: 8 });
    assert(!T.collisions([], notes), r.name + ' has no overlaps');
    assert.equal(Math.min(...notes.map((n) => n.beat)), 8);
  }
  assert(!T.isBuiltin({ id: 'mine' }));
  assert.equal(new Set(T.BUILTIN.map((r) => r.id)).size, T.BUILTIN.length);
}
console.log(
  'PASS 6.7.0 playtest rules: press/slide/hold/release, status trapezoids, local best, built-in templates.',
);
