'use strict';
/*
 * The VERSION file in the repository root is the only place where the version is decided.
 *   node tools/version.cjs            write VERSION into every file that repeats it
 *   node tools/version.cjs 6.3.0      set a new version first
 *   node tools/version.cjs --check    only report files that are out of step
 * Android (build.gradle), the Windows installer (setup.nsi, *.ps1) read VERSION by themselves.
 */
const fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '..'),
  file = (name) => path.join(root, name),
  read = (name) => fs.readFileSync(file(name), 'utf8'),
  FORMAT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const argument = process.argv[2],
  check = argument === '--check';
if (argument && !check) {
  if (!FORMAT.test(argument)) throw Error('Not a version: ' + argument);
  fs.writeFileSync(file('VERSION'), argument + '\n');
}
const version = read('VERSION').trim();
if (!FORMAT.test(version)) throw Error('VERSION does not contain a version: ' + version);

const scripts = (folder) =>
    fs
      .readdirSync(file(folder))
      .filter((name) => name.endsWith('.js'))
      .map((name) => folder + '/' + name),
  // Every ?v= after a file name: browsers then load the files of one release together.
  tags = (text) => text.replace(/(\.(?:js|css))\?v=[0-9A-Za-z.-]+/g, `$1?v=${version}`),
  changes = {
    'package.json': (text) => text.replace(/("version": ")[^"]+/, `$1${version}`),
    'dist/index.html': (text) => tags(text).replace(/(<span class="version"[^>]*>)[^<]*/g, `$1${version}`),
  };
const modules = [
  ...fs.readdirSync(file('dist/js')).map((name) => scripts('dist/js/' + name)),
  // 6.17.13: optional components carry ?v= too (REC's worker and its imports).
  ...fs.readdirSync(file('dist/optional')).map((name) => scripts('dist/optional/' + name)),
];
for (const name of [...scripts('dist'), ...scripts('dist/app'), ...modules.flat()]) changes[name] = tags;

let stale = 0;
for (const [name, change] of Object.entries(changes)) {
  const before = read(name),
    after = change(before);
  if (before === after) continue;
  stale++;
  console.log((check ? 'out of step: ' : 'updated: ') + name);
  if (!check) fs.writeFileSync(file(name), after);
}
console.log(`version ${version}` + (stale ? '' : ', everything in step'));
if (check && stale) process.exitCode = 1;
