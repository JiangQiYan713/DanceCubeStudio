'use strict';
/* 6.18.21: 3D 演出 timeline as the editor's (from 0:00 when the notes start after the music, below 0 when
   earlier, signed clock); warm-up paints only the hidden texture; account bar labels; 添加账号 opens at once;
   an empty strip under the phone's bottom tabs. */
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
(async () => {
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
  const g = new Proxy(
    {},
    { get: (o, k) => (/^create.*Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}) },
  );
  const canvas = { getContext: () => g, clientWidth: 640, clientHeight: 360 };
  const tap = (lane, beat) => ({ lane, beat, end: null });
  // notes from 4 s on (beat 8 at 120 BPM): from 0:00
  const late = ctx.DCHands.analyze({ bpm: 120, notes: [tap(0, 8), tap(3, 9)] });
  const v1 = ctx.DCHandsStage.create(canvas, { report: late, lead: 1 });
  assert.equal(v1.begin, 0, 'notes after the music starts: from 0:00');
  // notes at once: two beats before, below 0
  const early = ctx.DCHands.analyze({ bpm: 120, notes: [tap(0, 0.5), tap(3, 1)] });
  const v2 = ctx.DCHandsStage.create(canvas, { report: early, lead: 1 });
  assert.ok(Math.abs(v2.begin - (early.notes[0].t - 1)) < 1e-9 && v2.begin < 0, 'from −0:0x');
  v2.seek(-5);
  assert.ok(Math.abs(v2.time - v2.begin) < 1e-9, 'no seeking before the start');
  v1.destroy();
  v2.destroy();
  const stage = fs.readFileSync(distFile('hands-stage'), 'utf8');
  assert.match(stage, /panel\.paint\(tg, TEX, TEX, t \+ 0\.05/, 'warm-up into the texture');
  assert.ok(!/clock = t \+ 0\.05;/.test(stage), 'no warm-up frames on the stage');
  const view = fs.readFileSync(distFile('hands-view'), 'utf8');
  assert.match(view, /\(t < 0 \? '−' : ''\)/);
  assert.match(view, /view\.begin \+ \(\+seekBar\.value \/ 1000\) \* \(view\.duration - view\.begin\)/);
  // account
  const page = fs.readFileSync(distFile('account-page'), 'utf8');
  assert.ok(page.includes('>返回主页</span>') && page.includes('<span>账号信息概览</span>'));
  assert.match(page, /account-switch-label/);
  const acc = fs.readFileSync(distFile('account'), 'utf8');
  assert.match(
    acc,
    /root\.DCNet\.reach\(A\.BASE \+ '\/', 5000\)\s*\.then/,
    'the reach check runs in the background',
  );
  assert.ok(!/await root\.DCNet\.reach/.test(acc));
  const css = fs.readFileSync(path.join(__dirname, '../dist/css/account.css'), 'utf8');
  assert.match(css, /\.account-page \.account-switch > \.account-switch-face \{[^}]*overflow: visible/);
  const phone = fs.readFileSync(path.join(__dirname, '../dist/css/phone.css'), 'utf8');
  assert.match(phone, /--tabs-gap: max\(12px, env\(safe-area-inset-bottom\)\)/);
  assert.match(phone, /padding-bottom: var\(--tabs-gap\)/);
  console.log(
    '6.18.21 batch: 3D timeline like the editor, texture warm-up, account bar labels, quick 添加账号, tabs gap',
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
