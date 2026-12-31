'use strict';
/* DanceCube Studio for Windows: the site in a window of its own (Electron). Only a shell, like the Android app:
   the code of the site is downloaded from the repository when it is first opened. The code and everything that
   is stored are in the folder `data` next to the exe, so it can be moved or copied as a whole. Written by
   Claude. */
const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, session, shell } = require('electron'),
  fs = require('node:fs'),
  path = require('node:path'),
  { Readable } = require('node:stream'),
  updates = require('./site.js');

const HOME = 'app://studio/',
  RELEASES = `https://github.com/${updates.REPO}/releases`,
  version = app.getVersion(),
  // DC_DATA: another place for the tests
  data = process.env.DC_DATA || path.join(path.dirname(process.execPath), 'data'),
  profile = path.join(data, 'profile'),
  prefsFile = path.join(data, 'client.json');

function writable() {
  try {
    fs.mkdirSync(profile, { recursive: true });
    const probe = path.join(data, '.write-' + process.pid);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
    return true;
  } catch {
    return false;
  }
}
const usable = writable();
if (usable) {
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.setPath('crashDumps', path.join(data, 'crash'));
}
// `standard` and `secure` give the site a fixed origin with storage, workers and the camera.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
app.setAppUserModelId('studio.dancecube.windows');

let prefs = {};
try {
  prefs = JSON.parse(fs.readFileSync(prefsFile, 'utf8')) || {};
} catch {}
function keep(change) {
  Object.assign(prefs, change);
  try {
    fs.writeFileSync(prefsFile + '.new', JSON.stringify(prefs, null, 2));
    fs.renameSync(prefsFile + '.new', prefsFile);
  } catch (e) {
    console.error('client.json', e.message);
  }
}

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  woff2: 'font/woff2',
};
function serve(request) {
  const url = new URL(request.url),
    file = url.host === 'studio' && site.root && updates.fileOf(site.root, url.pathname),
    headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
  if (!file) return new Response('Not found', { status: 404, headers });
  headers['Content-Type'] = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  const size = fs.statSync(file).size,
    range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  let start = 0,
    end = size - 1,
    status = 200;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end)
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + size } });
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = String(size ? end - start + 1 : 0);
  const body =
    size && request.method !== 'HEAD' ? Readable.toWeb(fs.createReadStream(file, { start, end })) : null;
  return new Response(body, { status, headers });
}

/* Downloads go through Chromium, so the system's proxy settings apply. A node that stays silent is left. */
async function get(url, signal, ms = 20000) {
  const answer = await net.fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]),
  });
  if (!answer.ok) throw Error('HTTP ' + answer.status);
  return Buffer.from(await answer.arrayBuffer());
}

let site = null,
  win = null,
  checking = null,
  last = null,
  updating = false,
  gone = '';
const note = (message, type = 'info') =>
  dialog.showMessageBox(win, { type, message, title: 'DanceCube Studio', buttons: ['知道了'], noLink: true });
function tellPage(name, text) {
  if (win && !win.isDestroyed())
    win.webContents
      .executeJavaScript(`window.${name}&&window.${name}(${JSON.stringify(text)})`)
      .catch(() => {});
}
async function check() {
  checking?.abort();
  const job = (checking = new AbortController());
  let answer;
  try {
    answer = await updates.check({
      get,
      signal: job.signal,
      log: (t) => !job.signal.aborted && tellPage('DCUpdateLog', t),
    });
    last = answer;
  } catch (e) {
    answer = { ok: false, error: e.message };
  }
  if (!job.signal.aborted) tellPage('DCUpdateResult', JSON.stringify(answer));
}

/* The start screen (start.html) in the main window, while there is no code yet: downloads the newest one. Its
   buttons are links to app://start/…, taken in will-navigate, so the page needs no bridge. */
let starting = null;
const screen = (name, ...args) =>
  win && !win.isDestroyed()
    ? win.webContents
        .executeJavaScript(`${name}(${args.map((a) => JSON.stringify(a)).join(',')})`)
        .catch(() => {})
    : null;
async function firstRun() {
  if (starting) return;
  const job = (starting = new AbortController());
  try {
    await win.loadFile(path.join(__dirname, 'start.html'));
    screen('begin', version, data);
    const log = (t) => screen('line', t);
    log('查询最新提交…');
    const ref = await updates.head(get, job.signal);
    const done = await site.install({
      ref,
      get,
      signal: job.signal,
      log,
      progress: (n, total, name) => {
        screen('bar', n, total, name);
        if (win && !win.isDestroyed()) win.setProgressBar(n / total);
      },
    });
    console.log('code', done);
    site.tidy();
    if (win && !win.isDestroyed()) win.loadURL(HOME);
  } catch (e) {
    screen('failed', job.signal.aborted ? '已停止' : e.message, job.signal.aborted);
  } finally {
    starting = null;
    if (win && !win.isDestroyed()) win.setProgressBar(-1);
  }
}
const start = { stop: () => starting?.abort(), retry: firstRun, quit: () => win.close() };

