/* 6.18.25 设置 → 外观 → 字体: the font of the whole app (pages, dialogs, buttons and the text drawn on canvases).
   系统内置字体 (the phone's or computer's own), three fonts downloaded on demand as optional components
   (app/optional.js: Minecraft Pixel CJK, 衡水中性笔体, 衡水钢笔体), or a font file the user uploads (kept in this
   browser, IndexedDB 'dancecube-fonts'). Characters a font lacks are drawn by the system font (the CSS stack
   continues with it). Monospace text (code, logs) keeps a monospace font unless the user turns that on too. */
'use strict';
const DCFonts = (() => {
  const SYSTEM =
      "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Noto Sans SC', Roboto, sans-serif",
    KEY = 'dc-studio-font',
    DB = 'dancecube-fonts',
    STORE = 'fonts',
    MAX = 40 * 1048576,
    SAMPLE = '舞立方 DanceCube Studio 0123456789 ABC abc，。！？',
    BUILT = [
      ['system', '系统内置字体', null, '手机或电脑自带的字体（默认）。'],
      ['minecraft', 'Minecraft Pixel CJK', 'font-minecraft', '像素风，汉字、假名、韩文齐全。'],
      ['gelpen', '衡水中性笔体', 'font-gelpen', '英文手写体；中文用系统字体。'],
      ['fountainpen', '衡水钢笔体', 'font-fountainpen', '英文手写体；中文用系统字体。'],
    ];
  const family = (id) => 'DCFont-' + String(id).replace(/[^\w-]/g, '_');
  const faces = new Map();
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (v && typeof v.id === 'string') return { id: v.id, mono: !!v.mono };
    } catch {}
    return { id: 'system', mono: false };
  }
  let choice = load();
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(choice));
    } catch {}
  }
  /* ---- uploaded fonts (IndexedDB) */
  let opened = null;
  function db() {
    if (!opened)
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
  async function tx(mode, work) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode),
        r = work(t.objectStore(STORE));
      t.oncomplete = () => resolve(r?.result);
      t.onerror = () => reject(t.error);
    });
  }
  const uploads = async () => {
    const all = (await tx('readonly', (s) => s.getAll()).catch(() => [])) || [];
    return all.sort((a, b) => a.at - b.at);
  };
  /* ---- loading a font */
  /** The bytes of a choice: a downloaded built-in font or an upload; null when it is not on this device. */
  async function bytesOf(id) {
    if (id.startsWith('upload:'))
      return (await tx('readonly', (s) => s.get(id.slice(7))).catch(() => null))?.data || null;
    const part = BUILT.find(([b]) => b === id)?.[2];
    return part && globalThis.DCOptional ? DCOptional.bytes(part) : null;
  }
  /** Registers the font of `id` (once) and returns its family name, or null. */
  async function face(id, data) {
    if (id === 'system') return null;
    if (faces.has(id)) return family(id);
    data = data || (await bytesOf(id));
    if (!data) return null;
    const f = new FontFace(family(id), data, { display: 'swap' });
    await f.load();
    document.fonts.add(f);
    faces.set(id, f);
    return family(id);
  }
  /* Canvases name their fonts themselves ('600 12px system-ui'): with a font chosen, it is put first. */
  let canvasFamily = '',
    canvasMono = false;
  function patchCanvas() {
    for (const C of [globalThis.CanvasRenderingContext2D, globalThis.OffscreenCanvasRenderingContext2D]) {
      const d = C && Object.getOwnPropertyDescriptor(C.prototype, 'font');
      if (!d?.set || d.set.dcFonts) continue;
      const set = function (value) {
        let v = String(value);
        if (canvasFamily) {
          const m = /^(.*?\d(?:\.\d+)?(?:px|pt|em|rem)(?:\s*\/\s*\S+)?\s+)(.+)$/.exec(v);
          if (m && !m[2].includes('DCFont-') && (canvasMono || !/monospace/.test(m[2])))
            v = `${m[1]}"${canvasFamily}", ${m[2]}`;
        }
        d.set.call(this, v);
      };
      set.dcFonts = true;
      Object.defineProperty(C.prototype, 'font', { ...d, set });
    }
  }
  /** Applies the saved choice (no prompts: a font that is not on this device falls back to the system font). */
  async function apply() {
    const html = document.documentElement;
    let name = null;
    try {
      name = await face(choice.id);
    } catch {
      name = null;
    }
    const stack = name ? `"${name}", ${SYSTEM}` : SYSTEM;
    html.style.setProperty('--app-font', stack);
    if (name && choice.mono) html.style.setProperty('--app-mono', `"${name}", ui-monospace, monospace`);
    else html.style.removeProperty('--app-mono');
    html.dataset.font = name ? choice.id.split(':')[0] : 'system';
    canvasFamily = name || '';
    canvasMono = !!choice.mono;
    if (name) patchCanvas();
    return !!name;
  }
  /** Chooses a font: a built-in one is downloaded first (asking, as other optional components do). */
  async function choose(id) {
    const part = BUILT.find(([b]) => b === id)?.[2];
    if (part && !(await DCOptional.bytes(part))) {
      if (!(await DCOptional.ensure(part))) return false;
    }
    const before = choice.id;
    choice = { ...choice, id };
    if (!(await apply()) && id !== 'system') {
      choice = { ...choice, id: before };
      await apply();
      toast('这个字体无法使用，已保留原来的字体');
      return false;
    }
    save();
    return true;
  }
  async function upload(file) {
    if (!file) return false;
    if (!/\.(ttf|otf|woff2?|ttc)$/i.test(file.name))
      throw Error('请选择 .ttf、.otf、.woff 或 .woff2 字体文件');
    if (file.size > MAX) throw Error('字体文件超过 40 MB');
    const data = await file.arrayBuffer(),
      key = Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      id = 'upload:' + key;
    try {
      await face(id, data);
    } catch {
      throw Error('这个文件不是浏览器能读取的字体');
    }
    await tx('readwrite', (s) =>
      s.put(
        { key, name: file.name.replace(/\.[^.]+$/, '').slice(0, 60), size: file.size, data, at: Date.now() },
        key,
      ),
    );
    await choose(id);
    return true;
  }
  async function removeUpload(key) {
    await tx('readwrite', (s) => s.delete(key)).catch(() => {});
    faces.get('upload:' + key) && document.fonts.delete(faces.get('upload:' + key));
    faces.delete('upload:' + key);
    if (choice.id === 'upload:' + key) await choose('system');
  }
  async function removeBuilt(id) {
    const part = BUILT.find(([b]) => b === id)?.[2];
    if (!part) return;
    await DCOptional.remove(part);
    if (faces.has(id)) document.fonts.delete(faces.get(id));
    faces.delete(id);
    if (choice.id === id) await choose('system');
  }
  /* ---- the settings page */
  const size = (n) =>
    n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  async function panel(box) {
    if (!box) return;
    let parts = [];
    try {
      parts = await DCOptional.list();
    } catch {}
    const mine = await uploads(),
      rows = [];
    for (const [id, name, part, about] of BUILT) {
      const info = parts.find((p) => p.id === part),
        has = !part || !!info?.current,
        fam = has ? await face(id).catch(() => null) : null;
      rows.push(
        `<div class="font-row${choice.id === id ? ' active' : ''}"><label><input type="radio" name="dcFont" value="${id}" ${choice.id === id ? 'checked' : ''}><span><b>${esc(name)}</b><small>${esc(about)}${part ? ` · ${info?.current ? '已下载 ' + size(info.size) : info?.available ? '需要下载，约 ' + size(info.size) : '这个版本没有'}` : ''}</small><span class="font-sample" style="font-family:${fam ? `'${fam}', ` : ''}${SYSTEM.replace(/"/g, "'")}">${esc(SAMPLE)}</span></span></label>${part && info?.stored ? `<button type="button" data-font-remove="${id}">删除</button>` : ''}</div>`,
      );
    }
    for (const u of mine) {
      const id = 'upload:' + u.key,
        fam = await face(id).catch(() => null);
      rows.push(
        `<div class="font-row${choice.id === id ? ' active' : ''}"><label><input type="radio" name="dcFont" value="${esc(id)}" ${choice.id === id ? 'checked' : ''}><span><b>${esc(u.name)}</b><small>上传的字体 · ${size(u.size)}${fam ? '' : ' · 无法读取'}</small><span class="font-sample" style="font-family:${fam ? `'${fam}', ` : ''}${SYSTEM.replace(/"/g, "'")}">${esc(SAMPLE)}</span></span></label><button type="button" data-font-upload-remove="${esc(u.key)}">删除</button></div>`,
      );
    }
    box.innerHTML =
      `<p class="field-hint">字体应用到整个应用（页面、弹窗、按钮和画布上的文字），选中后立即生效。字体里没有的字自动用系统字体显示。Minecraft Pixel CJK 和两款衡水字体第一次选用时下载（与可选组件相同，校验后保存在本机，可随时删除释放空间）。</p>` +
      `<div class="font-list" role="radiogroup" aria-label="应用字体">${rows.join('')}</div>` +
      `<div class="button-row"><input type="file" id="fontUploadFile" accept=".ttf,.otf,.woff,.woff2,.ttc,font/*" hidden><button type="button" id="fontUploadButton">上传字体文件并挂载</button></div>` +
      `<p class="field-hint">支持 .ttf / .otf / .woff / .woff2（最大 40 MB），只保存在此浏览器，不会上传。</p>` +
      `<label class="check-line"><input type="checkbox" id="fontMono" ${choice.mono ? 'checked' : ''}> 等宽文字（代码、日志、数值标尺）也使用这个字体</label>`;
    const busy = (on) => box.classList.toggle('busy', on);
    box.querySelectorAll('input[name="dcFont"]').forEach(
      (r) =>
        (r.onchange = async () => {
          busy(true);
          try {
            await choose(r.value);
          } catch (err) {
            toast(err.message || String(err));
          }
          busy(false);
          panel(box);
        }),
    );
    box.querySelectorAll('[data-font-remove]').forEach(
      (b) =>
        (b.onclick = async () => {
          await removeBuilt(b.dataset.fontRemove);
          toast('已删除，再次选用时重新下载');
          panel(box);
        }),
    );
    box.querySelectorAll('[data-font-upload-remove]').forEach(
      (b) =>
        (b.onclick = async () => {
          await removeUpload(b.dataset.fontUploadRemove);
          toast('已删除上传的字体');
          panel(box);
        }),
    );
    box.querySelector('#fontUploadButton').onclick = () => box.querySelector('#fontUploadFile').click();
    box.querySelector('#fontUploadFile').onchange = async (ev) => {
      const file = ev.target.files?.[0];
      ev.target.value = '';
      busy(true);
      try {
        await upload(file);
        toast('已挂载字体：' + file.name);
      } catch (err) {
        toast(err.message || String(err));
      }
      busy(false);
      panel(box);
    };
    box.querySelector('#fontMono').onchange = async (ev) => {
      choice = { ...choice, mono: ev.target.checked };
      save();
      await apply();
    };
  }
  // At start: the saved font, without asking (until it loads, and when it is missing, the system font shows).
  if (choice.id !== 'system') apply().catch(() => {});
  return {
    SYSTEM,
    BUILT,
    apply,
    choose,
    upload,
    removeUpload,
    removeBuilt,
    panel,
    uploads,
    get choice() {
      return { ...choice };
    },
  };
})();
window.DCFonts = DCFonts;
