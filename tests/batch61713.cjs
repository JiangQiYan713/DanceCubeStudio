// 6.17.13: 手序 (lock-hand, 交互 orientation, elbow + hand on a forearm, 保护套 followed by one hand), the 3D
// 演出 (正解音 and the power curve), REC 实验室 as an optional component, 格式转换 and 皮肤工坊 layout.
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const dist = path.join(__dirname, '../dist');
const ctx = { console, Math, Map, Set, Object, Array, Number, String, JSON };
vm.createContext(ctx);
ctx.globalThis = ctx;
for (const f of ['core', 'fenglv-hands', 'hands-config', 'hands-patterns', 'hands'])
  vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), ctx);
const H = ctx.DCHands,
  // Chart passages as [lane, beat, end] with a few beats before; the limbs of [a, b].
  play = (bpm, rows, a, b, o) =>
    H.analyze({ bpm, notes: rows.map(([lane, beat, end]) => ({ lane, beat, end })) }, o)
      .notes.filter((n) => n.beat >= a && n.beat <= b)
      .map((n) => n.beat + ':' + n.key + n.limb)
      .join(' ');
const cases = [
  // 锁手 (17099 DEAD END, level 19, combo 662): right 5 hold, left 4, left 6 hold, right 4, right 3 hold, left 4, left 2 hold, right 4
  [
    115,
    [
      [3, 136, null],
      [1, 136.5, 136.5833],
      [2, 136.5833, 136.6667],
      [3, 137, null],
      [1, 137.5, 138.5],
      [0, 138, null],
      [4, 138.5, 139.5],
      [3, 139, null],
      [1, 139.5, 140.5],
      [0, 140, null],
      [4, 140.5, 140.5833],
      [5, 140.5833, 140.6667],
      [0, 141, null],
      [4, 141.5, 142.5],
      [3, 142, null],
      [5, 142.5, 143.5],
      [3, 143, null],
      [2, 143.5, 144.5],
      [3, 144, null],
      [1, 144.5, 145.5],
      [3, 145, null],
      [4, 145.5, 146.5],
      [0, 146, null],
    ],
    141.5,
    145,
    '141.5:5R 142:4L 142.5:6L 143:4R 143.5:3R 144:4L 144.5:2L 145:4R',
  ],
  // 交互 after a double (18727 combo 2245): left 1, right 1, left 2 hold, right 3, then 3 + 6 left / right
  [
    200,
    [
      [1, 756, 756.5],
      [4, 756, 756.5],
      [0, 757, null],
      [3, 757, null],
      [2, 757.5, null],
      [5, 757.5, null],
      [1, 758, 759],
      [4, 758, 759],
      [0, 760, null],
      [3, 760, null],
      [0, 760.5, null],
      [0, 760.75, null],
      [1, 761, 761.5],
      [2, 761.5, null],
      [4, 762, null],
      [3, 762, null],
      [0, 762.5, null],
      [0, 762.75, null],
      [1, 763, null],
      [1, 763.5, null],
      [2, 763.5, null],
      [4, 764, null],
      [5, 764, null],
      [0, 764.5, null],
      [0, 764.75, null],
      [1, 765, 765.5],
      [2, 765.5, null],
      [2, 766, null],
      [5, 766, null],
      [0, 766.5, null],
      [0, 766.75, null],
      [1, 767, null],
      [2, 767.25, null],
      [2, 767.5, null],
      [2, 767.75, null],
      [0, 768, null],
    ],
    764.5,
    766,
    '764.5:1L 764.75:1R 765:2L 765.5:3R 766:3L 766:6R',
  ],
  // Burn combo 476: left elbow 2, right elbow 6 and right hand 5 (not the right forearm across 5 + 6), then left hand 3
  [
    200,
    [
      [4, 126, null],
      [5, 126, null],
      [0, 128, 129],
      [1, 128, 131],
      [3, 128, 131],
      [0, 130, 132],
      [1, 132, 135.5],
      [5, 132, 135.5],
      [4, 132, null],
      [2, 132.5, null],
      [4, 133, null],
      [0, 133.5, null],
      [2, 134, null],
      [0, 134.5, null],
      [4, 135, null],
      [0, 135.5, null],
      [0, 136, 139],
      [4, 136, 139],
      [3, 136, 137],
    ],
    132,
    132.5,
    '132:2LE 132:5R 132:6RE 132.5:3L',
  ],
  // 保护套 with taps on the other side (18727 combo 1064): the left hand follows the 2 guards, the right takes 5 6
  [
    200,
    [
      [3, 379, null],
      [3, 379.5, 380],
      [5, 380, null],
      [2, 380.25, null],
      [3, 380.5, 381],
      [5, 381, null],
      [2, 381.25, null],
      [3, 381.5, 382],
      [5, 382, null],
      [2, 382.25, null],
      [3, 382.5, 383],
      [0, 383, 383.5],
      [1, 383.5, 384],
      [4, 384, null],
      [5, 384.25, null],
      [1, 384.5, 385],
      [4, 385, null],
      [5, 385.25, null],
      [1, 385.5, 386],
      [4, 386, null],
      [5, 386.25, null],
      [1, 386.5, 387],
      [2, 387, 387.5],
    ],
    384.5,
    385.5,
    '384.5:2L 385:5R 385.25:6R 385.5:2L',
  ],
];
for (const [bpm, rows, a, b, want] of cases) {
  assert.equal(play(bpm, rows, a, b), want);
  assert.equal(play(bpm, rows, a, b, { engine: 'own' }), want, 'own engine');
}
// 3D 演出: 正解音 from the editor's 节拍音 settings, and the power curve top right.
const stage = fs.readFileSync(distFile('hands-stage'), 'utf8'),
  labs = fs.readFileSync(path.join(dist, 'app/labs.js'), 'utf8');
