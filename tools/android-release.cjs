'use strict';
/* Announces a published APK to the installed apps:
     node tools/android-release.cjs <release tag> <file.apk>
   Upload the APK to the GitHub release first, then run this, commit android/release.json and push. The app
   accepts only the file with this size and hash, whichever node delivers it. */
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const [tag, apk] = process.argv.slice(2),
  root = path.join(__dirname, '..'),
  name = path.basename(apk || ''),
  version = /-(\d+\.\d+\.\d+)\.apk$/.exec(name)?.[1];
if (!/^[\w.-]+$/.test(tag || '') || !/^[\w.-]+$/.test(name) || !version) {
  console.error('usage: node tools/android-release.cjs <release tag> <name-X.Y.Z.apk>');
  process.exit(1);
}
const data = fs.readFileSync(apk),
  [major, minor, patch] = version.split('.').map(Number),
  release = {
    version,
    versionCode: major * 10000 + minor * 100 + patch,
    file: tag + '/' + name,
    size: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
fs.writeFileSync(path.join(root, 'android/release.json'), JSON.stringify(release, null, 2) + '\n');
console.log(release);
