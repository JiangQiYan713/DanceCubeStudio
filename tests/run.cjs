'use strict';
/*
 * Runs every tests/*.cjs in its own process, a few at a time.
 *   node tests/run.cjs            all tests
 *   node tests/run.cjs play ui    only files whose name contains one of the words
 * Third-party test packages are looked up in ./node_modules, or in DC_TEST_MODULES.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const modules = path.resolve(process.env.DC_TEST_MODULES || path.join(root, 'node_modules'));
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'dancecube-tests-'));
const words = process.argv.slice(2);
const files = fs
  .readdirSync(__dirname)
  .filter(
    (name) =>
      name.endsWith('.cjs') &&
      !['run.cjs', 'setup.cjs', 'load-app.cjs', 'app-harness.cjs', 'dist-file.cjs'].includes(name),
  )
  .filter((name) => !words.length || words.some((word) => name.includes(word)));
const env = {
  ...process.env,
  NODE_PATH: [modules, process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
  CODEX_PRIMARY_RUNTIME_NODE_MODULES: process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES || modules,
  DC_TEST_OUTPUT: output,
};
const LIMIT = 180000;
const SKIP = 77;

function run(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(
      process.execPath,
      ['--require', path.join(__dirname, 'setup.cjs'), path.join(__dirname, name)],
      { cwd: root, env },
    );
    let text = '';
    const collect = (data) => (text = (text + data).slice(-6000));
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      text += '\nTimed out';
      child.kill('SIGKILL');
    }, LIMIT);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ name, code, text, ms: Date.now() - started });
    });
  });
}

(async () => {
  // Long tests first, so they never run alone at the end.
  const LONG = ['rec50-vision.cjs', 'core.cjs', 'app34.cjs', 'app382.cjs'];
  const queue = [...files].sort((a, b) => LONG.includes(b) - LONG.includes(a));
  const results = [];
  const workers = Math.max(1, Math.min(4, os.cpus().length - 1));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (queue.length) {
        const result = await run(queue.shift());
        results.push(result);
        const state = result.code === 0 ? 'PASS' : result.code === SKIP ? 'SKIP' : 'FAIL';
        console.log(`${state} ${result.name} (${(result.ms / 1000).toFixed(1)}s)`);
      }
    }),
  );
  const failed = results.filter((r) => r.code !== 0 && r.code !== SKIP);
  const skipped = results.filter((r) => r.code === SKIP);
  for (const r of skipped) console.log(`\n--- skipped ${r.name}\n${r.text.trim()}`);
  for (const r of failed) console.log(`\n--- ${r.name}\n${r.text.trim().slice(-1800)}`);
  fs.rmSync(output, { recursive: true, force: true });
  console.log(
    `\n${results.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped`,
  );
  process.exitCode = failed.length ? 1 : 0;
})();
