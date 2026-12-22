'use strict';
/* Announces a version to the installed apps.

   A version that changes the app itself (anything under android/):
     node tools/android-release.cjs <release tag> <file-X.Y.Z.apk>
   Upload the APK to the GitHub release first. This writes android/release.json (the app accepts only the
   file with this size and hash, whichever node delivers it) and adds the version to android/history.json
   with minApp = this app, so the apps update themselves before they take the new code.

   A version that only changes the code (dist/ and the rest): no APK and no new app release.
     node tools/android-release.cjs --code <tag>
   Push the tag first (git tag v6.9.0 && git push origin v6.9.0). The apps pull the code from GitHub; the
   version keeps the app and minApp of the version before it.

   A prerelease: add --pre in front (node tools/android-release.cjs --pre <tag> <apk>, or --pre --code <tag>)
   and create the GitHub release with --prerelease. release.json is left alone, and the entry is marked
   "prerelease": the automatic checks of the apps skip it; checking by hand still offers its code and app.
   Running the tool again without --pre for the same version makes it the stable release.

   Then commit android/release.json and android/history.json and push. history.json lists every version that
   the update page of the web settings can install again (6.8.0). */
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const root = path.join(__dirname, '..'),
  file = (name) => path.join(root, name),
  pre = process.argv[2] === '--pre',
  args = process.argv.slice(pre ? 3 : 2),
  code = args[0] === '--code',
  tag = code ? args[1] : args[0],
  apk = code ? null : args[1],
  version = fs.readFileSync(file('VERSION'), 'utf8').trim();
const usage = () => {
  console.error(
    'usage: node tools/android-release.cjs [--pre] <release tag> <name-X.Y.Z.apk>\n       node tools/android-release.cjs [--pre] --code <tag>',
  );
  process.exit(1);
};
if (!/^v\d{1,4}\.\d{1,4}\.\d{1,4}(?:-android)?$/.test(tag || '')) usage();
const historyFile = file('android/history.json'),
  history = fs.existsSync(historyFile)
    ? JSON.parse(fs.readFileSync(historyFile, 'utf8'))
    : { format: 1, releases: [] },
  previous = history.releases.find((r) => r.version !== version);
let entry;
if (code) {
  if (!previous) throw Error('history.json has no earlier version to take the app from');
  entry = {
    version,
    date: new Date().toISOString(),
    ref: tag,
    client: false,
    minApp: previous.minApp,
    app: previous.app,
  };
} else {
  const name = path.basename(apk || ''),
    apkVersion = /-(\d+\.\d+\.\d+)\.apk$/.exec(name)?.[1];
  if (!/^[\w.-]+$/.test(name) || !apkVersion) usage();
  const data = fs.readFileSync(apk),
    [major, minor, patch] = apkVersion.split('.').map(Number),
    release = {
      version: apkVersion,
      versionCode: major * 10000 + minor * 100 + patch,
      file: tag + '/' + name,
      size: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  // A prerelease app is only in the history: release.json is what the automatic checks offer.
  if (!pre) fs.writeFileSync(file('android/release.json'), JSON.stringify(release, null, 2) + '\n');
  entry = {
    version,
    date: new Date().toISOString(),
    ref: tag,
    client: true,
    minApp: release.versionCode,
    app: {
      version: release.version,
      code: release.versionCode,
      file: release.file,
      size: release.size,
      sha256: release.sha256,
    },
  };
}
if (pre) entry.prerelease = true;
history.releases = [entry, ...history.releases.filter((r) => r.version !== version)];
fs.writeFileSync(historyFile, JSON.stringify(history, null, 2) + '\n');
console.log(entry);
