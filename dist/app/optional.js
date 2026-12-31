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
      // 6.18.7: 玩法分析 (手序 with 大枫树·枫律 V26, the 3D 演出) is optional too; its worker runs from a blob
      // (DCOptional.worker) made of the kept files.
      hands: {
        name: '玩法分析组件',
        path: 'js/chart/hands-view.js',
        paths: ['js/chart/hands-stage.js', 'js/chart/hands-video.js', 'js/chart/hands-view.js'],
        worker: [
          'js/chart/fenglv-hands.js',
          'js/chart/hands-config.js',
          'js/chart/hands-patterns.js',
          'js/chart/hands.js',
          'js/chart/hands-worker.js',
        ],
        ready: () =>
          !!window.DCHandsView &&
          !!window.DCHandsStage &&
          !!window.DCHandsVideo &&
          loaded.has('js/chart/hands.js'),
        about: '玩法分析的手序算法（含大枫树·枫律 V26）、3D 演出与演出视频导出（本机运行）。',
      },
      // 6.18.25 字体: binary parts (a font file each), kept across site updates while unchanged; DCFonts uses them.
      'font-minecraft': {
        name: '字体 · Minecraft Pixel CJK',
        path: 'optional/fonts/minecraft-cjk-pixel.woff2',
        binary: true,
        about: '像素风字体，含常用与生僻汉字、假名、韩文。',
      },
      'font-gelpen': {
        name: '字体 · 衡水中性笔体',
        path: 'optional/fonts/hengshui-gelpen.woff2',
        binary: true,
        about: '英文手写字体（中性笔），中文使用系统字体。',
      },
      'font-fountainpen': {
        name: '字体 · 衡水钢笔体',
        path: 'optional/fonts/hengshui-fountainpen.woff2',
        binary: true,
        about: '英文手写字体（钢笔），中文使用系统字体。',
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
  /* 6.18.7: a worker of a part: the site's core.js, then the part's worker files in order, as one blob. */
  //    Each file is its own blob (run as it is, V26 unchanged), loaded by a small starter with importScripts.
  const workerUrls = new Map();
  async function worker(part) {
    const p = PARTS[part];
    if (!p.ready() && !(await ensure(part))) throw Error('需要先下载' + p.name);
    if (!workerUrls.has(part)) {
      const blob = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' })),
        urls = [
          new URL('js/core/core.js?v=' + version(), location.href).href,
          ...p.worker.map((f) => blob(loaded.get(f) + '\n//# sourceURL=' + f)),
        ];
      workerUrls.set(part, blob('importScripts(' + urls.map((u) => JSON.stringify(u)).join(',') + ');'));
    }
    return new Worker(workerUrls.get(part));
  }
  function ask(part, size) {
    return new Promise((resolve) => {
      const p = PARTS[part];
      openModal(
        header('下载' + p.name) +
          `<div class="modal-content"><p class="modal-copy">${esc(p.about)}${p.binary ? '这个文件' : '这部分代码'}不随网站更新下载，第一次使用时才下载（约 ${kb(size)}），校验后保存在本机。</p><label class="check-line"><input type="checkbox" id="optionalKeep" ${keep() ? 'checked' : ''}> 网站更新后保留（默认不保留，更新后用到时重新下载）</label><p class="field-hint">可在 设置 → 存储与数据 → 可选组件 提前下载或随时删除。</p><div class="modal-actions"><button type="button" id="optionalNo">取消</button><button type="button" class="primary" id="optionalYes">下载并使用</button></div></div>`,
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
  async function ensure(part, { quiet = false, run: use = true } = {}) {
    const p = PARTS[part];
    if (p.binary) use = false;
    if (use && p.ready()) return true;
    const want = await entries(part),
      kept = await run('readonly', (s) => s.get(part)).catch(() => null);
    if (kept?.sha256 === want.sha256) {
      if (!use) return true;
      start(p, typeof kept.code === 'string' ? { [p.path]: kept.code } : kept.code);
      if (p.ready()) return true;
    }
    if (!quiet && !(await ask(part, want.size))) return false;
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
            code[file.path] = p.binary ? data.buffer : new TextDecoder().decode(data);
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
    if (!use) return true;
    start(p, result.value);
    return p.ready();
  }
  /** Every part: whether it is kept, and (from files.json, kept or not) how big it is and which version. */
  async function list() {
    const out = [];
    for (const [id, p] of Object.entries(PARTS)) {
      const kept = await run('readonly', (s) => s.get(id)).catch(() => null);
      let want = null;
      try {
        want = await entries(id);
      } catch {}
      out.push({
        id,
        name: p.name,
        about: p.about,
        stored: !!kept,
        size: kept?.size || want?.size || 0,
        version: kept?.version || version(),
        current: !!kept && !!want && kept.sha256 === want.sha256,
        available: !!want,
      });
    }
    return out;
  }
  /** 6.18.7 下载 without using it now (设置 → 可选组件): fetched, checked and kept; not run. */
  async function fetchOnly(part) {
    return ensure(part, { quiet: true, run: false });
  }
  /** 6.18.25 A binary part's bytes when kept and current (null otherwise); never downloads. */
  async function bytes(part) {
    const kept = await run('readonly', (s) => s.get(part)).catch(() => null);
    if (!kept || !(kept.code instanceof ArrayBuffer)) return null;
    try {
      if (kept.sha256 !== (await entries(part)).sha256) return null;
    } catch {
      // (no manifest, e.g. offline: the kept file is still the best there is)
    }
    return kept.code;
  }
  async function remove(part) {
    await run('readwrite', (s) => s.delete(part)).catch(() => {});
  }
  /** At start: a component kept from another site version goes, unless the user keeps it. */
  async function tidy() {
    const v = version();
    for (const id of Object.keys(PARTS)) {
      const kept = await run('readonly', (s) => s.get(id)).catch(() => null);
      // (6.18.25: fonts stay; one that changed is downloaded again when chosen)
      if (kept && kept.version !== v && !keep() && !PARTS[id].binary) await remove(id);
    }
  }
  /* 6.18.7 设置 → 存储与数据 → 可选组件: every part with its size and version (from files.json, downloaded or
     not); download one, download all, delete one or all; keep after site updates. */
  const kb = (n) =>
    !n ? '0 KB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  async function panel(box) {
    if (!box) return;
    let parts;
    try {
      parts = await list();
    } catch (err) {
      box.innerHTML = `<p class="field-hint">读不到组件信息：${esc(err.message)}</p>`;
      return;
    }
    const total = parts.reduce((a, p) => a + (p.available ? p.size : 0), 0),
      kept = parts.filter((p) => p.stored).reduce((a, p) => a + p.size, 0),
      missing = parts.filter((p) => p.available && !p.current);
    box.innerHTML =
      `<p class="field-hint">这些代码不随网站更新下载，用到时才下载，校验后保存在本机。可以在这里提前下载（例如在有 Wi-Fi 时），也可以随时删除，删除后用到时会再问一次。</p>` +
      `<div class="optional-list">${parts
        .map(
          (p) =>
            `<div class="optional-row"><span><b>${esc(p.name)}</b><small>${esc(p.about)}</small><small>${p.available ? '约 ' + kb(p.size) : '这个版本没有'} · 版本 ${esc(p.version || '—')} · ${p.current ? '已下载' : p.stored ? '已下载旧版本，用到时更新' : '未下载'}</small></span><span class="optional-actions">${p.available && !p.current ? `<button type="button" data-optional-get="${esc(p.id)}">下载</button>` : ''}${p.stored ? `<button type="button" data-optional-remove="${esc(p.id)}">删除</button>` : ''}</span></div>`,
        )
        .join('')}</div>` +
      `<p class="field-hint">全部约 ${kb(total)}，本机已保存约 ${kb(kept)}。</p><div class="button-row"><button type="button" data-optional-all ${missing.length ? '' : 'disabled'}>全部下载${missing.length ? '（' + missing.length + ' 个，约 ' + kb(missing.reduce((a, p) => a + p.size, 0)) + '）' : '（都已下载）'}</button><button type="button" data-optional-clear ${parts.some((p) => p.stored) ? '' : 'disabled'}>全部删除</button></div>` +
      `<label class="check-line"><input data-optional-keep type="checkbox" ${keep() ? 'checked' : ''}> 网站更新后保留已下载的组件（默认不保留，更新后用到时重新下载）</label>`;
    const q = (s) => box.querySelectorAll(s);
    box.querySelector('[data-optional-keep]').onchange = (event) => setKeep(event.target.checked);
    const get = async (ids) => {
      for (const id of ids)
        try {
          await fetchOnly(id);
        } catch (err) {
          toast(PARTS[id].name + '：' + (err.message || err));
        }
      panel(box);
    };
    for (const b of q('[data-optional-get]')) b.onclick = () => get([b.dataset.optionalGet]);
    box.querySelector('[data-optional-all]').onclick = () => get(missing.map((p) => p.id));
    for (const b of q('[data-optional-remove]'))
      b.onclick = async () => {
        await remove(b.dataset.optionalRemove);
        toast('已删除，下次使用时重新下载');
        panel(box);
      };
    box.querySelector('[data-optional-clear]').onclick = async () => {
      for (const p of parts) if (p.stored) await remove(p.id);
      toast('已删除全部可选组件');
      panel(box);
    };
  }
  return { panel, ensure, fetchOnly, list, remove, tidy, keep, setKeep, PARTS, sha256, code, worker, bytes };
})();
window.DCOptional = DCOptional;
