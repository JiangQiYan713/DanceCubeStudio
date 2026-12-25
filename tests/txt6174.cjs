// 6.17.4: official TXT files stack fake notes on one lane ("44-203-203" in 5867's easiest chart).
const distFile = require('./dist-file.cjs');
const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const ctx = { console, Math, Map, Set, Object, Array, Number, String, JSON, Date };
vm.createContext(ctx);
ctx.globalThis = ctx;
vm.runInContext(fs.readFileSync(distFile('core'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(distFile('formats'), 'utf8'), ctx);
const F = ctx.DCFormats;
const notes = F.parseTXT('1-1\n44-203-203\n66-252.25-252.25\n2-253');
assert.equal(notes.length, 6);
assert.equal(notes.filter((n) => n.lane === 3 && n.relative === 203 && n.relativeEnd === 203).length, 2);
// Two real notes on one lane in one row stay an error.
assert.throws(() => F.parseTXT('1-1\n44-3'), /第 2 行轨道重复/);
assert.throws(() => F.parseTXT('44-3-4'), /轨道重复/);
// And the chart round-trips.
const ch = F.fromTXT('1-0\n44-4-4\n2-8', '', { bpm: 120, startTime: 0 });
assert.equal(ch.notes.length, 4);
assert.equal(F.parseTXT(F.toTXT(ch).normal).length, 4);
console.log('txt6174 ok');
