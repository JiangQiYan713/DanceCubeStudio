'use strict';
/* 6.21.1: 节拍音 (the count-in, one click on each of the 4 beats before beat 0, or every beat) and 正解音 (note
   heads, optionally hold tails) as two sounds of their own in the editor, the 3D show and the playtest;
   打击音 when a lane becomes pressed; 界面音效 (确认 / 警告 / 场景切换); new defaults and the old setting moved
   over once; a window that replaces another opens without the old one fading back in between. */
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  distFile = require('./dist-file.cjs'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dist = path.join(__dirname, '../dist'),
  read = (f) => fs.readFileSync(path.join(dist, f), 'utf8'),
  plain = (x) => JSON.parse(JSON.stringify(x));

const ctx = { console, TextEncoder, TextDecoder, Blob, crypto: require('node:crypto').webcrypto };
vm.createContext(ctx);
for (const f of ['core', 'units', 'settings-core', 'play-core', 'beat-sound'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
const C = ctx.DCCore,
  S = ctx.DCSettings,
  B = ctx.DCBeatSound,
  P = ctx.DCPlayCore;

// Defaults: 主音乐 65 %, 节拍音 清脆 100 %, 正解音 适中 100 %, 打击音 拍手 0 %, 界面音效 50 %
const d = S.normalize({});
assert.equal(d.volume, 65);
assert.deepEqual(
  [d.beatSound.type, d.beatSound.volume, d.beatSound.enabled, d.beatSound.everyBeat],
  ['clear', 100, true, false],
);
assert.deepEqual(
  [d.answerSound.type, d.answerSound.volume, d.answerSound.enabled, d.answerSound.holdTails],
  ['moderate', 100, true, false],
);
assert.deepEqual([d.hitSound.type, d.hitSound.volume, d.hitSound.enabled], ['clap', 0, false]);
assert.deepEqual(
  ['uiConfirm', 'uiWarn', 'uiScene'].map((k) => [d[k].type, d[k].volume, d[k].enabled]),
  [
    ['pixel', 50, true],
    ['cowbell', 50, true],
    ['drop', 50, true],
  ],
);
// The old untouched default (适中 65 %) moves to the new one once; a choice of the player stays.
const old = S.normalize({ beatSound: { enabled: true, type: 'moderate', volume: 65 } });
assert.deepEqual([old.beatSound.type, old.beatSound.volume], ['clear', 100]);
const mine = S.normalize({ beatSound: { enabled: true, type: 'wood', volume: 40 } });
assert.deepEqual([mine.beatSound.type, mine.beatSound.volume], ['wood', 40]);
const later = S.normalize({ soundRevision: 1, beatSound: { enabled: true, type: 'moderate', volume: 65 } });
assert.deepEqual([later.beatSound.type, later.beatSound.volume], ['moderate', 65], 'chosen after 6.21.1');
assert.equal(S.normalize({ hitSound: { volume: 900, type: 'nope' } }).hitSound.volume, 100);
assert(B.TYPES.some(([id]) => id === S.normalize({ hitSound: { type: 'nope' } }).hitSound.type));
assert.equal(S.unpack(S.pack(d)).answerSound.type, 'moderate');

// 节拍音: the four beats before beat 0, once each; every beat when chosen; 正解音 the heads, tails when chosen
const ch = C.validateChart({
  bpm: 120,
  timings: [],
  effects: [],
  offset: 0,
  audioBeat: 0,
  notes: [
    { id: 'a', lane: 0, beat: 0, end: null },
    { id: 'b', lane: 3, beat: 0, end: null },
    { id: 'c', lane: 1, beat: 2, end: 5 },
  ],
});
assert.deepEqual(plain(B.COUNT_IN), [-4, -3, -2, -1]);
const count = B.metronome(ch);
assert.deepEqual(plain(count.map((e) => e.beat)), [-4, -3, -2, -1]);
for (let i = 1; i < count.length; i++)
  assert(Math.abs(count[i].time - count[i - 1].time - 0.5) < 1e-9, '120 BPM');
assert.deepEqual(
  plain(B.metronome(ch, { everyBeat: true }).map((e) => e.beat)),
  [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5],
);
assert.deepEqual(
  plain(B.metronome(ch, { from: 2 }).map((e) => e.beat)),
  [-2, -1, 0, 1],
  'a range counts in before itself',
);
assert.deepEqual(plain(B.answers(ch).map((e) => e.beat)), [0, 2], 'a chord is one sound');
assert.deepEqual(plain(B.answers(ch, { holdTails: true }).map((e) => e.beat)), [0, 2, 5]);

// 打击音: the moment a lane goes from not pressed to pressed (not on release, not while held)
const m = P.prepare(ch, { duration: 4 }),
  e = new P.Engine(m),
  presses = [];
e.onPress = (lane) => presses.push(lane);
e.setHeld(2, true, 0.1);
e.setHeld(2, true, 0.2);
e.setHeld(2, false, 0.3);
e.setHeld(4, true, 0.4);
assert.deepEqual(presses, [2, 4]);

// Wiring: the editor, the 3D show and the playtest each take both sounds from 设置 › 声音
const transport = read('app/transport.js'),
  labs = read('app/labs.js'),
  stage = fs.readFileSync(distFile('hands-stage'), 'utf8'),
  lab = fs.readFileSync(distFile('play-lab'), 'utf8');
assert.match(transport, /DCBeatSound\.metronome\(/);
assert.match(transport, /DCBeatSound\.answers\(/);
assert.match(transport, /sfxGain/, 'the sounds do not follow the music volume');
assert.match(labs, /metronome: \(\) => \{/);
assert.match(stage, /metronome/);
assert.match(lab, /DCBeatSound\.metronome\(model\.chart/);
assert.match(lab, /engine\.onPress = /);
assert.match(lab, /id="play\$\{id\}Volume" type="range"/, 'every sound volume is a slider');
assert.match(lab, /id="playVolume" type="range"/, 'the music volume too');

// Page: ui-sounds.js loaded after beat-sound.js; settings window replaces itself with 存储明细 etc.
const index = read('index.html');
assert(index.indexOf('js/core/ui-sounds.js') > index.indexOf('js/preview/beat-sound.js'));
const settings = read('js/settings/web-settings.js');
assert.match(settings, /const REPLACES = \['keytest', 'storage', 'tasklog'\]/);
assert.match(settings, /if \(!REPLACES\.includes\(b\.dataset\.settingsLaunch\)\) close\(\);/);
// closing windows and pages no longer fade (the stale picture of the page before flashed in between)
const motion = read('css/motion.css');
assert(!/display [\d.]+s allow-discrete/.test(motion), 'no closing fade on display');
assert(!/overlay [\d.]+s allow-discrete/.test(motion), 'no closing fade on the top layer');

// 界面音效: which button makes which sound, and a warning window when it appears
const dom = new JSDOM(
  `<!doctype html><body>
  <button data-home="library" id="a">歌曲库</button><button class="primary" id="b">x</button>
  <button id="c">应用设置</button><button id="d" class="danger">删除</button><button id="e">取消</button>
  <button id="f" disabled class="primary">应用</button><dialog id="dlg"><h3>删除这首歌？</h3></dialog></body>`,
  { runScripts: 'outside-only', pretendToBeVisual: true },
);
const w = dom.window;
w.confirm = () => true;
w.eval(read('js/core/ui-sounds.js'));
const kind = (id) => w.DCUiSounds.kindOf(w.document.getElementById(id));
assert.equal(kind('a'), 'uiScene');
assert.equal(kind('b'), 'uiConfirm');
assert.equal(kind('c'), 'uiConfirm');
assert.equal(kind('d'), null, 'a danger button: its warning plays when it appears');
assert.equal(kind('e'), null);
assert.equal(kind('f'), null);
// switched off or without Web Audio (this fixture), a click never throws
w.DCUiSounds.configure({ prefs: () => ({ uiConfirm: { enabled: false, volume: 50, type: 'pixel' } }) });
w.document.getElementById('b').click();
w.DCUiSounds.configure({ prefs: () => ({ uiConfirm: { enabled: true, volume: 50, type: 'pixel' } }) });
w.document.getElementById('b').click();
dom.window.close();

console.log(
  'PASS 6.21.1: sound defaults + one-time move, 4-beat count-in / every beat, 正解音 heads + tails, 打击音 on press, three scenes wired, 界面音效 kinds, settings → tool without the closing flash.',
);