/** Replaces the code, in a small window with a bar; the page opens again with the new code. */
async function install(ref, picked) {
  if (updating) return;
  updating = true;
  const job = new AbortController(),
    box = new BrowserWindow({
      parent: win,
      modal: true,
      width: 460,
      height: 230,
      useContentSize: true,
      resizable: false,
      minimizable: false,
      show: false,
      title: '更新代码',
      backgroundColor: '#171226',
      webPreferences: { sandbox: true, contextIsolation: true },
    });
  box.on('closed', () => job.abort());
  const show = (text, part) => {
    if (!box.isDestroyed())
      box.webContents
        .executeJavaScript(
          `document.getElementById('text').textContent=${JSON.stringify(text)};` +
            (part === undefined ? '' : `document.getElementById('bar').value=${Number(part) || 0};`),
        )
        .catch(() => {});
  };
  try {
    await box.loadFile(path.join(__dirname, 'progress.html'));
    box.show();
    // The code never changes under a page that has unsaved work.
    await flush();
    const done = await site.install({
      ref,
      picked,
      get,
      signal: job.signal,
      log: (t) => show(t),
      progress: (n, total, name) =>
        show(`${(n / 1048576).toFixed(2)} / ${(total / 1048576).toFixed(2)} MB\n${name}`, n / total),
    });
    updating = false;
    if (!box.isDestroyed()) box.destroy();
    await flush();
    win.loadURL(HOME);
    console.log('code', done);
  } catch (e) {
    updating = false;
    const stopped = job.signal.aborted;
    if (!box.isDestroyed()) box.destroy();
    note(
      stopped ? '已停止更新，已安装的版本没有改动。' : '更新失败，已安装的版本没有改动。\n\n' + e.message,
      stopped ? 'info' : 'warning',
    );
  }
}
/** Lets the page write what its autosave is holding back. */
const flush = () =>
  Promise.race([
    win.webContents
      .executeJavaScript(`(async()=>{if(typeof flushSave==='function')await flushSave(false)})()`)
      .catch(() => {}),
    new Promise((r) => setTimeout(r, 3000)),
  ]);

function sizeOf(target) {
  let sum = 0;
  try {
    const s = fs.lstatSync(target);
    if (s.isFile()) return s.size;
    if (!s.isDirectory()) return 0;
    for (const name of fs.readdirSync(target)) sum += sizeOf(path.join(target, name));
  } catch {}
  return sum;
}
const CACHES = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'ShaderCache',
  'GrShaderCache',
];
const actions = {
  info: () =>
    JSON.stringify({
      bridge: 1,
      client: 'windows',
      app: version,
      appCode: updates.code(version),
      site: site.version,
      auto: prefs.auto !== false,
    }),
  lastExit() {
    const value = gone;
    gone = '';
    return value;
  },
  setAuto: (on) => keep({ auto: on === true }),
  check: () => void check(),
  cancel: () => checking?.abort(),
  updateSite: () => void (last ? install(last.ref, false) : note('请先检查更新。')),
  installSite(ref) {
    const entry = last?.history.find((r) => r.ref === ref);
    if (!entry) note('找不到这个版本，请重新检查更新。');
    else if (entry.minApp > updates.code(version)) note('这个版本需要更新的 Windows 客户端。');
    else install(entry.ref, true);
  },
  updateApp: () => void shell.openExternal(last?.app ? RELEASES + '/tag/' + last.app.tag : RELEASES),
  storage() {
    const web = sizeOf(profile),
      cache = CACHES.reduce((n, name) => n + sizeOf(path.join(profile, name)), 0),
      code = sizeOf(site.store);
    return JSON.stringify({
      bridge: 1,
      client: 'windows',
      folder: data,
      total: sizeOf(data),
      site: code,
      cache,
      webview: web - cache,
      indexedDB: sizeOf(path.join(profile, 'IndexedDB')),
    });
  },
  clearCache: () => void session.defaultSession.clearCache(),
  openData: () => void shell.openPath(data),
};
ipcMain.on('dc', (event, name, ...args) => {
  // Only the site itself, in the main frame.
  const ours = event.senderFrame && !event.senderFrame.parent && event.senderFrame.url.startsWith(HOME);
  const value = ours && Object.hasOwn(actions, name) ? actions[name](...args) : null;
  event.returnValue = typeof value === 'string' ? value : null;
});

