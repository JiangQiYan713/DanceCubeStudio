'use strict';
/* The website inside the Windows client: which copy is shown, and how newer code is fetched. Plain Node (no
   Electron), so tests/desktop.cjs runs it as it is.

   Two places hold the site: the copy shipped in the client (resources/site, never written) and copies
   downloaded later (data/code/<folder>). data/code.json names the one in use, so an update is a single small
   write at the very end: stopping, a lost connection or a full disk leaves the old code working. */
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');

const REPO = 'JiangQiYan713/DanceCubeStudio',
  RAW = `https://raw.githubusercontent.com/${REPO}/{ref}/{path}`,
  TAG = /^v\d{1,4}\.\d{1,4}\.\d{1,4}(?:-android)?$/,
  SHA = /^[0-9a-f]{40}$/,
  HASH = /^[0-9a-f]{64}$/,
  /* Answer for GitHub themselves: what they say about the list of files is taken as it is. */
  TRUSTED = [
    RAW,
    `https://cdn.jsdelivr.net/gh/${REPO}@{ref}/{path}`,
    `https://fastly.jsdelivr.net/gh/${REPO}@{ref}/{path}`,
    `https://gcore.jsdelivr.net/gh/${REPO}@{ref}/{path}`,
  ],
  /* Proxies run by others: good for files with a known hash; for the list two of them must agree. */
  PROXIES = [
    'https://gh-proxy.com/',
    'https://gh.monlor.com/',
    'https://ghproxy.imciel.com/',
    'https://fastgit.cc/',
  ];

