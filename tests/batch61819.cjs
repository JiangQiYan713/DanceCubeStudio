'use strict';
/* 6.18.19: 3D 演出 — two beats before the first note when playing from the start, everything prepared
   before playing (progress reported); the account page's bar (返回 · 概览 · 切换账号) and frame; frames kept on
   their own. */
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');

(async () => {
  // 3D 演出
  {
    const ctx = {
      console,
      Math,
      Map,
      Set,
      Object,
      Array,
      Number,
      String,
      JSON,
      Date,
      Promise,
      setTimeout,
      Error,
      TypeError,
    };
    ctx.cancelAnimationFrame = () => {};
    ctx.requestAnimationFrame = () => 0;
    vm.createContext(ctx);
    ctx.globalThis = ctx;
    for (const f of ['core', 'fenglv-hands', 'hands-config', 'hands-patterns', 'hands', 'hands-stage']) {
      const src = fs.readFileSync(distFile(f), 'utf8');
      if (f === 'fenglv-hands') {
        const module = { exports: {} };
        vm.runInContext('(function (module, exports) {' + src + '\n})', ctx)(module, module.exports);
        ctx.FenglvHands = module.exports;
      } else vm.runInContext(src, ctx);
    }
    const tap = (lane, beat) => ({ lane, beat, end: null });
    const report = ctx.DCHands.analyze({ bpm: 120, notes: [tap(0, 0), tap(3, 1), tap(1, 2), tap(4, 3)] });
    const g = new Proxy(
      {},
      { get: (o, k) => (/^create.*Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}) },
    );
    const canvas = { getContext: () => g, clientWidth: 640, clientHeight: 360 };
    const first = report.notes[0].t;
    const v = ctx.DCHandsStage.create(canvas, { report, lead: 1 }); // two beats at 120 BPM
    assert.ok(Math.abs(v.begin - (first - 1)) < 1e-9, 'starts two beats before the first note');
    assert.ok(Math.abs(v.time - v.begin) < 1e-9, 'the clock starts there, before 0 if need be');
    const old = ctx.DCHandsStage.create(canvas, { report });
    assert.equal(old.begin, Math.max(0, first - 1.5), 'without lead as before');
    const seen = [];
    const x = await v.prepare((k, what) => seen.push([k, what]));
    assert.ok(x && x.total > 0, 'effort worked out during preparation');
    assert.equal(seen[0][0], 0);
    assert.equal(seen.at(-1)[0], 1);
    assert.ok(
      seen.every((s, i) => !i || s[0] >= seen[i - 1][0]),
      'progress only grows',
    );
    assert.ok(seen.some((s) => s[1] === '模拟体力'));
    assert.equal(await v.effort(), x, 'the window figures reuse the prepared effort');
    assert.equal(v.prepare(), v.prepare(), 'prepared once');
    assert.ok(Math.abs(v.time - v.begin) < 1e-9, 'warm-up frames leave the clock where it was');
    v.destroy();
    old.destroy();
  }
  // the window: playing waits for the preparation
  {
    const view = fs.readFileSync(distFile('hands-view'), 'utf8');
    assert.ok(view.includes('playBtn.disabled = true;') && view.includes('lead: bpm > 0 ? 120 / bpm : 1.5'));
    assert.match(view, /正在准备 3D 演出/);
    const labs = fs.readFileSync(path.join(__dirname, '../dist/app/labs.js'), 'utf8');
    assert.match(labs, /async prepare\(\) \{[\s\S]*?img\.decode/);
  }
  // account page CSS: the frame scrolls on a phone (6.18.17 had made it overflow: visible)
  {
    const css = fs.readFileSync(path.join(__dirname, '../dist/css/account.css'), 'utf8');
    const rules = [
      ...css.matchAll(/html\[data-device='phone'\] \.account-page \.account-frame \{([^}]*)\}/g),
    ].map((m) => m[1]);
    assert.ok(rules.length, 'phone frame rules');
    const scroll = rules.filter((r) => /overflow/.test(r)).at(-1);
    assert.match(scroll, /overflow-y: auto/, 'the last phone rule about overflow lets the frame scroll');
    assert.ok(!/overflow: visible/.test(scroll));
    assert.match(css, /\.account-page \.account-bar \{[^}]*margin: 0;/);
  }
  // the vault keeps the frame address; faces are kept one by one
  {
    const store = fs.readFileSync(distFile('account-store'), 'utf8');
    assert.match(store, /frame: A\.mediaURL\(user\.frame\)/);
    assert.match(store, /'HeadimgBoxPath' in info \? info\.HeadimgBoxPath : item\.user\.frame/);
    const faces = fs.readFileSync(distFile('account-faces'), 'utf8');
    assert.match(faces, /let f = await keep\('face', faceUrl\),\s*fr = await keep\('frame', frameUrl\)/);
  }
  console.log('6.18.19 batch: 3D 演出 lead-in and preparation, account bar and frame, kept frames');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
