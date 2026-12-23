'use strict';
/* 6.12.0 代码完整性: the first start of a version reads every file back and compares it with files.json; a
   changed file is reported and the page still opens; a version that passed is not read again. */
process.env.DC_TEST_INTEGRITY = '1';
const assert = require('node:assert/strict');
const { w, doc, until, requests } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const step = doc.querySelector('#bootSteps [data-step="code"]');
    assert.match(step.className, /\bok\b/, step.textContent);
    assert.match(step.textContent, /个文件全部一致/);
    assert(requests.some((r) => r.endsWith('files.json')));
    assert(requests.some((r) => r.includes('js/core/core.js')));
    assert.equal(w.localStorage.getItem('dc-studio-verified'), w.DCIntegrity.mark());
    // Passed once: not read again.
    const count = requests.length;
    assert.equal((await w.DCIntegrity.check()).state, 'same');
    assert.equal(requests.length, count);
    // A changed file.
    const fetch = w.fetch;
    w.fetch = async (input, options) => {
      const answer = await fetch(input, options);
      if (String(input).endsWith('app/pages.js')) return new w.Response('changed');
      return answer;
    };
    const result = await w.DCIntegrity.check(() => {}, { force: true });
    assert.equal(result.state, 'bad');
    assert.equal(JSON.stringify(result.bad.map((b) => b.path)), JSON.stringify(['app/pages.js']));
    w.fetch = fetch;
    console.log(
      'PASS integrity: every file read back after an update, a changed file reported, then skipped.',
    );
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