const outside = (url) => {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
};
function open() {
  const b = prefs.window || {};
  win = new BrowserWindow({
    width: b.width || 1360,
    height: b.height || 860,
    ...(Number.isInteger(b.x) && visible(b) ? { x: b.x, y: b.y } : {}),
    minWidth: 380,
    minHeight: 480,
    show: false,
    title: 'DanceCube Studio',
    backgroundColor: '#0e0a18',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // music, previews and games start without a first click, as in the Android client
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  const web = win.webContents;
  web.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(HOME)) openRaw(url);
    else outside(url);
    return { action: 'deny' };
  });
  web.on('will-navigate', (event) => {
    if (event.url.startsWith(HOME)) return;
    event.preventDefault();
    const button = /^app:\/\/start\/(\w+)$/.exec(event.url)?.[1];
    if (!button) outside(event.url);
    else if (web.getURL().startsWith('file:') && Object.hasOwn(start, button)) start[button]();
  });
  web.on('will-prevent-unload', (event) => event.preventDefault());
  web.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown') return;
    const command = key.control && !key.alt && !key.shift;
    if (key.key === 'F11') win.setFullScreen(!win.isFullScreen());
    else if (key.key === 'F12') web.toggleDevTools();
    else if (command && key.key === '0') web.setZoomLevel(0);
    else if (command && (key.key === '=' || key.key === '+'))
      web.setZoomLevel(Math.min(4, web.getZoomLevel() + 0.5));
    else if (command && key.key === '-') web.setZoomLevel(Math.max(-4, web.getZoomLevel() - 0.5));
    else return;
    event.preventDefault();
  });
  let crashes = [];
  web.on('render-process-gone', (event, details) => {
    if (details.reason === 'clean-exit') return;
    const now = Date.now();
    crashes = [...crashes.filter((t) => now - t < 60000), now];
    gone = (details.reason === 'oom' || details.reason === 'memory-eviction' ? 'memory:' : 'crash:') + now;
    if (crashes.length < 3 && site.root) win.loadURL(HOME);
    else note('页面连续崩溃（' + details.reason + '），请重新打开应用。', 'error');
  });
  let closing = false;
  win.on('close', (event) => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    keep({ window: { ...win.getNormalBounds(), maximized: win.isMaximized() } });
    flush().then(() => {
      session.defaultSession.flushStorageData();
      win.close();
    });
  });
  win.on('closed', () => {
    win = null;
    starting?.abort();
  });
  if (site.root) win.loadURL(HOME);
  else firstRun();
}
/** Whether a kept window position is still on one of the screens. */
function visible(b) {
  const { screen } = require('electron');
  return screen
    .getAllDisplays()
    .some(
      ({ workArea: a }) =>
        b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 40,
    );
}
/** A document of the site (Markdown source, …) in a plain window without the bridges. */
function openRaw(url) {
  const raw = new BrowserWindow({
    width: 900,
    height: 760,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  raw.webContents.setWindowOpenHandler((e) => (outside(e.url), { action: 'deny' }));
  raw.webContents.on('will-navigate', (event) => (event.preventDefault(), outside(event.url)));
  raw.loadURL(url);
}

if (!usable) {
  app.whenReady().then(() => {
    dialog.showErrorBox(
      'DanceCube Studio 无法写入数据',
      `歌曲、谱面和设置保存在程序所在的文件夹里，但这里不能写入：\n${data}\n\n请先完整解压，再把整个文件夹放到可以写入的位置（例如 D 盘或“文档”），不要放在 Program Files 里。`,
    );
    app.quit();
  });
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    site = new updates.Site({ data, app: version, spare: path.join(process.resourcesPath, 'site') });
    site.tidy();
    protocol.handle('app', serve);
    const ALLOWED = [
        'media',
        'fullscreen',
        'clipboard-read',
        'clipboard-sanitized-write',
        'fileSystem',
        'persistent-storage',
      ],
      ours = (url) => String(url || '').startsWith('app://studio');
    session.defaultSession.setPermissionRequestHandler((web, name, done, details) =>
      done(ALLOWED.includes(name) && ours(details.requestingUrl)),
    );
    session.defaultSession.setPermissionCheckHandler(
      (web, name, origin) => ALLOWED.includes(name) && ours(origin),
    );
    open();
  });
}