assert.ok(
  /answer = null/.test(stage) &&
    /metronome = null/.test(stage) &&
    /c\.player\.start\(null, c\.prefs,/.test(stage) &&
    /c\.player\?\.stop\(\)/.test(stage),
);
assert.ok(/function powerChart/.test(stage) && /powerChart\(t, w\)/.test(stage));
// 6.21.1: the 3D show's 正解音 and 节拍音 come from 设置 › 声音
assert.ok(/answer: \(\) => \{\s*const prefs = soundPrefs\('answerSound'\)/.test(labs));
assert.ok(/metronome: \(\) => \{\s*const prefs = soundPrefs\('beatSound'\)/.test(labs));
// REC 实验室: an optional component (not loaded by the page, marked optional in files.json, asked first).
const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8'),
  manifest = JSON.parse(fs.readFileSync(path.join(dist, 'files.json'), 'utf8')),
  optional = fs.readFileSync(path.join(dist, 'app/optional.js'), 'utf8');
assert.ok(index.includes('js/rec/rec-core.js'), 'rec-core stays (the editor counts REC red boxes)');
for (const f of ['rec-robust', 'rec-continuity', 'rec-video-meta', 'rec-overlay', 'rec-lab', 'rec-worker']) {
  assert.ok(!index.includes(f + '.js'), f + ' is not part of the page');
  assert.ok(manifest.files.find((x) => x.path === 'optional/rec/' + f + '.js')?.optional, f + ' optional');
  assert.ok(!fs.existsSync(path.join(dist, 'js/rec', f + '.js')));
}
assert.ok(/rec: \{\s*name: 'REC 实验室组件'/.test(optional));
assert.ok(/DCOptional\.ensure\('rec'\)/.test(labs));
assert.ok(/self\.DC_REC_BUNDLED/.test(fs.readFileSync(distFile('rec-worker'), 'utf8')));
// 格式转换 wraps long names on phones; 皮肤工坊 groups its buttons and keeps a key on one line.
const pages = fs.readFileSync(path.join(dist, 'css/pages.css'), 'utf8'),
  skinCss = fs.readFileSync(path.join(dist, 'css/skin.css'), 'utf8'),
  skin = fs.readFileSync(distFile('skin'), 'utf8');
assert.ok(/\.convert-tool \{\s*overflow-wrap: anywhere;/.test(pages));
assert.ok(
  /class="skin-toolbar"/.test(skin) &&
    /\.skin-tool-group \{/.test(skinCss) &&
    /data-skin-view=/.test(skin) &&
    /data-kind=/.test(skin),
);
console.log(
  '6.17.13 batch: lock-hand, 交互 orientation, elbow + hand, guard follow, 正解音, power curve, optional REC',
);
