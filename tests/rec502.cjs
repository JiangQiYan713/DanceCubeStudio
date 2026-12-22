'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { console };
x.window = x;
vm.createContext(x);
for (const f of ['core', 'rec-core', 'rec-overlay']) vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), x);
const R = x.DCRecCore,
  t = new R.Tracker({ fps: 30, flight: 0.5, sparse: true });
const d = (lane, q) => ({ lane, q, x: 80 + q * 20, y: 90, size: 16, type: 0, score: 0.95, body: 0 });
const first = [d(0, 0.6), d(1, 0.6)];
t.push(0, first);
assert(first[0].trackId && first[1].trackId);
assert.notEqual(first[0].trackId, first[1].trackId);
const next = [d(1, 0.67), d(0, 0.67)];
t.push(1 / 30, next);
assert.equal(next[1].trackId, first[0].trackId);
t.push(2 / 30, []);
const afterGap = [d(0, 0.8)];
t.push(3 / 30, afterGap);
assert.equal(afterGap[0].trackId, first[0].trackId);
for (let i = 4; i < 20; i++) t.push(i / 30, []);
assert(t.events.some((e) => e.trackId === first[0].trackId));
const fresh = [d(0, 0.4)];
t.push(1, fresh);
assert(fresh[0].trackId > first[1].trackId);
const calls = [],
  ctx = {
    save() {},
    restore() {},
    setLineDash(a) {
      calls.push(['dash', a.length]);
    },
    strokeRect(...a) {
      calls.push(['box', ...a, this.globalCompositeOperation]);
    },
    measureText(s) {
      return { width: s.length * 6 };
    },
    fillRect() {},
    fillText(s) {
      calls.push(['text', s]);
    },
  };
x.DCRecOverlay.draw(ctx, [first[0], { ...d(2, 0.7), trackId: undefined }], {
  width: 480,
  height: 270,
  time: 1.25,
  frameNumber: 38,
  fps: 30,
});
assert.equal(calls.filter((c) => c[0] === 'box').length, 2);
assert(calls.filter((c) => c[0] === 'box').every((c) => c.at(-1) === 'difference'));
assert(calls.some((c) => c[0] === 'text' && c[1].includes('#' + first[0].trackId)));
assert(calls.some((c) => c[0] === 'text' && c[1].includes('未关联')));
assert(calls.some((c) => c[0] === 'text' && c[1].includes('帧 38')));
console.log(
  'PASS stable diagnostic IDs, lane independence, short occlusion, non-reuse, event linkage and inverse overlays with source frame/time.',
);
