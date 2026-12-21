/*
 * 本地光标库: the pictures drawn for taps in the preview and the playtest. Kept in this browser only; the
 * cursor equipped on the machine is never touched. By Claude (Anthropic), 6.5.0.
 *
 * The game has four kinds of taps (outer / inner ring, single / double), told apart by colour. An official
 * cursor is one 256 px picture with some empty margin, while the preview's own are four 60 px pictures
 * filled to the edge. So a picture is trimmed first, and the kinds without a picture of their own are
 * derived from the single tap: with a ring in the kind's colour, or recoloured.
 */
'use strict';
(function (root) {
  const KEY = 'web-cursors',
    SIZE = 256,
    SLOTS = [
      { id: 'tap', name: '外圈单点', color: '#43c7ee', hue: 192 },
      { id: 'multi', name: '外圈双押', color: '#ff9a3c', hue: 28 },
      { id: 'inner', name: '内圈单点', color: '#7ee043', hue: 97 },
      { id: 'innerMulti', name: '内圈双押', color: '#f45be0', hue: 307 },
    ],
    DERIVE = [
      ['ring', '加分类色环'],
      ['hue', '自动换色'],
      ['same', '四种同图'],
      ['skin', '沿用皮肤'],
    ],
    $ = (id) => document.getElementById(id),
    settings = () => hooks?.settings();
  let hooks,
    list = [],
    active = null; // { id, pictures: { slot: canvas } }
  const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---- Pictures ---- */

  function decode(record) {
    const url = URL.createObjectURL(new Blob([record.data], { type: record.mime }));
    return new Promise((resolve, reject) => {
      const image = new Image(),
        timer = setTimeout(() => reject(Error('图片读取超时')), 6000);
      image.onload = () => {
        clearTimeout(timer);
        resolve(image);
      };
      image.onerror = () => {
        clearTimeout(timer);
        reject(Error('图片无法解码'));
      };
      image.src = url;
    }).finally(() => URL.revokeObjectURL(url));
  }
  function surface() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    return canvas;
  }
  /** The visible part of the picture, centred and as large as the square allows. */
  function trimmed(image) {
    const full = surface(),
      c = full.getContext('2d', { willReadFrequently: true }),
      w = image.naturalWidth || image.width,
      h = image.naturalHeight || image.height,
      fit = SIZE / Math.max(w, h),
      out = surface();
    if (!(w > 0 && h > 0)) throw Error('图片尺寸无效');
    c.drawImage(image, 0, 0, w * fit, h * fit);
    const data = c.getImageData(0, 0, SIZE, SIZE).data;
    let left = SIZE,
      top = SIZE,
      right = -1,
      bottom = -1;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++)
        if (data[(y * SIZE + x) * 4 + 3] > 40) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
    if (right < 0) throw Error('图片完全透明');
    const bw = right - left + 1,
      bh = bottom - top + 1,
      scale = SIZE / Math.max(bw, bh);
    out
      .getContext('2d')
      .drawImage(
        full,
        left,
        top,
        bw,
        bh,
        (SIZE - bw * scale) / 2,
        (SIZE - bh * scale) / 2,
        bw * scale,
        bh * scale,
      );
    return out;
  }
  /** The picture made slightly smaller, inside a ring of the kind's colour. */
  function ringed(picture, color) {
    const out = surface(),
      c = out.getContext('2d'),
      half = SIZE / 2,
      inner = SIZE * 0.83;
    c.drawImage(picture, (SIZE - inner) / 2, (SIZE - inner) / 2, inner, inner);
    for (const [width, style] of [
      [SIZE * 0.075, '#0b0d12cc'],
      [SIZE * 0.05, color],
    ]) {
      c.beginPath();
      c.arc(half, half, half - SIZE * 0.04, 0, Math.PI * 2);
      c.lineWidth = width;
      c.strokeStyle = style;
      c.stroke();
    }
    return out;
  }
  function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      d = max - min,
      l = (max + min) / 2;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
  }
  function hslToRgb(h, s, l) {
    const a = s * Math.min(l, 1 - l),
      f = (n) => {
        const k = (n + h / 30) % 12;
        return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      };
    return [f(0), f(8), f(4)];
  }
  /** Turns the picture's main colour into `hue`; other colours turn along with it. */
  function recoloured(picture, hue) {
    const out = surface(),
      c = out.getContext('2d', { willReadFrequently: true });
    c.drawImage(picture, 0, 0);
    const image = c.getImageData(0, 0, SIZE, SIZE),
      d = image.data,
      pixels = [];
    let x = 0,
      y = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const hsl = rgbToHsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255),
        weight = hsl[1] * (1 - Math.abs(2 * hsl[2] - 1)) * d[i + 3];
      x += Math.cos((hsl[0] * Math.PI) / 180) * weight;
      y += Math.sin((hsl[0] * Math.PI) / 180) * weight;
      pixels.push([i, hsl]);
    }
    const turn = hue - (Math.atan2(y, x) * 180) / Math.PI;
    for (const [i, [h, s, l]] of pixels)
      hslToRgb((((h + turn) % 360) + 360) % 360, s, l).forEach((v, k) => (d[i + k] = Math.round(v * 255)));
    c.putImageData(image, 0, 0);
    return out;
  }
  /** { slot id: canvas } for one saved cursor. Slots that use the skin are left out. */
  async function pictures(set) {
    const out = {};
    for (const { id } of SLOTS) if (set.slots[id]) out[id] = trimmed(await decode(set.slots[id]));
    if (out.tap)
      for (const { id, color, hue } of SLOTS) {
        if (out[id] || set.derive === 'skin') continue;
        out[id] =
          set.derive === 'hue'
            ? recoloured(out.tap, hue)
            : set.derive === 'same'
              ? out.tap
              : ringed(out.tap, color);
      }
    return out;
  }

  /* ---- The library ---- */

  function valid(raw) {
    if (!raw || typeof raw !== 'object' || !raw.slots) return null;
    const slots = {};
    for (const { id } of SLOTS) {
      const r = raw.slots[id];
      if (r?.data?.length && /^image\//.test(r.mime))
        slots[id] = { name: String(r.name || id).slice(0, 200), mime: r.mime, data: r.data };
    }
    if (!Object.keys(slots).length) return null;
    const size = Number(raw.size);
    return {
      id: String(raw.id || newId()),
      name: String(raw.name || '未命名光标').slice(0, 60),
      size: Number.isFinite(size) ? Math.max(50, Math.min(160, size)) : 100,
      derive: DERIVE.some(([v]) => v === raw.derive) ? raw.derive : 'ring',
      holds: raw.holds !== false,
      slots,
    };
  }
  const store = () => hooks.put([[KEY, list]]);
  async function refresh() {
    const id = settings()?.cursorOverride ? settings().cursorSet : '',
      set = list.find((x) => x.id === id);
    if (!set) {
      active = null;
      return;
    }
    try {
      active = { set, pictures: await pictures(set) };
    } catch (e) {
      active = null;
      hooks.toast?.('光标“' + set.name + '”无法读取，已使用当前皮肤');
    }
  }
  async function init(h) {
    hooks = h;
    try {
      list = ((await h.get(KEY)) || []).map(valid).filter(Boolean);
    } catch (e) {
      list = [];
    }
    await refresh();
  }
  async function use(id) {
    const set = list.find((x) => x.id === id);
    if (id && !set) throw Error('光标不存在');
    Object.assign(settings(), {
      cursorOverride: !!set,
      cursorSet: set ? set.id : '',
      cursorName: set ? set.name : '',
    });
    await refresh();
    hooks.changed();
  }
  /** Adds or replaces a cursor. The pictures are decoded first, so that nothing broken is stored. */
  async function save(raw) {
    const set = valid(raw);
    if (!set) throw Error('请先选择单点图片');
    await pictures(set);
    const before = list,
      at = list.findIndex((x) => x.id === set.id);
    list = at < 0 ? [...list, set] : list.map((x) => (x.id === set.id ? set : x));
    try {
      await store();
    } catch (e) {
      list = before;
      throw Error('光标未能写入本机缓存：' + e.message);
    }
    if (active?.set.id === set.id) await refresh();
    return set;
  }
  async function remove(id) {
    list = list.filter((x) => x.id !== id);
    await store();
    if (settings().cursorSet === id) await use('');
  }
  /** One picture, for example from the account's equipment, becomes a cursor of its own and is used. */
  async function addPicture(record) {
    const known = record.resourceId ? 'r' + record.resourceId : newId(),
      old = list.find((x) => x.id === known);
    const set = await save({ ...old, id: known, name: record.name, slots: { ...old?.slots, tap: record } });
    await use(set.id);
    return set;
  }
  const encode = (data) => {
      let text = '';
      for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.slice(i, i + 32768));
      return btoa(text);
    },
    portable = (set) => ({
      format: 'dc-cursor-1',
      name: set.name,
      size: set.size,
      derive: set.derive,
      holds: set.holds,
      slots: Object.fromEntries(
        Object.entries(set.slots).map(([id, r]) => [
          id,
          { name: r.name, mime: r.mime, base64: encode(r.data) },
        ]),
      ),
    });
  function fromPortable(raw) {
    if (raw?.format !== 'dc-cursor-1' || !raw.slots) throw Error('不是光标文件');
    return {
      ...raw,
      id: newId(),
      slots: Object.fromEntries(
        Object.entries(raw.slots).map(([id, r]) => [
          id,
          { ...r, data: Uint8Array.from(atob(r.base64), (x) => x.charCodeAt(0)) },
        ]),
      ),
    };
  }
  async function fromFile(file) {
    if (file.size > 20 * 1024 * 1024) throw Error('光标图片不能超过 20 MB');
    if (/\.json$/i.test(file.name)) return save(fromPortable(JSON.parse(await file.text())));
    if (!/^image\//.test(file.type)) throw Error('请选择 PNG / WebP / JPG / GIF 图片');
    return save({
      id: newId(),
      name: file.name.replace(/\.[^.]+$/, ''),
      slots: { tap: await toRecord(file) },
    });
  }
  const toRecord = async (file) => ({
    name: file.name.slice(0, 200),
    mime: file.type,
    data: new Uint8Array(await file.arrayBuffer()),
  });

  /* ---- Drawing in the preview ---- */

  /** slot: one of SLOTS; hold: the round head of a classic hold. False when the skin should draw. */
  function draw(c, slot, x, y, w, h, hold = false) {
    const picture = active?.pictures[slot];
    if (!picture || (hold && !active.set.holds)) return false;
    const size = (Math.min(w, h) * active.set.size) / 100;
    c.drawImage(picture, x - size / 2, y - size / 2, size, size);
    return true;
  }

  /* ---- The page in the web settings ---- */

  const builtin = SLOTS.map((_, i) => 'assets/show/cursor' + (i + 1) + '.png');
  async function sample(canvas, set, only) {
    const c = canvas.getContext('2d'),
      slots = only ? SLOTS.filter((s) => s.id === only) : SLOTS,
      cell = canvas.width / slots.length,
      made = set ? await pictures(set).catch(() => ({})) : {};
    c.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < slots.length; i++) {
      const size = Math.min(cell, canvas.height) * 0.86 * ((set?.size || 100) / 160 + 0.375),
        put = (image) =>
          c.drawImage(image, (i + 0.5) * cell - size / 2, (canvas.height - size) / 2, size, size);
      if (made[slots[i].id]) put(made[slots[i].id]);
      else {
        const image = new Image();
        image.onload = () => put(image);
        image.src = builtin[SLOTS.indexOf(slots[i])];
      }
    }
  }
  const page = () => `<div id="cursorLibrary"></div>`;
  function bind(status = () => {}) {
    const box = $('cursorLibrary'),
      e = hooks.esc,
      act = (job) => async () => {
        try {
          await job();
        } catch (err) {
          status(err.message);
        }
      };
    function show() {
      const current = settings().cursorOverride ? settings().cursorSet : '';
      box.innerHTML = `<p class="field-hint">点一张卡片立即使用，预览与试玩同时生效。只改变本机显示，不会修改账号或机台上的装备。</p><div class="cursor-cards"><article class="cursor-card ${settings().cursorOverride ? '' : 'active'}"><button type="button" class="cursor-pick" id="clearWebCursor" aria-pressed="${!settings().cursorOverride}"><canvas width="336" height="84" data-cursor-sample=""></canvas><b>当前皮肤</b></button></article>${list
        .map(
          (x) =>
            `<article class="cursor-card ${x.id === current ? 'active' : ''}"><button type="button" class="cursor-pick" data-cursor-use="${e(x.id)}" aria-pressed="${x.id === current}"><canvas width="336" height="84" data-cursor-sample="${e(x.id)}"></canvas><b>${e(x.name)}</b></button><div class="cursor-actions"><button type="button" data-cursor-edit="${e(x.id)}">编辑</button><button type="button" data-cursor-export="${e(x.id)}">导出</button><button type="button" class="danger-text" data-cursor-remove="${e(x.id)}">删除</button></div></article>`,
        )
        .join(
          '',
        )}<label class="cursor-card cursor-add"><span>＋</span><b>添加光标</b><small>图片，或导出的光标文件</small><input id="cursorFile" type="file" accept="image/*,.json" multiple hidden></label></div><p class="field-hint">官方装备里的光标可在账号中心 → 道具与装扮 → 光标中点“存为本地光标”。</p>`;
      for (const canvas of box.querySelectorAll('[data-cursor-sample]'))
        sample(
          canvas,
          list.find((x) => x.id === canvas.dataset.cursorSample),
        );
      $('clearWebCursor').onclick = act(async () => {
        await use('');
        show();
        status('已恢复当前皮肤光标');
      });
      for (const b of box.querySelectorAll('[data-cursor-use]'))
        b.onclick = act(async () => {
          await use(b.dataset.cursorUse);
          show();
          status('已使用光标：' + settings().cursorName);
        });
      for (const b of box.querySelectorAll('[data-cursor-edit]'))
        b.onclick = () => edit(list.find((x) => x.id === b.dataset.cursorEdit));
      for (const b of box.querySelectorAll('[data-cursor-export]'))
        b.onclick = () => {
          const set = list.find((x) => x.id === b.dataset.cursorExport);
          hooks.download(
            JSON.stringify(portable(set)),
            root.DCProject.fileName(set.name) + '.cursor.json',
            'application/json',
          );
        };
      for (const b of box.querySelectorAll('[data-cursor-remove]'))
        b.onclick = act(async () => {
          if (b.dataset.sure !== '1') {
            b.dataset.sure = '1';
            b.textContent = '确认删除';
            return;
          }
          await remove(b.dataset.cursorRemove);
          show();
          status('光标已删除');
        });
      $('cursorFile').onchange = act(async () => {
        const files = [...$('cursorFile').files];
        let last = null;
        for (const file of files) last = await fromFile(file);
        if (!last) return;
        await use(last.id);
        show();
        status('已添加 ' + files.length + ' 个光标并使用：' + last.name);
      });
    }
    function edit(source) {
      const set = { ...source, slots: { ...source.slots } };
      box.innerHTML = `<div class="cursor-editor"><div class="cursor-editor-head"><button type="button" id="cursorBack">← 返回</button><label class="field">名称<input id="cursorName" maxlength="60" value="${e(set.name)}"></label></div><div class="cursor-slots">${SLOTS.map((s) => `<div class="cursor-slot" style="--slot:${s.color}"><canvas width="168" height="168" data-slot-sample="${s.id}"></canvas><b>${s.name}</b><small data-slot-state="${s.id}"></small><div><label class="button-link">换图<input type="file" accept="image/*" data-slot-file="${s.id}" hidden></label>${s.id === 'tap' ? '' : `<button type="button" data-slot-clear="${s.id}">清除</button>`}</div></div>`).join('')}</div><div class="settings-grid"><label class="field">没有单独图片的种类<select id="cursorDerive">${DERIVE.map(([v, name]) => `<option value="${v}" ${v === set.derive ? 'selected' : ''}>${name}</option>`).join('')}</select></label><label class="field">大小 · %（50—160）<input id="cursorSize" type="number" min="50" max="160" step="1" value="${set.size}"></label><label class="field check-field">经典长条的圆头也使用<input id="cursorHolds" type="checkbox" ${set.holds ? 'checked' : ''}></label></div><div class="modal-actions"><button type="button" id="cursorSave" class="primary">保存并使用</button></div></div>`;
      const update = () => {
        for (const canvas of box.querySelectorAll('[data-slot-sample]'))
          sample(canvas, set, canvas.dataset.slotSample);
        for (const el of box.querySelectorAll('[data-slot-state]'))
          el.textContent = set.slots[el.dataset.slotState]
            ? '单独图片'
            : DERIVE.find(([v]) => v === set.derive)[1];
        for (const el of box.querySelectorAll('[data-slot-clear]'))
          el.disabled = !set.slots[el.dataset.slotClear];
      };
      for (const el of box.querySelectorAll('[data-slot-file]'))
        el.onchange = act(async () => {
          if (!el.files[0]) return;
          const record = await toRecord(el.files[0]);
          trimmed(await decode(record));
          set.slots[el.dataset.slotFile] = record;
          el.value = '';
          update();
        });
      for (const el of box.querySelectorAll('[data-slot-clear]'))
        el.onclick = () => {
          delete set.slots[el.dataset.slotClear];
          update();
        };
      $('cursorDerive').onchange = () => {
        set.derive = $('cursorDerive').value;
        update();
      };
      $('cursorSize').oninput = () => {
        if (!$('cursorSize').value || !$('cursorSize').checkValidity()) return;
        set.size = +$('cursorSize').value;
        update();
      };
      $('cursorBack').onclick = show;
      $('cursorSave').onclick = act(async () => {
        if (!$('cursorSize').checkValidity()) throw Error('光标大小范围为 50—160');
        set.name = $('cursorName').value.trim() || '未命名光标';
        set.holds = $('cursorHolds').checked;
        await save(set);
        await use(set.id);
        show();
        status('光标已保存并使用：' + set.name);
      });
      update();
    }
    show();
  }
  root.DCCursors = {
    SLOTS,
    init,
    refresh,
    use,
    save,
    remove,
    addPicture,
    draw,
    page,
    bind,
    portable,
    fromPortable,
    clear: () => {
      list = [];
      active = null;
    },
    get list() {
      return list;
    },
  };
})(window);
