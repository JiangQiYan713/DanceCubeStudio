'use strict';
/* Loads every script listed in index.html into a JSDOM window, in order.
   dist/app/*.js and dist/app.js are plain scripts that share top-level names in a browser. A strict-mode
   eval would keep those names to itself, so these files are joined into one eval. */
const fs = require('node:fs'),
  path = require('node:path');
module.exports = function loadApp(window, root, extra = '') {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'),
    read = (file) => fs.readFileSync(path.join(root, file), 'utf8'),
    files = [...html.matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]),
    app = files.filter((file) => file.startsWith('app/') || file === 'app.js');
  // 6.11.1: analysing on opening a song is off by default. Most tests use the analysis, so they turn it
  // on unless they ask for the real default (DC_TEST_NO_AUTO_ANALYSIS).
  if (!window.DC_TEST_NO_AUTO_ANALYSIS && !process.env.DC_TEST_NO_AUTO_ANALYSIS)
    try {
      if (window.localStorage.getItem('dc-studio-auto-analysis') === null)
        window.localStorage.setItem('dc-studio-auto-analysis', '1');
    } catch {}
  // 6.12.0: saving waits 60 s by default and the site is read back once per version. Tests save at once
  // and skip the read-back unless they ask (DC_TEST_AUTOSAVE, DC_TEST_INTEGRITY).
  try {
    if (!process.env.DC_TEST_AUTOSAVE && window.localStorage.getItem('dc-studio-autosave-seconds') === null)
      window.localStorage.setItem('dc-studio-autosave-seconds', '0');
    if (!process.env.DC_TEST_INTEGRITY && window.localStorage.getItem('dc-studio-verified') === null) {
      const version = /<span class="version">([^<]+)</.exec(html)?.[1];
      window.localStorage.setItem('dc-studio-verified', version + (window.DCUpdate ? ':android' : ':web'));
    }
  } catch {}
  // 6.13.0: the app starts on 主页 with no song loaded. Tests of the editor start in it, with its song
  // read, unless they ask for the real start (DC_TEST_HOME).
  if (!window.DC_TEST_HOME && !process.env.DC_TEST_HOME && window.DC_START_PAGE === undefined)
    window.DC_START_PAGE = 'editor';
  // 6.14.0: the editor asks for the 制谱须知 first. Tests have agreed unless they ask (DC_TEST_CONSENT).
  if (!window.DC_TEST_CONSENT && !process.env.DC_TEST_CONSENT)
    try {
      if (window.localStorage.getItem('dc-studio-chart-consent') === null)
        window.localStorage.setItem(
          'dc-studio-chart-consent',
          JSON.stringify({ v: 1, agreed: true, upload: false, at: 0 }),
        );
    } catch {}
  // 6.17.0: a new built-in song is added once at start. Tests have seen them all unless they ask (DC_TEST_BUILTIN).
  if (!window.DC_TEST_BUILTIN && !process.env.DC_TEST_BUILTIN)
    try {
      if (window.localStorage.getItem('dc-studio-builtin') === null)
        window.localStorage.setItem('dc-studio-builtin', '*');
    } catch {}
  for (const file of files) if (!app.includes(file)) window.eval(read(file));
  // 6.15.0: the charting engine is an optional component fetched when first used. Tests have it unless
  // they test the download (DC_TEST_OPTIONAL).
  if (!window.DC_TEST_OPTIONAL && !process.env.DC_TEST_OPTIONAL)
    for (const f of [
      'optional/autochart/charting.js',
      // 6.17.13: REC 实验室 too
      'optional/rec/rec-robust.js',
      'optional/rec/rec-continuity.js',
      'optional/rec/rec-video-meta.js',
      'optional/rec/rec-overlay.js',
      'optional/rec/rec-lab.js',
    ])
      window.eval(read(f));
  window.eval(app.map(read).join('\n') + extra);
  // 6.10.0: the editor opens in 浏览模式. Tests write notes, so they start in 编辑模式 unless they ask
  // for the real start.
  if (!window.DC_TEST_BROWSE && !process.env.DC_TEST_BROWSE)
    window.document.getElementById('editModeBtn')?.click();
};
