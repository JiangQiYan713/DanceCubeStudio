// 手序正解用例 (hands-cases/cases.json): every confirmed case must still give the player's answer.
const assert = require('node:assert/strict');
const { run, load } = require('../tools/hands-cases.cjs');
(async () => {
  const { cases } = load();
  assert.ok(cases.length >= 40, 'cases recorded');
  for (const c of cases) {
    assert.ok(c.id && c.chart && c.show && c.answer && c.say && c.from, 'complete: ' + c.id);
    assert.ok(c.chart.startsWith('builtin:') || c.notes, 'has its notes: ' + c.id);
  }
  const lines = [],
    { results, failed } = await run({ log: (l) => lines.push(l) });
  assert.equal(results.length, cases.length);
  assert.deepEqual(
    failed.map((r) => r.c.id + ' ' + r.off.map((x) => x.at + ' ' + x.want + '→' + x.got).join(' ')),
    [],
    lines.join('\n'),
  );
  console.log('hands cases: ' + lines.at(-1).trim());
})();
