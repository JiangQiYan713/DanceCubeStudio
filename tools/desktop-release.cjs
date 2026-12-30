'use strict';
/* Tells the installed Windows clients about a new client:
     node tools/desktop-release.cjs [--pre] <release tag> <DanceCube-Studio-Windows-X.Y.Z.zip>
   Run tools/android-release.cjs for the version first (it writes the entry of android/history.json, the list
   of all versions); this adds `desktop` to that entry and, unless it is a prerelease, writes
   desktop/release.json. Upload the ZIP to the GitHub release, then commit both files and push.
   minApp in the entry: set by hand to this client's number when the code needs the new client. */
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const file = (name) => path.join(__dirname, '..', name),
  pre = process.argv[2] === '--pre',
  [tag, zip] = process.argv.slice(pre ? 3 : 2),
  version = /-(\d+\.\d+\.\d+)\.zip$/.exec(zip || '')?.[1];
if (!/^v\d{1,4}\.\d{1,4}\.\d{1,4}(?:-android)?$/.test(tag || '') || !version) {
  console.error(
    'usage: node tools/desktop-release.cjs [--pre] <release tag> <DanceCube-Studio-Windows-X.Y.Z.zip>',
  );
  process.exit(1);
}
const data = fs.readFileSync(zip),
  history = JSON.parse(fs.readFileSync(file('android/history.json'), 'utf8')),
  entry = history.releases.find((r) => r.version === version),
  release = {
    version,
    tag,
    file: path.basename(zip),
    size: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
if (!entry) throw Error('android/history.json has no entry for ' + version);
entry.desktop = release;
fs.writeFileSync(file('android/history.json'), JSON.stringify(history, null, 2) + '\n');
if (!pre) fs.writeFileSync(file('desktop/release.json'), JSON.stringify(release, null, 2) + '\n');
console.log(release);
