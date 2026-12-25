/* 6.15.0 可选组件: code that only some users need is not part of the site the Android app downloads with
   an update (dist/optional/, marked optional in files.json). It is fetched when first used, after asking,
   checked against the size and SHA-256 in files.json, kept in its own IndexedDB database, and dropped when
   the site version changes unless the user keeps it. Today: 自动写谱 (the charting engine) and, since
   6.17.13, REC 实验室 (several files: `paths` run in order; `worker` files are only kept, for
   DCOptional.code, which REC uses to start its worker from a blob). */
'use strict';
const DCOptional = (() => {
  const DB = 'dancecube-optional',
    STORE = 'parts',
    KEEP_KEY = 'dc-studio-optional-keep',
    REPO = 'JiangQiYan713/DanceCubeStudio',
    PARTS = {
      autochart: {
        name: '自动写谱组件',
        path: 'optional/autochart/charting.js',
        // 6.17.14: and the 手序编排 (lanes after the 手序分析's templates)
        paths: ['optional/autochart/hands-writer.js', 'optional/autochart/charting.js'],
        ready: () => !!window.DCCharting && !!window.DCHandsWriter,
        about: '自动写谱的算法（本机运行，不联网生成）。',
      },
      rec: {
        name: 'REC 实验室组件',
        path: 'optional/rec/rec-lab.js',
        paths: [
          'optional/rec/rec-robust.js',
          'optional/rec/rec-continuity.js',
          'optional/rec/rec-video-meta.js',
          'optional/rec/rec-overlay.js',
          'optional/rec/rec-lab.js',
        ],
        worker: ['optional/rec/rec-worker.js'],
        ready: () => !!window.DCRecLab,
        about: 'REC 实验室从游玩录像识别谱面的代码（本机运行，录像不上传）。',
      },
    };
  const filesOf = (p) => [...(p.paths || [p.path]), ...(p.worker || [])],
    // Code of the files run or kept this session, by path (DCOptional.code).
    loaded = new Map();
  let opened = null;
  function db() {
    if (opened) return opened;
    opened = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch((e) => {
      opened = null;
      throw e;
    });
    return opened;
  }
  async function run(mode, work) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, mode),
        r = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  const version = () => document.querySelector('.version')?.textContent.trim() || '';
  function keep() {
    try {
      return localStorage.getItem(KEEP_KEY) === '1';
    } catch {
      return false;
    }
  }
  function setKeep(on) {
    try {
      localStorage.setItem(KEEP_KEY, on ? '1' : '0');
    } catch {}
  }
  let manifest = null;
  async function entry(part, path = PARTS[part].path) {
    if (!manifest) {
      const answer = await fetch('files.json', { cache: 'no-store' });
      if (!answer.ok) throw Error('读不到文件清单 files.json');
      manifest = await answer.json();
    }
    const found = manifest.files?.find((f) => f.path === path);
    if (!found) throw Error('这个版本没有' + PARTS[part].name);
    return found;
  }
  /** All files of a part with their size and SHA-256; `sha256` of the whole is the list of them. */
  async function entries(part) {
    const files = [];
    for (const path of filesOf(PARTS[part])) files.push(await entry(part, path));
    return {
      files,
      size: files.reduce((a, f) => a + f.size, 0),
      sha256: files.map((f) => f.sha256).join(','),
    };
  }
  async function sha256(data) {
    const subtle = globalThis.crypto?.subtle,
      hash = subtle ? new Uint8Array(await subtle.digest('SHA-256', data)) : sha256js(data);
    return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  /* SHA-256 in plain JavaScript (FIPS 180-4), for pages without crypto.subtle: it exists only on https and
     localhost, so a plain-http address on the local network has none, and the component must still be
     checked there. */
  const K = Uint32Array.from(
    Array.from({ length: 64 }, (_, i) => {
      // The first 32 bits of the fractional parts of the cube roots of the first 64 primes.
      const primes = [];
      for (let n = 2; primes.length < 64; n++) if (primes.every((q) => n % q)) primes.push(n);
      return Math.floor((Math.cbrt(primes[i]) % 1) * 2 ** 32);
    }),
  );
  function sha256js(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data),
      length = bytes.length,
      padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
    padded.set(bytes);
    padded[length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor(length / 2 ** 29));
    view.setUint32(padded.length - 4, (length * 8) >>> 0);
    const h = Uint32Array.of(
        0x6a09e667,
        0xbb67ae85,
        0x3c6ef372,
        0xa54ff53a,
        0x510e527f,
        0x9b05688c,
        0x1f83d9ab,
        0x5be0cd19,
      ),
      w = new Uint32Array(64),
      rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let at = 0; at < padded.length; at += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3),
          s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, k] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (k + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0,
          t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        k = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      [a, b, c, d, e, f, g, k].forEach((v, i) => (h[i] = (h[i] + v) >>> 0));
    }
    const out = new Uint8Array(32);
    h.forEach((v, i) => new DataView(out.buffer).setUint32(i * 4, v));
    return out;
  }
  /** Where the file can come from: this site (browsers), then GitHub and its mirrors (the Android app). */
  function sources(path) {
    const v = version(),
      refs = [v ? 'v' + v + '-android' : '', 'main'].filter(Boolean),
      file = 'dist/' + path;
    const out = [path];
    for (const ref of refs)
      out.push(
        `https://cdn.jsdelivr.net/gh/${REPO}@${ref}/${file}`,
        `https://fastly.jsdelivr.net/gh/${REPO}@${ref}/${file}`,
        `https://raw.githubusercontent.com/${REPO}/${ref}/${file}`,
        `https://gh-proxy.com/https://raw.githubusercontent.com/${REPO}/${ref}/${file}`,
      );
    return out;
  }
  /* The component is a self-contained script (one function that sets window.DC…); it runs in the global
     scope, as a <script> would, after its SHA-256 matched files.json. */
  function run_(code, path) {
    try {
      (0, eval)(code + '\n//# sourceURL=' + path);
    } catch (err) {
      throw Error('组件无法运行：' + (err?.message || err));
    }
  }
  /** Runs a part's files (code: path → text) in order and keeps the worker files' text. */
  function start(p, code) {
    for (const path of filesOf(p)) loaded.set(path, code[path]);
    for (const path of p.paths || [p.path]) run_(code[path], path);
  }
  /** One file's text: from a part run this session (REC starts its worker from it). */
  const code = (path) => loaded.get(path) ?? null;
  function ask(part, size) {
    return new Promise((resolve) => {
      const p = PARTS[part];
      openModal(
        header('下载' + p.name) +
          `<div class="modal-content"><p class="modal-copy">${esc(p.about)}这部分代码不随网站更新下载，第一次使用时才下载（约 ${Math.max(1, Math.round(size / 1024))} KB），校验后保存在本机。</p><label class="check-line"><input type="checkbox" id="optionalKeep" ${keep() ? 'checked' : ''}> 网站更新后保留（默认不保留，更新后用到时重新下载）</label><p class="field-hint">可在 设置 → 保存与同步 → 可选组件 随时删除。</p><div class="modal-actions"><button type="button" id="optionalNo">取消</button><button type="button" class="primary" id="optionalYes">下载并使用</button></div></div>`,
      );
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        if (ok) setKeep($('optionalKeep').checked);
        $('modal').close();
        resolve(ok);
      };
      $('optionalYes').onclick = () => finish(true);
      $('optionalNo').onclick = () => finish(false);
      $('modal').addEventListener('close', () => finish(false), { once: true });
    });
  }
  /** Makes the component ready, asking before the first download. False when the user declined. */
  async function ensure(part) {
    const p = PARTS[part];
    if (p.ready()) return true;
    const want = await entries(part),
      kept = await run('readonly', (s) => s.get(part)).catch(() => null);
    if (kept?.sha256 === want.sha256) {
      start(p, typeof kept.code === 'string' ? { [p.path]: kept.code } : kept.code);
      if (p.ready()) return true;
    }
    if (!(await ask(part, want.size))) return false;
    const result = await DCTask.run('下载' + p.name, async (t) => {
      const code = {};
      for (const file of want.files) {
        let last = '';
        for (const url of sources(file.path)) {
          t.check();
          t.step(
            '读取 ' +
              file.path.split('/').pop() +
              ' · ' +
              (url.startsWith('http') ? new URL(url).hostname : '本站'),
          );
          try {
            const answer = await fetch(url, { cache: 'no-store', signal: t.signal });
            if (!answer.ok) throw Error('HTTP ' + answer.status);
            const data = new Uint8Array(await answer.arrayBuffer());
            if (data.length !== file.size || (await sha256(data)) !== file.sha256) throw Error('校验不一致');
            code[file.path] = new TextDecoder().decode(data);
            break;
          } catch (err) {
            if (err.name === 'AbortError') throw err;
            last = err.message;
            t.log('  ' + last);
          }
        }
        if (code[file.path] === undefined) throw Error('所有来源都无法下载' + p.name + '（' + last + '）');
      }
      t.commit();
      // (one file alone is kept as text, as before 6.17.13)
      const stored = want.files.length === 1 ? code[p.path] : code;
      await run('readwrite', (s) =>
        s.put(
          { code: stored, sha256: want.sha256, size: want.size, version: version(), at: Date.now() },
          part,
        ),
      );
      return code;
    });
    if (!result.ok) {
      if (result.error) toast(result.error.message || String(result.error));
      return false;
    }
    start(p, result.value);
    return p.ready();
  }
  async function list() {
    const out = [];
    for (const [id, p] of Object.entries(PARTS)) {
      const kept = await run('readonly', (s) => s.get(id)).catch(() => null);
      out.push({ id, name: p.name, stored: !!kept, size: kept?.size || 0, version: kept?.version || '' });
    }
    return out;
  }
  async function remove(part) {
    await run('readwrite', (s) => s.delete(part)).catch(() => {});
  }
  /** At start: a component kept from another site version goes, unless the user keeps it. */
  async function tidy() {
    const v = version();
    for (const id of Object.keys(PARTS)) {
      const kept = await run('readonly', (s) => s.get(id)).catch(() => null);
      if (kept && kept.version !== v && !keep()) await remove(id);
    }
  }
  return { ensure, list, remove, tidy, keep, setKeep, PARTS, sha256, code };
})();
window.DCOptional = DCOptional;
