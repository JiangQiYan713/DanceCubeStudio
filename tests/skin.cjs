const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const ctx = {
  console,
  TextEncoder,
  TextDecoder,
  Blob,
  Map,
  createImageBitmap: async () => ({ width: 60, height: 60 }),
  crypto: require('node:crypto').webcrypto,
};
ctx.window = ctx;
vm.createContext(ctx);
for (const name of ['core', 'mui', 'skin']) vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), ctx);
const mui = fs.readFileSync(path.join(__dirname, '../dist/assets/skin/script-key-6K.mui'));
const textures = [
  'guangbiaoa.png',
  'guangbiaob.png',
  'guangbiaoc.png',
  'changtiao.png',
  'COMBO.png',
  ...Array.from({ length: 10 }, (_, i) => `combo-${i}.png`),
];
(async () => {
  const skin = await ctx.DCSkin.create([
    { name: 'script-key-6K.mui', data: mui },
    ...textures.map((name) => ({ name, data: new Uint8Array([1]) })),
  ]);
  const plain = (a) => JSON.parse(JSON.stringify(a));
  assert.deepEqual(plain(skin.position('note-1', [0, 0], 'pos2')), [-140.5, -247.5]);
  assert.deepEqual(plain(skin.position('note-4', [0, 0], 'pos2')), [142.5, -247.5]);
  assert.deepEqual(plain(skin.position('note-3', [0, 0], 'pos2')), [-140.5, 247.5]);
  assert.deepEqual(plain(skin.position('note-6', [0, 0], 'pos2')), [142.5, 247.5]);
  skin.script['_cycle'] = { pos: '_cycle 0,0' };
  assert(skin.position('_cycle', [1, 2]).every(Number.isFinite), 'cyclic position references terminate');
  assert.equal(skin.animationFrame('HitFX/0-31', 400), 'HitFX-31.png');
  skin.script['note-[A-F]'] = { tex: 'inner-single.png', size: '60,60', pos2: '50%,50%+100' };
  skin.script['inner-note-A'] = { tex4: 'inner-multi.png' };
  assert.equal(skin.innerConfig('note', 'A').tex, 'inner-single.png');
  assert.equal(skin.innerConfig('note', 'A').tex4, 'inner-multi.png');
  assert.deepEqual(plain(skin.innerPosition('note', 'A', [0, 0], 'pos2')), [0, -100]);
  assert(skin.hasFrame('guangbiaoa.png'));
  assert(!skin.hasFrame('absent.png'));
  const calls = [];
  skin.draw = (...args) => {
    calls.push(args);
    return true;
  };
  skin.drawHold({}, 'changtiao.png', 0, 0, 0, 120, 40);
  assert.equal(calls[0][4], 40, 'long body uses original texture width across rails');
  assert.equal(calls[0][5], 120, 'texture height follows hold length');
  assert.equal(calls[0][6], 0, 'vertical hold retains original texture orientation');
  calls.length = 0;
  skin.drawNumber({}, '127', 20, 30, 1);
  assert.deepEqual(
    calls.map((c) => c[1]),
    ['combo-1.png', 'combo-2.png', 'combo-7.png'],
    'Combo uses configured combo frames, never num glyphs',
  );
  console.log(
    'PASS real UIS note→press→hit coordinates, cycle guard, frame ranges, original hold orientation and combo font source',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
