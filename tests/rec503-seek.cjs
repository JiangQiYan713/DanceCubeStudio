'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  x = { console, DOMException, setTimeout: (f, ms) => setTimeout(f, ms >= 12000 ? 8 : 1), clearTimeout };
x.window = x;
x.DCRecCore = {};
x.DCCore = {};
vm.createContext(x);
vm.runInContext(fs.readFileSync(distFile('rec-lab'), 'utf8'), x);
function video(recover) {
  let writes = 0,
    time = 0,
    listeners = 0;
  class El extends EventTarget {
    constructor() {
      super();
      this.duration = 2;
      this.readyState = 1;
      this.seeking = true;
    }
    get currentTime() {
      return time;
    }
    set currentTime(t) {
      time = t;
      writes++;
      if (recover && writes >= 3) {
        this.readyState = 2;
        this.seeking = false;
      }
    }
    pause() {}
    addEventListener(...args) {
      listeners++;
      super.addEventListener(...args);
    }
    removeEventListener(...args) {
      listeners--;
      super.removeEventListener(...args);
    }
  }
  return {
    el: new El(),
    canvas: { width: 1, height: 1 },
    ctx: {
      drawImage() {},
      getImageData() {
        return { data: new Uint8ClampedArray(4) };
      },
    },
    closed: false,
    writes: () => writes,
    listeners: () => listeners,
  };
}
(async () => {
  const a = video(true),
    frame = await x.DCRecLab.LocalVideo.prototype.frame.call(a, 0.5);
  assert.equal(frame.time, 0.5);
  assert.equal(a.writes(), 3, 'timeout retries with a backward nudge then target');
  assert.equal(a.listeners(), 0);
  const b = video(false);
  await assert.rejects(
    x.DCRecLab.LocalVideo.prototype.frame.call(b, 0.5),
    (e) => e.seekTimeout && e.message.includes('已尝试 2 次'),
  );
  assert.equal(b.writes(), 3, 'retry bounded to two target attempts');
  assert.equal(b.listeners(), 0);
  console.log(
    'PASS stalled local decoder retry, missing seeked recovery via readiness, precise bounded timeout and cleanup.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