const parts = (v) => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? m.slice(1).map(Number) : null;
};
/** > 0 when a is newer; a string that is not a version counts as older than any version. */
function compare(a, b) {
  const x = parts(a),
    y = parts(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
const code = (v) => {
  const p = parts(v);
  return p ? p[0] * 10000 + p[1] * 100 + p[2] : 0;
};
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const fill = (node, ref, name) =>
  node.replace('{ref}', ref).replace('{path}', name.split('/').map(encodeURIComponent).join('/'));

/** A path from files.json that stays inside the site on Windows too. */
function safeName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length < 300 &&
    !/[\\:*?"<>|\x00-\x1f]/.test(name) &&
    name.split('/').every((p) => p && p !== '.' && p !== '..' && !/[. ]$/.test(p))
  );
}
/** The file of a request path, or null when it is outside the site or missing. */
function fileOf(root, pathname) {
  let name;
  try {
    name = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
  } catch {
    return null;
  }
  if (!safeName(name)) return null;
  const file = path.join(root, ...name.split('/'));
  try {
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function manifest(text) {
  const m = JSON.parse(text);
  if (m?.format !== 'dc-files-1' || !parts(m.version) || !Array.isArray(m.files) || !m.files.length)
    throw Error('文件清单格式不正确');
  let size = 0;
  for (const f of m.files) {
    if (!safeName(f?.path) || !HASH.test(f.sha256 || '') || !Number.isInteger(f.size) || f.size < 0)
      throw Error('文件清单内容不正确');
    size += f.size;
  }
  if (size > 512 * 1048576 || !m.files.some((f) => f.path === 'index.html'))
    throw Error('文件清单内容不正确');
  return m;
}
function versionOf(root) {
  try {
    return manifest(fs.readFileSync(path.join(root, 'files.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

class Site {
  /** bundled: the shipped copy; data: the data folder; app: this client's version. */
  constructor({ bundled, data, app }) {
    Object.assign(this, { bundled, app });
    this.store = path.join(data, 'code');
    this.pointer = path.join(data, 'code.json');
    this.root = bundled;
    this.choose();
  }
  /** Downloaded code is used while it is newer than the shipped one, or was picked by hand (a rollback) in
      this same client; a newer client brings its own newer code. */
  choose() {
    this.root = this.bundled;
    try {
      const p = JSON.parse(fs.readFileSync(this.pointer, 'utf8'));
      if (!/^[\w.-]+$/.test(p.folder) || /^\.+$/.test(p.folder)) return;
      const root = path.join(this.store, p.folder),
        version = versionOf(root);
      if (version && (compare(version, versionOf(this.bundled)) > 0 || (p.picked && p.app === this.app)))
        this.root = root;
    } catch {}
  }
  get version() {
    return versionOf(this.root) || this.app;
  }
  /** Copies left by earlier updates and stopped downloads. */
  tidy() {
    let list = [];
    try {
      list = fs.readdirSync(this.store);
    } catch {}
    for (const name of list) {
      const full = path.join(this.store, name);
      if (full !== this.root)
        try {
          fs.rmSync(full, { recursive: true, force: true });
        } catch {}
    }
  }

  /**
   * Fetches the code at `ref` next to the one in use and switches to it. get(url, signal) resolves to a
   * Buffer. Unchanged files are copied from the code in use; every file is checked against files.json.
   */
  async install({ ref, picked = false, get, signal, log = () => {}, progress = () => {} }) {
    log('读取文件清单…');
    const listing = await agreed(ref, 'dist/files.json', get, signal),
      next = manifest(listing.toString('utf8')),
      folder = next.version + '-' + Date.now().toString(36),
      target = path.join(this.store, folder),
      missing = [];
    fs.mkdirSync(target, { recursive: true });
    try {
      for (const f of next.files) {
        signal?.throwIfAborted();
        const to = path.join(target, ...f.path.split('/'));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        let data = null;
        for (const root of new Set([this.root, this.bundled]))
          try {
            const from = path.join(root, ...f.path.split('/'));
            if (!data && fs.statSync(from).size === f.size) {
              const old = await fs.promises.readFile(from);
              if (sha256(old) === f.sha256) data = old;
            }
          } catch {}
        if (data) await fs.promises.writeFile(to, data);
        else missing.push([f, to]);
      }
      const total = missing.reduce((n, [f]) => n + f.size, 0);
      log(`版本 ${next.version}：${missing.length} 个文件有变化，共 ${(total / 1048576).toFixed(2)} MB`);
      // A node that fails goes to the back of the list for the files that follow.
      const nodes = [...TRUSTED, ...PROXIES.map((p) => p + RAW)];
      let done = 0,
        at = 0;
      const worker = async () => {
        while (at < missing.length) {
          const [f, to] = missing[at++];
          let ok = false,
            why = '';
          for (const node of [...nodes]) {
            signal?.throwIfAborted();
            try {
              const data = await get(fill(node, ref, 'dist/' + f.path), signal);
              if (data.length !== f.size || sha256(data) !== f.sha256) throw Error('内容校验不一致');
              await fs.promises.writeFile(to, data);
              ok = true;
              break;
            } catch (e) {
              signal?.throwIfAborted();
              if (e.code === 'ENOSPC') throw Error('磁盘空间不足');
              why = e.message;
              const i = nodes.indexOf(node);
              if (i >= 0) nodes.push(...nodes.splice(i, 1));
            }
          }
          if (!ok) throw Error(f.path + ' 下载失败：' + why);
          done += f.size;
          progress(done, total, f.path);
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      signal?.throwIfAborted();
      await fs.promises.writeFile(path.join(target, 'files.json'), listing);
      const text = JSON.stringify({ folder, version: next.version, picked, app: this.app });
      fs.writeFileSync(this.pointer + '.new', text);
      fs.renameSync(this.pointer + '.new', this.pointer);
      this.root = target;
      return next.version;
    } catch (e) {
      fs.rmSync(target, { recursive: true, force: true });
      throw e;
    }
  }
}

/** A file of the repository without a known hash: from GitHub or jsDelivr, else the same from two proxies. */
async function agreed(ref, name, get, signal) {
  let why = '';
  for (const node of TRUSTED)
    try {
      return await get(fill(node, ref, name), signal);
    } catch (e) {
      signal?.throwIfAborted();
      why = e.message;
    }
  const seen = new Set();
  for (const proxy of PROXIES)
    try {
      const data = await get(proxy + fill(RAW, ref, name), signal),
        hash = sha256(data);
      if (seen.has(hash)) return data;
      seen.add(hash);
    } catch (e) {
      signal?.throwIfAborted();
      why = e.message;
    }
  throw Error('无法连接 GitHub 或加速节点（' + why + '）');
}
/** The newest commit of main, so that all files come from one state and no cache is in the way. */
async function head(get, signal) {
  try {
    const sha = JSON.parse(
      (await get(`https://api.github.com/repos/${REPO}/commits/main`, signal)).toString('utf8'),
    ).sha;
    if (SHA.test(sha)) return sha;
  } catch {
    signal?.throwIfAborted();
  }
  return 'main'; // jsDelivr may then be some hours behind
}

/* The newest Windows client: the stable one of desktop/release.json, or a prerelease in the history. */
function client(x) {
  return x && parts(x.version) && TAG.test(x.tag || '') && HASH.test(x.sha256 || '')
    ? { version: x.version, code: code(x.version), size: Number(x.size) || 0, tag: x.tag }
    : null;
}
/** One check, in the shape update-center.js reads (the Android client answers the same way). */
async function check({ get, signal, log = () => {} }) {
  log('查询最新提交…');
  const ref = await head(get, signal);
  log('读取版本信息…');
  const site = (await agreed(ref, 'VERSION', get, signal)).toString('utf8').trim();
  if (!parts(site)) throw Error('版本信息无效');
  let releases = [],
    stable = null;
  try {
    releases = JSON.parse((await agreed(ref, 'android/history.json', get, signal)).toString('utf8')).releases;
  } catch {
    signal?.throwIfAborted();
  }
  try {
    stable = JSON.parse((await agreed(ref, 'desktop/release.json', get, signal)).toString('utf8'));
  } catch {
    signal?.throwIfAborted();
  }
  if (!Array.isArray(releases)) releases = [];
  const app = [client(stable), ...releases.map((r) => client(r?.desktop))]
    .filter(Boolean)
    .sort((a, b) => b.code - a.code)[0];
  return {
    ok: true,
    ref,
    site,
    app: app || null,
    // The entries carry the needs of the Android client; the Windows ones are in `desktop`. Versions before
    // 6.12.0 have no list of files and cannot be installed here.
    history: releases
      .filter((r) => parts(r?.version) && TAG.test(r.ref || '') && compare(r.version, '6.12.0') >= 0)
      .map((r) => ({
        version: r.version,
        date: String(r.date || ''),
        ref: r.ref,
        client: !!r.desktop,
        minApp: Number(r.desktop?.minApp) || 0,
        prerelease: !!r.prerelease,
      })),
  };
}

module.exports = { REPO, TAG, Site, check, code, compare, fileOf, manifest, safeName };
