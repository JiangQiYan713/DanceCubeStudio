'use strict';
/* Puts the Windows client together, on any system (nothing is compiled):
     node tools/desktop-build.cjs <electron-vX.Y.Z-win32-x64.zip> [output folder]
   The Electron ZIP comes from https://github.com/electron/electron/releases (check it with SHASUMS256.txt).
   Needs `unzip`, `zip` and the npm package resedit (NODE_PATH works), which writes the icon and version into
   the exe. Result: release/DanceCube-Studio-Windows-X.Y.Z.zip with one folder to extract anywhere. */
const fs = require('node:fs'),
  path = require('node:path'),
  { pathToFileURL } = require('node:url'),
  { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'),
  electron = process.argv[2] && path.resolve(process.argv[2]),
  out = path.resolve(process.argv[3] || path.join(root, 'release')),
  version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(),
  NAME = 'DanceCube Studio';
if (process.argv[2] === '--resources') {
  // only the client's files, into the resources folder of an unpacked Electron: for trying it on Linux
  resources(path.resolve(process.argv[3]));
  process.exit(0);
}
if (!/^electron-v[\d.]+-win32-x64\.zip$/.test(path.basename(electron || ''))) {
  console.error('usage: node tools/desktop-build.cjs <electron-vX.Y.Z-win32-x64.zip> [output folder]');
  process.exit(1);
}
/** The client's own files and the site, into a resources folder. */
function resources(folder) {
  const app = path.join(folder, 'app');
  fs.rmSync(path.join(folder, 'default_app.asar'), { force: true });
  fs.mkdirSync(app, { recursive: true });
  for (const name of ['main.js', 'preload.js', 'site.js', 'progress.html'])
    fs.copyFileSync(path.join(root, 'desktop', name), path.join(app, name));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'desktop/package.json'), 'utf8'));
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ ...pkg, version }, null, 2));
  fs.cpSync(path.join(root, 'dist'), path.join(folder, 'site'), {
    recursive: true,
    filter: (from) => path.relative(path.join(root, 'dist'), from) !== 'downloads',
  });
}
(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist/files.json'), 'utf8'));
  if (manifest.version !== version)
    throw Error('dist/files.json is out of step: run node tools/manifest.cjs');
  fs.mkdirSync(out, { recursive: true });
  const work = fs.mkdtempSync(path.join(out, 'desktop-')),
    folder = path.join(work, NAME),
    zip = path.join(out, `DanceCube-Studio-Windows-${version}.zip`);
  try {
    execFileSync('unzip', ['-q', electron, '-d', folder]);
    resources(path.join(folder, 'resources'));
    // Chromium's own words: Chinese and English are enough.
    for (const name of fs.readdirSync(path.join(folder, 'locales')))
      if (!['zh-CN.pak', 'zh-TW.pak', 'en-US.pak'].includes(name))
        fs.rmSync(path.join(folder, 'locales', name));
    const { NtExecutable, NtExecutableResource, Resource, Data } = await import(
        pathToFileURL(require.resolve('resedit')).href
      ),
      exe = NtExecutable.from(fs.readFileSync(path.join(folder, 'electron.exe'))),
      res = NtExecutableResource.from(exe),
      icons = Data.IconFile.from(fs.readFileSync(path.join(root, 'desktop/icon.ico'))),
      group = Resource.IconGroupEntry.fromEntries(res.entries)[0],
      info = Resource.VersionInfo.fromEntries(res.entries)[0],
      [a, b, c] = version.split('.').map(Number),
      lang = info.getAllLanguagesForStringValues()[0];
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      group.id,
      group.lang,
      icons.icons.map((i) => i.data),
    );
    info.setFileVersion(a, b, c, 0, lang.lang);
    info.setProductVersion(a, b, c, 0, lang.lang);
    info.setStringValues(lang, {
      ProductName: NAME,
      FileDescription: NAME,
      CompanyName: NAME,
      InternalName: NAME,
      OriginalFilename: NAME + '.exe',
      LegalCopyright: 'DanceCube Studio · Electron (MIT) · Chromium (BSD)',
    });
    info.outputToResourceEntries(res.entries);
    res.outputResource(exe);
    fs.writeFileSync(path.join(folder, NAME + '.exe'), Buffer.from(exe.generate()));
    fs.rmSync(path.join(folder, 'electron.exe'));
    // BOM and CRLF: Notepad on Windows 10 then reads it correctly.
    fs.writeFileSync(
      path.join(folder, '使用说明.txt'),
      '\ufeff' + fs.readFileSync(path.join(root, 'desktop/README.txt'), 'utf8').replace(/\r?\n/g, '\r\n'),
    );
    fs.rmSync(zip, { force: true });
    execFileSync('zip', ['-qr', '-9', zip, NAME], { cwd: work });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(zip, (fs.statSync(zip).size / 1048576).toFixed(1) + ' MB');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
