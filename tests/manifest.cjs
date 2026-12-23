'use strict';
/* dist/files.json lists every file of the site as it is now (6.12.0 integrity check). */
const { execFileSync } = require('node:child_process'),
  path = require('node:path');
try {
  execFileSync(process.execPath, [path.join(__dirname, '../tools/manifest.cjs'), '--check'], {
    stdio: 'pipe',
  });
  console.log('PASS files.json matches the site.');
} catch (e) {
  console.error(String(e.stderr || e.message));
  process.exit(1);
}
