'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { console, DOMException, setTimeout, clearTimeout };
x.window = x;
x.DCRecCore = {};
x.DCCore = {};
vm.createContext(x);
vm.runInContext(fs.readFileSync(distFile('rec-lab'), 'utf8'), x);
function fixture(total = 40) {
  let time = -1,
    decoded = -1,
    drawn = -1,
    listeners = 0,
    paused = 0;
  class Video extends EventTarget {
    constructor() {
      super();
      this.duration = total / 30;
      this.readyState = 2;
    }
    get currentTime() {
      return time;
    }
    set currentTime(v) {
      time = v;
      this.seeking = true;
      setTimeout(() => {
        this.seeking = false;
        decoded = Math.floor(v * 30);
        this.dispatchEvent(new Event('seeked'));
      }, 1);
    }
    pause() {
      paused++;
    }
    addEventListener(...a) {
      listeners++;
      super.addEventListener(...a);
    }
    removeEventListener(...a) {
      listeners--;
      super.removeEventListener(...a);
    }
  }
  const video = {
    el: new Video(),
    canvas: { width: 2, height: 2 },
    ctx: {
      drawImage() {
        drawn = decoded;
      },
      getImageData() {
        return { data: new Uint8ClampedArray(16), width: 2, height: 2, index: drawn };
      },
    },
    closed: false,
    frame: x.DCRecLab.LocalVideo.prototype.frame,
  };
  return { video, listeners: () => listeners, paused: () => paused };
}
(async () => {
  const f = fixture(),
    out = [];
  for await (const read of x.DCRecLab.LocalVideo.prototype.sequence.call(
    f.video,
    30,
    new AbortController().signal,
  ))
    out.push(read);
  assert.equal(out.length, 40);
  assert(out.every((r, i) => r.frame.index === i));
  assert(out.every((r, i) => Math.abs(r.time - (i + 0.25) / 30) < 1e-9));
  assert(out.every((r) => r.exact === false));
  assert.equal(f.listeners(), 0);
  const early = fixture();
  let count = 0;
  for await (const read of x.DCRecLab.LocalVideo.prototype.sequence.call(
    early.video,
    30,
    new AbortController().signal,
  )) {
    if (++count === 4) break;
  }
  assert.equal(count, 4);
  assert.equal(early.listeners(), 0);
  const aborted = fixture(),
    controller = new AbortController();
  await assert.rejects(
    async () => {
      for await (const read of x.DCRecLab.LocalVideo.prototype.sequence.call(
        aborted.video,
        30,
        controller.signal,
      ))
        controller.abort();
    },
    (e) => e.name === 'AbortError',
  );
  assert.equal(aborted.listeners(), 0);
  const missing = fixture(3);
  missing.video.el.dispatchEvent = () => true;
  let received = 0;
  for await (const r of x.DCRecLab.LocalVideo.prototype.sequence.call(
    missing.video,
    30,
    new AbortController().signal,
  )) {
    assert.equal(r.frame.index, received++);
  }
  assert.equal(received, 3);
  assert.equal(missing.listeners(), 0);
  console.log(
    'PASS indexed capture, seek readiness, nominal timestamps, early stop, cancellation and cleanup.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
