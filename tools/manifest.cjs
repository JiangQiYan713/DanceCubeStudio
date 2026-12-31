'use strict';
/*
 * dist/files.json: every file of the website with its size and SHA-256, for the integrity check that the
 * page runs after each update (6.12.0, dist/app/integrity.js). Run after every change under dist/:
 *   node tools/manifest.cjs            write dist/files.json
 *   node tools/manifest.cjs --check    only report whether it is up to date (tests/manifest.cjs)
 * Left out: dist/downloads/ (installers, not part of the site the app downloads) and files.json itself.
 * 6.15.0: files under dist/optional/ are marked optional: the Android app does not download them with an
 * update and the integrity check skips them; the page fetches them when first used (dist/app/optional.js).
 */
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'),
  dist = path.join(root, 'dist'),
  target = path.join(dist, 'files.json'),
  version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
function walk(dir, out = []) {
  for (const entry of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = path.join(dir, entry.name),
      rel = path.relative(dist, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (rel !== 'downloads') walk(full, out);
    } else if (entry.isFile() && rel !== 'files.json') out.push(rel);
  }
  return out;
}
// 6.18.7: the 玩法分析 component stays in js/chart/ (the tests and tools/hands-cases.cjs read it there) but is
// optional too: app/optional.js, part 'hands'.
const OPTIONAL = [
  'js/chart/fenglv-hands.js',
  'js/chart/hands-config.js',
  'js/chart/hands-patterns.js',
  'js/chart/hands.js',
  'js/chart/hands-worker.js',
  'js/chart/hands-stage.js',
  'js/chart/hands-video.js',
  'js/chart/hands-view.js',
];
function build() {
  const files = walk(dist).map((rel) => {
    const data = fs.readFileSync(path.join(dist, rel));
    return {
      path: rel,
      size: data.length,
      sha256: crypto.createHash('sha256').update(data).digest('hex'),
      ...(rel.startsWith('optional/') || OPTIONAL.includes(rel) ? { optional: true } : {}),
    };
  });
  return JSON.stringify({ format: 'dc-files-1', version, files }, null, 1) + '\n';
}
const text = build();
if (process.argv[2] === '--check') {
  const now = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (now !== text) {
    console.error('dist/files.json is out of date: run node tools/manifest.cjs');
    process.exit(1);
  }
  console.log('files.json up to date (' + JSON.parse(text).files.length + ' files)');
} else {
  fs.writeFileSync(target, text);
  console.log('wrote dist/files.json (' + JSON.parse(text).files.length + ' files)');
}
