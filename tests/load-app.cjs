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
  for (const file of files) if (!app.includes(file)) window.eval(read(file));
  window.eval(app.map(read).join('\n') + extra);
  // 6.10.0: the editor opens in 浏览模式. Tests write notes, so they start in 编辑模式 unless they ask
  // for the real start.
  if (!window.DC_TEST_BROWSE && !process.env.DC_TEST_BROWSE)
    window.document.getElementById('editModeBtn')?.click();
};
