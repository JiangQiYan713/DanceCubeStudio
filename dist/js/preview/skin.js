/* A safe, declarative subset of Malody 4.x UIS: no skin code is executed. */
(function (root) {
  'use strict';
  const C = root.DCCore,
    decode = (data) => new TextDecoder().decode(data),
    encode = (text) => new TextEncoder().encode(text),
    base = (n) => n.replace(/\\/g, '/').split('/').pop();
  function plistValue(n) {
    if (!n) return null;
    if (n.tagName === 'dict') {
      const r = {},
        cs = [...n.children];
      for (let i = 0; i < cs.length; i += 2) r[cs[i].textContent] = plistValue(cs[i + 1]);
      return r;
    }
    if (n.tagName === 'array') return [...n.children].map(plistValue);
    if (n.tagName === 'true') return true;
    if (n.tagName === 'false') return false;
    if (['integer', 'real'].includes(n.tagName)) return +n.textContent;
    return n.textContent;
  }
  function parsePlist(text) {
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.querySelector('parsererror')) throw Error('main.plist XML 格式无效');
    const obj = plistValue(xml.querySelector('plist')?.firstElementChild);
    if (!obj?.frames) throw Error('图集缺少 frames');
    return obj;
  }
  function parseMui(text) {
    return DCMui.sections(DCMui.parse(text));
  }
  function numbers(s) {
    return (s?.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  }
  function esc(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  }
  async function create(files) {
    const obj = {
      files,
      atlas: null,
      image: null,
      sprites: new Map(),
      cropCache: new Map(),
      script: {},
      title: 'Malody 皮肤',
      supported: true,
    };
    obj.file = (n) => obj.files.find((f) => base(f.name).toLowerCase() === n.toLowerCase());
    obj.rebuild = async function () {
      this.previewAlignment = null;
      this.sprites.clear();
      this.cropCache.clear();
      const web = root.DCSkinFormat?.decode(this.files);
      this.webManifest = web?.manifest || null;
      const p = this.file('main.plist');
      this.atlas = web ? web.atlas : p ? parsePlist(decode(p.data)) : null;
      const mui =
        this.files.find((f) => /script-key-6k\.mui$/i.test(f.name)) ||
        this.files.find((f) => /\.mui$/i.test(f.name));
      this.script = web ? DCMui.sections(web.doc) : mui ? parseMui(decode(mui.data)) : {};
      this.webConfig = web ? web.manifest.webConfig || {} : mui ? DCMui.parse(decode(mui.data)).web : {};
      const meta = this.file('preview.json');
      if (web) this.title = String(web.manifest.title || '网页皮肤');
      else if (meta) {
        try {
          this.title = JSON.parse(decode(meta.data)).title || '自定义皮肤';
        } catch (e) {
          throw Error('preview.json 格式无效');
        }
      }
      const imageFile = this.file(this.atlas?.metadata?.textureFileName || 'main.png');
      this.image = imageFile ? await createImageBitmap(new Blob([imageFile.data])) : null;
      if (!this.image && !this.file('guangbiaoa.png')) throw Error('缺少图集图片或独立光标图片');
      return this;
    };

    obj.config = function (name) {
      return {
        ...(this.script[name.replace(/-\d+$/, '-[1-6]').replace(/-[A-F]$/, '-[A-F]')] || {}),
        ...(this.script[name] || {}),
      };
    };
    obj.hasFrame = function (name) {
      return !!name && !!(this.atlas?.frames?.[name] || this.file(name));
    };
    obj.innerConfig = function (role, position) {
      return { ...this.config(role + '-' + position), ...this.config('inner-' + role + '-' + position) };
    };
    obj.innerPosition = function (role, position, fallback, field = 'pos') {
      return this.position(
        'inner-' + role + '-' + position,
        this.position(role + '-' + position, fallback, field),
        field,
      );
    };
    obj.frame = async function (name) {
      if (this.sprites.has(name)) return this.sprites.get(name);
      const f = this.atlas?.frames?.[name];
      if (f && this.image) {
        const [x, y, w, h] = numbers(f.textureRect),
          rot = f.textureRotated,
          key = [x, y, w, h, rot].join(',');
        let canvas = this.cropCache.get(key);
        if (!canvas) {
          canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (rot) {
            ctx.translate(0, h);
            ctx.rotate(-Math.PI / 2);
            ctx.drawImage(this.image, x, y, h, w, 0, 0, h, w);
          } else ctx.drawImage(this.image, x, y, w, h, 0, 0, w, h);
          this.cropCache.set(key, canvas);
        }
        const [sw, sh] = numbers(f.spriteSourceSize),
          [ox, oy] = numbers(f.spriteOffset);
        const result = { canvas, w, h, sw: sw || w, sh: sh || h, ox: ox || 0, oy: oy || 0 };
        this.sprites.set(name, result);
        return result;
      }
      const file = this.file(name);
      if (file) {
        const bitmap = await createImageBitmap(new Blob([file.data]));
        const result = {
          canvas: bitmap,
          w: bitmap.width,
          h: bitmap.height,
          sw: bitmap.width,
          sh: bitmap.height,
          ox: 0,
          oy: 0,
        };
        this.sprites.set(name, result);
        return result;
      }
      return null;
    };
    obj.draw = function (ctx, name, x, y, width, height, rotation = 0, alpha = 1, style = {}) {
      const f = this.sprites.get(name);
      if (!f) {
        this.frame(name).catch(() => {});
        return false;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      const web = this.webConfig || {};
      ctx.globalAlpha *= (alpha * (web.opacity ?? 100)) / 100;
      ctx.filter =
        Number(web.hue) || Number(web.brightness ?? 100) !== 100 || style.filter
          ? `hue-rotate(${web.hue || 0}deg) brightness(${web.brightness ?? 100}%) ${style.filter || ''}`
          : 'none';
      const sx = width / f.sw,
        sy = height / f.sh;
      if (style.maskRect) {
        const [mx, my, mr, mb] = style.maskRect;
        ctx.beginPath();
        ctx.rect(-width / 2, -height / 2, width, height);
        ctx.rect(
          -width / 2 + (mx / f.sw) * width,
          -height / 2 + (my / f.sh) * height,
          ((mr - mx) / f.sw) * width,
          ((mb - my) / f.sh) * height,
        );
        ctx.clip('evenodd');
      }
      ctx.drawImage(
        f.canvas,
        (-f.sw / 2 + (f.sw - f.w) / 2 + f.ox) * sx,
        (-f.sh / 2 + (f.sh - f.h) / 2 - f.oy) * sy,
        f.w * sx,
        f.h * sy,
      );
      ctx.restore();
      return true;
    };
    obj.ready = async function () {
      await this.rebuild();
      const names = [
        'bg-0.png',
        'guangbiaoa.png',
        'guangbiaob.png',
        'guangbiaoc.png',
        'changtiao.png',
        'COMBO.png',
        'Judge-0.png',
      ];
      for (let i = 0; i < 10; i++) names.push(`combo-${i}.png`);
      for (const position of ['1', '2', '3', '4', '5', '6', ...'ABCDEF']) {
        const inner = /[A-F]/.test(position),
          note = inner ? this.innerConfig('note', position) : this.config('note-' + position),
          hit = inner
            ? { ...this.config('hit-2'), ...this.innerConfig('hit', position) }
            : this.config('hit-' + position);
        for (const key of ['tex', 'tex2', 'tex3', 'tex4', 'tex5']) if (note[key]) names.push(note[key]);
        for (const pattern of [hit.frame, hit.frame2, hit.frame3]) {
          const name = this.animationFrame(pattern, 0);
          if (name) names.push(name);
        }
      }
      if (this.config('_bg-inner').tex) names.push(this.config('_bg-inner').tex);
      await Promise.all([...new Set(names)].map((n) => this.frame(n)));
      if (root.DCPreview?.calibrateSkin) await root.DCPreview.calibrateSkin(this);
      return this;
    };
    obj.drawHold = function (ctx, name, x, y, tx, ty, width) {
      const len = Math.hypot(tx - x, ty - y);
      if (len < 0.01) return true;
      return this.draw(
        ctx,
        name,
        (x + tx) / 2,
        (y + ty) / 2,
        width,
        len,
        Math.atan2(ty - y, tx - x) - Math.PI / 2,
      );
    };
    obj.animationFrame = function (pattern, index) {
      const m = String(pattern || '').match(/^(.+)\/(\d+)-(\d+)$/);
      if (!m) return null;
      return `${m[1]}-${Math.min(+m[3], +m[2] + index)}.png`;
    };
    obj.drawNumber = function (ctx, value, x, y, scale) {
      const cfg = this.config('score-combo'),
        pattern = cfg.frame || 'combo/0-9',
        height = +(cfg.fsize || 31) * scale,
        spacing = (numbers(cfg.pos2)[0] || 0.8) * scale,
        frames = [...value].map((d) => ({ name: this.animationFrame(pattern, +d) }));
      let total = 0,
        loaded = true;
      for (const f of frames) {
        const sprite = this.sprites.get(f.name);
        if (!sprite) {
          this.frame(f.name).catch(() => {});
          loaded = false;
        }
        f.width = sprite ? (height * sprite.sw) / sprite.sh : height * 0.6;
        total += f.width + spacing;
      }
      if (!loaded) return false;
      let left = x - (total - spacing) / 2;
      for (const f of frames) {
        this.draw(ctx, f.name, left + f.width / 2, y, f.width, height);
        left += f.width + spacing;
      }
      return true;
    };
    obj.position = function (name, fallback, field = 'pos', seen = new Set()) {
      const key = name + '.' + field;
      if (seen.has(key)) return fallback;
      seen.add(key);
      const cfg = this.config(name),
        value = cfg[field];
      if (!value) return fallback;
      const ref = value.match(/^([A-Za-z_][\w\-\[\]]*)\s+(.+)$/);
      let origin = [0, 0],
        pair = value;
      if (ref) {
        origin = this.position(ref[1], [0, 0], 'pos', seen);
        pair = ref[2];
      }
      const values = pair.split(',');
      if (values.length !== 2) return fallback;
      const parse = (text, dimension) => {
        const compact = text.replace(/\s/g, ''),
          m = compact.match(
            /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(%|px)?(?:([+-])((?:\d+(?:\.\d*)?|\.\d+))(px|%)?)?$/,
          );
        if (!m) return null;
        let v = +m[1];
        if (m[2] === '%') v = (v / 100 - 0.5) * dimension;
        if (m[3]) v += (m[3] === '-' ? -1 : 1) * +m[4] * (m[5] === '%' ? dimension / 100 : 1);
        return v;
      };
      const x = parse(values[0], 680),
        y = parse(values[1], 745);
      return x !== null && y !== null ? [origin[0] + x, origin[1] - y] : fallback;
    };

    return obj.ready();
  }
  async function defaultFiles() {
    const names = ['example.jpg', 'main.plist', 'main.png', 'Mask.png', 'preview.json', 'script-key-6K.mui'];
    return Promise.all(
      names.map(async (name) => {
        const r = await fetch('assets/skin/' + encodeURIComponent(name));
        if (!r.ok) throw Error('无法读取皮肤文件 ' + name);
        return { name, data: new Uint8Array(await r.arrayBuffer()) };
      }),
    );
  }
  function role(name, skin) {
    const n = base(name);
    const map = {
      'dc-skin.json':
        '网页皮肤主配置。用 JSON 保存图集矩形、定位偏移、组件及网页显示参数；在网页组件表单修改，Malody 文件在兼容导出时生成。',
      'main.png': '共享 RGBA 图集；当前原包为 3542 × 3542。替换整图应保持尺寸和排版，或同步修改 main.plist。',
      'main.plist':
        'TexturePacker format 3 的 XML 索引。textureRect 是矩形；textureRotated 表示旋转；spriteSourceSize / spriteOffset 用于还原裁边。',
      'script-key-6K.mui':
        'Malody 4.x UIS 六键布局。当前包 note 的 tex/tex2/tex3/tex4 对应普通光标/长条主体/灰色尾端/同型双押黄色光标；pos / pos2 为起点与终点，size 为尺寸。',
      'preview.json': '皮肤元信息 JSON：title、desc、cover、version；cover 指向包内封面。保留 UTF-8 编码。',
      'Mask.png':
        '透明遮罩，原包 2700 × 972；由 UIS _Mask 组件引用。保留 Alpha，替换时核对脚本尺寸与遮盖范围。',
      'example.jpg': '皮肤选择封面，当前 500 × 500。由 preview.json.cover 引用；不会作为游戏背景。',
    };
    return (
      map[n] ||
      (/\.png$/i.test(n)
        ? '独立 PNG 素材。建议保持原尺寸、透明通道和文件名；尺寸由 UIS 或图集控制。'
        : '资源原样保留。当前网页不执行外部皮肤脚本。')
    );
  }
  async function openTool(current, api) {
    let draft = await create(
        root.DCSkinFormat.webFiles(current).map((f) => ({ name: f.name, data: f.data.slice() })),
      ),
      selected = draft.files.findIndex((f) => base(f.name) === 'dc-skin.json'),
      spriteName = '',
      edited = false;
    let assetRun = 0;
    /* 6.18.7: the bar says whether the draft has changes not yet applied. */
    const markEdited = (on = true) => {
      edited = on;
      const el = document.getElementById('skinState');
      if (el) {
        el.textContent = on ? '有未应用的修改' : '未修改';
        el.classList.toggle('changed', on);
      }
    };
    const assetImages = new WeakMap();
    api.openModal(
      `<div class="modal-heading"><h3>◈ 网页皮肤工坊 <span class="tiny-tag">JSON · ZIP</span></h3><button data-close aria-label="关闭">×</button></div><div class="skin-bar"><div class="skin-now"><small>当前草稿</small><b>${esc(draft.title)}</b><span id="skinState" class="skin-state">未修改</span></div><div class="skin-toolbar"><button id="skinImportBtn">导入 ZIP / MSZ</button><details class="skin-more"><summary>导出与下载</summary><div class="skin-tool-group" role="group" aria-label="导出与下载"><button id="skinExportBtn">导出网页 ZIP</button><button id="skinMalodyExport">导出 Malody…</button><button id="skinDefaultDownload">下载默认原包</button></div></details><button id="skinApplyBtn" class="primary skin-apply">应用到网页</button></div></div><nav class="skin-views" role="tablist" aria-label="工坊分区">${[
        ['files', '① 文件'],
        ['edit', '② 编辑'],
        ['art', '③ 贴图与颜色'],
      ]
        .map(([v, n]) => `<button type="button" role="tab" data-skin-view="${v}">${n}</button>`)
        .join(
          '',
        )}</nav><div class="skin-workspace" data-view="edit"><section class="skin-pane skin-pane-files" data-pane="files"><h4>文件</h4><nav id="skinFiles" class="skin-files"></nav><p class="field-hint">先改 dc-skin.json 的组件，或选一张贴图替换；改好后点「应用到网页」在预览里试用。原包作者署名与说明会保留。</p></section><section class="skin-pane skin-pane-edit" data-pane="edit"><div class="skin-editor" id="skinEditor"></div></section><aside class="skin-pane skin-parameters" data-pane="art"><section class="skin-card"><h4>图集</h4><label class="field">图集元素<select id="spriteSelect"><option value="">整张图片</option></select></label><button id="skinAtlasBtn" class="wide">打开合并图集，查看元素边界</button><div id="spriteInfo"></div><p id="atlasHoverInfo" class="atlas-hover-info" role="status">悬停图集可查看元素名称、序号与定位点</p><p>dc-skin.json 保存图集边界、组件与显示参数；导出 Malody 时再生成 UIS / PLIST。pos 是 UIS 中心坐标，正 Y 朝上；网页不执行 UIS 动画表达式，未模拟的字段原样导出。</p></section><section class="skin-card"><h4>网页显示参数</h4><p>只影响本网页的显示，不改写原图。可只存在本机，或作为文件末尾注释随包导出。</p><label class="range-field">网页色相<input id="webHue" type="range" min="-180" max="180" value="0"></label><label class="range-field">网页亮度<input id="webBrightness" type="range" min="0" max="200" value="100"></label><label class="range-field">网页不透明度<input id="webOpacity" type="range" min="0" max="100" value="100"></label><button id="webSaveConfig" class="wide">保存网页显示参数</button></section><section class="skin-card"><h4>改图片颜色</h4><p>写进当前所选的 PNG；选了图集元素时只改那个元素的矩形。</p><label class="range-field">色相 <output id="skinHueValue">0°</output><input id="skinHue" type="range" min="-180" max="180" value="0"></label><label class="range-field">亮度 <output id="skinLightValue">100%</output><input id="skinLight" type="range" min="0" max="200" value="100"></label><button id="skinBakeBtn" class="wide">写入图片修改</button></section></aside></div><details class="skin-specs"><summary>原包规格、来源与兼容说明</summary><p class="modal-footnote">当前皮肤：${esc(draft.title)}。原包含“禁售卖、禁二改”说明，下载与导出会保留说明和署名。<a href="https://m.mugzone.net/wiki/1778" target="_blank" rel="noopener">Malody 4.x UIS 官方文档 ↗</a> · <a href="https://gitee.com/mugzone/documents/tree/main/Creator/Skin" target="_blank" rel="noopener">Malody V 皮肤文档 ↗</a><br>官方文档本次无法在线读取；以下是按上传包实际结构核验的规格，不代表官方通用限制。此包属于 4.x UIS，不转换为 V 的 Lua 皮肤。</p><table><thead><tr><th>文件</th><th>作用与规格要求</th></tr></thead><tbody>${draft.files.map((f) => `<tr><td>${esc(base(f.name))}</td><td>${esc(role(f.name, draft))}</td></tr>`).join('')}</tbody></table></details>`,
      true,
    );
    const $ = (id) => document.getElementById(id);
    /* 6.18.7: on a narrow screen one part at a time (文件 / 编辑 / 贴图与颜色); wide screens show all three. */
    function view(name) {
      const w = document.querySelector('.skin-workspace');
      if (!w) return;
      w.dataset.view = name;
      for (const b of document.querySelectorAll('[data-skin-view]'))
        b.setAttribute('aria-selected', String(b.dataset.skinView === name));
    }
    for (const b of document.querySelectorAll('[data-skin-view]')) b.onclick = () => view(b.dataset.skinView);
    for (const b of document.querySelectorAll('.skin-tool-group button'))
      b.addEventListener('click', () => (b.closest('details').open = false));
    view('edit');
    function paintList() {
      // 6.17.13: a small tag per file type in the list (JSON, PNG, …).
      const kindOf = (name) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '?').slice(0, 5).toUpperCase();
      $('skinFiles').innerHTML = draft.files
        .map((f, i) => ({ f, i }))
        .sort((a, b) => (base(a.f.name) === 'dc-skin.json' ? -1 : base(b.f.name) === 'dc-skin.json' ? 1 : 0))
        .map(
          ({ f, i }) =>
            `<button data-file="${i}" class="${i === selected ? 'active' : ''}" title="${esc(f.name)}"><i data-kind="${esc(kindOf(f.name))}">${esc(kindOf(f.name))}</i><span>${esc(base(f.name))}</span></button>`,
        )
        .join('');
      $('skinFiles')
        .querySelectorAll('button')
        .forEach(
          (b) =>
            (b.onclick = () => {
              selected = +b.dataset.file;
              spriteName = '';
              $('spriteSelect').value = '';
              showFile();
              view('edit');
            }),
        );
      $('spriteSelect').innerHTML =
        '<option value="">整张图片</option>' +
        Object.keys(draft.atlas?.frames || {})
          .map((n) => `<option>${esc(n)}</option>`)
          .join('');
    }
    async function showFile() {
      paintList();
      $('spriteSelect').value = spriteName;
      const f = draft.files[selected],
        textFile = /\.(mui|plist|json|txt)$/i.test(f.name);
      $('skinEditor').innerHTML =
        `<h4>${esc(base(f.name))}</h4><p>${esc(role(f.name, draft))}</p>${textFile ? `<textarea id="skinSource" spellcheck="false" aria-label="皮肤源文件"></textarea><div class="modal-actions"><button id="skinSaveText">保存文件修改</button></div>` : `<div class="skin-asset-preview"><canvas id="skinAssetCanvas"></canvas></div><div class="modal-actions"><button id="skinReplaceBtn">替换此素材</button></div>`}`;
      if (textFile) {
        if (/\.mui$/i.test(f.name) || base(f.name) === 'dc-skin.json') {
          showMuiForm(f);
          return;
        }
        $('skinSource').value = decode(f.data);
        $('skinSaveText').onclick = async () => {
          try {
            const data = encode($('skinSource').value);
            if (/\.json$/i.test(f.name)) JSON.parse(decode(data));
            if (/\.plist$/i.test(f.name)) parsePlist(decode(data));
            const old = f.data;
            f.data = data;
            try {
              await draft.ready();
            } catch (e) {
              f.data = old;
              await draft.ready();
              throw e;
            }
            markEdited();
            api.toast('文件修改已写入草稿，点击应用到网页或导出');
            showFile();
          } catch (e) {
            api.toast(e.message);
          }
        };
      } else {
        await drawAsset();
        $('skinReplaceBtn').onclick = () => {
          const input = $('skinReplaceFile');
          input.accept = 'image/*';
          input.onchange = async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            try {
              const bitmap = await createImageBitmap(file),
                oldImage = await createImageBitmap(new Blob([f.data]));
              if (
                base(f.name) === 'main.png' &&
                (bitmap.width !== oldImage.width || bitmap.height !== oldImage.height)
              )
                throw Error(`图集整图需为 ${oldImage.width} × ${oldImage.height}，或先更新 plist`);
              f.data = new Uint8Array(await file.arrayBuffer());
              await draft.ready();
              markEdited();
              await showFile();
              api.toast('素材已替换到草稿');
            } catch (e) {
              api.toast(e.message);
            }
          };
          input.click();
        };
      }
    }
    function showMuiForm(file) {
      const website = base(file.name) === 'dc-skin.json';
      let doc = website
          ? root.DCSkinFormat.docOf(JSON.parse(decode(file.data)))
          : DCMui.parse(decode(file.data)),
        chosen = doc.nodes.findIndex((n) => n.kind === 'section');
      if (chosen < 0) chosen = 0;
      $('skinEditor').innerHTML =
        `<h4>${website ? '网页组件配置' : esc(base(file.name))} · 表单编辑</h4><p class="field-hint">选择组件后修改键值。勾选可选项才写入文件；必填项采用当前网页预览约束。继承组（例如 note-[1-6]）先应用，单轨字段再覆盖。未知字段与动作表达式保留。</p><label class="field">组件 / 继承组<select id="muiSection"></select></label><div id="muiProperties"></div><div class="modal-actions"><button id="muiSave" class="primary">校验并保存配置</button><button id="muiNormalize">整理注释至文件末尾</button></div><p id="muiErrors" role="status"></p><details><summary>高级源码（保留扩展字段）</summary><textarea id="muiRaw" spellcheck="false" aria-label="JSON / MUI 高级源码"></textarea><button id="muiReadRaw">从源码更新表单</button></details><details class="skin-format-notes"><summary>字段类型与 Malody 兼容说明</summary><h4>文档与类型说明</h4><p class="field-hint">string 文本 / integer 整数 / float 小数 / boolean true 或 false；坐标、帧集为固定格式字符串。原包 @texpack / @version、动作与未知字段会保留。网页只校验受支持的 UIS 4.x 子集，未将它声明为完整官方规范。</p><p class="field-hint">size：宽,高；pos：50%+10,50%-20 或 press-1 0,0；frame：HitFX/0-31 / combo/0-9；color：R,G,B,A。tex4 在本网页按 DanceCube 同型双押规则切换。num 帧不作为 Combo 字体。</p><p><a href="https://m.mugzone.net/wiki/1778" target="_blank" rel="noopener">官方皮肤文档 ↗</a> · <a href="https://m.mugzone.net/wiki/2285" target="_blank" rel="noopener">官方 UIS 文档入口 ↗</a></p><p class="field-hint">官方页面当前返回访问错误；上述类型与格式按此包已核验结构实现，未核验属性可在高级源码中编辑。</p></details>`;
      const options = doc.nodes
        .map((n, i) =>
          n.props
            ? `<option value="${i}">${esc(n.name)}${n.kind === 'motion' ? ' · 动作' : ''}</option>`
            : '',
        )
        .join('');
      $('muiSection').innerHTML = options;
      $('muiSection').value = chosen;
      function syncRaw() {
        doc.web = { ...draft.webConfig };
        $('muiRaw').value = website
          ? JSON.stringify(
              { ...draft.webManifest, configuration: root.DCSkinFormat.typed(doc), webConfig: doc.web },
              null,
              2,
            )
          : DCMui.serialize(doc);
      }
      function capture() {
        const n = doc.nodes[chosen];
        for (const row of [...$('muiProperties').querySelectorAll('[data-mui-row]')]) {
          const key = row.dataset.muiRow,
            on = row.querySelector('[data-mui-enabled]'),
            input = row.querySelector('[data-mui-value]');
          if (on.checked) n.props[key] = input.value;
          else delete n.props[key];
        }
      }
      function render() {
        const n = doc.nodes[chosen];
        if (!n?.props) return;
        const isMotion = n.kind === 'motion',
          required = DCMui.required(n),
          suggest = isMotion
            ? []
            : /^note-/.test(n.name)
              ? [
                  'type',
                  'anchor',
                  'tex',
                  'tex2',
                  'tex3',
                  'tex4',
                  'size',
                  'pos',
                  'pos2',
                  'toggle',
                  'rotate',
                  'opacity',
                  'zindex',
                ]
              : /^(hit|press|judge)-/.test(n.name)
                ? [
                    'type',
                    'anchor',
                    'frame',
                    'frame2',
                    'frame3',
                    'size',
                    'pos',
                    'rotate',
                    'interval',
                    'opacity',
                    'zindex',
                  ]
                : /^score-/.test(n.name)
                  ? ['type', 'anchor', 'frame', 'fsize', 'pos', 'pos2', 'opacity', 'zindex']
                  : ['anchor', 'tex', 'size', 'pos', 'rotate', 'opacity', 'zindex'];
        const keys = [...new Set([...Object.keys(n.props), ...required, ...suggest])];
        $('muiProperties').innerHTML = keys
          .map((key) => {
            const present = key in n.props,
              spec = isMotion
                ? { type: 'string', label: '动作表达式（保留原格式）' }
                : DCMui.spec(key, n.props[key]),
              value = n.props[key] ?? spec.default ?? '',
              req = required.includes(key),
              type = spec.type === 'integer' || spec.type === 'float' ? 'number' : 'text';
            return `<div class="mui-property" data-mui-row="${esc(key)}"><label><input type="checkbox" data-mui-enabled ${present || req ? 'checked' : ''} ${req ? 'disabled' : ''}> ${esc(key)} <small>${req ? '必填' : '可选'} · ${spec.type}</small></label><span>${esc(spec.label)}</span>${spec.type === 'boolean' ? `<select data-mui-value ${present || req ? '' : 'disabled'}><option ${value === 'true' ? 'selected' : ''}>true</option><option ${value === 'false' ? 'selected' : ''}>false</option></select>` : `<input data-mui-value type="${type}" ${type === 'number' ? `step="${spec.type === 'integer' ? '1' : 'any'}"` : ''} value="${esc(value)}" ${present || req ? '' : 'disabled'} aria-label="${esc(n.name + '.' + key)}">`}<small data-mui-error></small></div>`;
          })
          .join('');
        for (const row of [...$('muiProperties').querySelectorAll('[data-mui-row]')]) {
          const key = row.dataset.muiRow,
            on = row.querySelector('[data-mui-enabled]'),
            input = row.querySelector('[data-mui-value]');
          const update = () => {
            input.disabled = !on.checked;
            const error = !isMotion && on.checked ? DCMui.validateValue(key, input.value) : null;
            row.querySelector('[data-mui-error]').textContent = error || '';
            input.setAttribute('aria-invalid', error ? 'true' : 'false');
            capture();
            syncRaw();
          };
          on.onchange = update;
          input.oninput = update;
        }
        syncRaw();
      }
      $('muiSection').onchange = (e) => {
        capture();
        chosen = +e.target.value;
        render();
      };
      $('muiNormalize').onclick = () => {
        capture();
        syncRaw();
        api.toast('注释已统一整理到文件末尾，点击保存写入草稿');
      };
      $('muiReadRaw').onclick = async () => {
        try {
          if (website) {
            const data = encode($('muiRaw').value);
            root.DCSkinFormat.decode([{ name: 'dc-skin.json', data }]);
            const old = file.data;
            file.data = data;
            try {
              await draft.ready();
            } catch (error) {
              file.data = old;
              await draft.ready();
              throw error;
            }
            markEdited();
          }
          doc = website
            ? root.DCSkinFormat.docOf(JSON.parse($('muiRaw').value))
            : DCMui.parse($('muiRaw').value);
          const errors = DCMui.validate(doc);
          if (errors.length) throw Error(errors[0]);
          chosen = doc.nodes.findIndex((n) => n.kind === 'section');
          $('muiSection').innerHTML = doc.nodes
            .map((n, i) => (n.props ? `<option value="${i}">${esc(n.name)}</option>` : ''))
            .join('');
          $('muiSection').value = chosen;
          render();
        } catch (e) {
          $('muiErrors').textContent = e.message;
        }
      };
      $('muiSave').onclick = async () => {
        capture();
        const errors = DCMui.validate(doc);
        $('muiErrors').textContent = errors.join('；');
        if (errors.length) {
          api.toast('请修正类型或必填配置');
          return;
        }
        const old = file.data;
        try {
          doc.web = { ...draft.webConfig };
          if (!website) file.data = encode(DCMui.serialize(doc));
          root.DCSkinFormat.update(draft, doc);
          await draft.ready();
          markEdited();
          syncRaw();
          api.toast('配置已校验并写入草稿；点击应用到网页或导出生效');
        } catch (e) {
          file.data = old;
          await draft.ready();
          $('muiErrors').textContent = e.message;
        }
      };
      render();
    }

    async function drawAsset() {
      const f = draft.files[selected],
        run = ++assetRun,
        focused = spriteName,
        cv = $('skinAssetCanvas');
      if (!cv) return;
      let frame;
      if (focused) {
        frame = await draft.frame(focused);
        $('spriteInfo').textContent =
          focused + ' · 源尺寸 ' + frame?.sw + ' × ' + frame?.sh + ' · 裁边 ' + frame?.w + ' × ' + frame?.h;
      } else {
        $('spriteInfo').textContent = '';
        try {
          let bitmap = assetImages.get(f.data);
          if (!bitmap) {
            bitmap =
              base(f.name) === base(draft.atlas?.metadata?.textureFileName || 'main.png')
                ? draft.image
                : await createImageBitmap(new Blob([f.data]));
            assetImages.set(f.data, bitmap);
          }
          frame = { canvas: bitmap, w: bitmap.width, h: bitmap.height, sw: bitmap.width, sh: bitmap.height };
        } catch (error) {
          return;
        }
      }
      if (!frame || run !== assetRun || !cv.isConnected) return;
      cv.width = frame.sw;
      cv.height = frame.sh;
      const c = cv.getContext('2d'),
        atlas = base(f.name) === base(draft.atlas?.metadata?.textureFileName || 'main.png'),
        boxes = atlas ? root.DCSkinFormat.boxes(draft.atlas) : [],
        index = boxes.findIndex((b) => b.name === focused);
      let hovered = null;
      function paint() {
        c.clearRect(0, 0, cv.width, cv.height);
        c.save();
        c.filter = `hue-rotate(${$('skinHue').value}deg) brightness(${$('skinLight').value}%)`;
        const ox = (frame.sw - frame.w) / 2 + (frame.ox || 0),
          oy = (frame.sh - frame.h) / 2 - (frame.oy || 0);
        c.drawImage(frame.canvas, ox, oy, frame.w, frame.h);
        c.restore();
        const scale = cv.width / Math.max(200, cv.getBoundingClientRect().width || 500),
          outline = (b, label) => {
            c.save();
            c.lineWidth = 3 * scale;
            c.strokeStyle = '#000';
            c.strokeRect(b.x, b.y, b.w, b.h);
            c.lineWidth = scale;
            c.strokeStyle = hovered?.name === b.name ? '#64fff1' : '#fff';
            c.strokeRect(b.x, b.y, b.w, b.h);
            const [x, y] = b.pivot,
              arm = 5 * scale;
            c.beginPath();
            c.moveTo(x - arm, y);
            c.lineTo(x + arm, y);
            c.moveTo(x, y - arm);
            c.lineTo(x, y + arm);
            c.stroke();
            c.font = 10 * scale + 'px monospace';
            c.fillStyle = '#fff';
            c.strokeStyle = '#000';
            c.lineWidth = 2 * scale;
            c.strokeText(label, b.x + 3 * scale, b.y + 12 * scale);
            c.fillText(label, b.x + 3 * scale, b.y + 12 * scale);
            c.restore();
          };
        if (focused)
          outline(
            { name: focused, x: ox, y: oy, w: frame.w, h: frame.h, pivot: [frame.sw / 2, frame.sh / 2] },
            String(index + 1),
          );
        else for (const box of boxes) outline(box, String(box.index));
      }
      const info = (box) => {
        $('atlasHoverInfo').textContent = box
          ? '#' +
            box.index +
            ' · ' +
            box.name +
            ' | 边界 ' +
            [box.x, box.y, box.w, box.h].join(', ') +
            ' | 定位点 ' +
            box.pivot.map((x) => +x.toFixed(2)).join(', ')
          : '白框为裁切边界，准心为恢复原尺寸后的定位点；数字对应元素序号。';
      };
      paint();
      info(focused ? boxes[index] : null);
      cv.onpointermove = (event) => {
        if (focused) return;
        const r = cv.getBoundingClientRect(),
          x = ((event.clientX - r.left) / r.width) * cv.width,
          y = ((event.clientY - r.top) / r.height) * cv.height,
          next = boxes
            .filter((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
            .sort((a, b) => a.w * a.h - b.w * b.h)[0];
        if (next?.name === hovered?.name) return;
        hovered = next;
        paint();
        info(next);
      };
      cv.onpointerleave = () => {
        if (focused) return;
        hovered = null;
        paint();
        info(null);
      };
    }

    $('spriteSelect').onchange = async (e) => {
      spriteName = e.target.value;
      if (spriteName) selected = draft.files.findIndex((f) => base(f.name) === 'dc-skin.json');
      await showFile();
    };
    for (const id of ['skinHue', 'skinLight'])
      $(id).oninput = () => {
        $('skinHueValue').textContent = $('skinHue').value + '°';
        $('skinLightValue').textContent = $('skinLight').value + '%';
        drawAsset();
      };
    $('skinBakeBtn').onclick = async () => {
      const f = draft.files[selected];
      if (!/\.png$/i.test(f.name)) {
        api.toast('请选择 PNG 图片');
        return;
      }
      try {
        const bitmap = await createImageBitmap(new Blob([f.data])),
          cv = document.createElement('canvas');
        cv.width = bitmap.width;
        cv.height = bitmap.height;
        const ctx = cv.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        ctx.filter = `hue-rotate(${$('skinHue').value}deg) brightness(${$('skinLight').value}%)`;
        if (spriteName && draft.atlas?.frames[spriteName]) {
          const p = draft.atlas.frames[spriteName],
            [x, y, w, h] = numbers(p.textureRect),
            sw = p.textureRotated ? h : w,
            sh = p.textureRotated ? w : h;
          ctx.clearRect(x, y, sw, sh);
          ctx.drawImage(bitmap, x, y, sw, sh, x, y, sw, sh);
        } else {
          ctx.clearRect(0, 0, cv.width, cv.height);
          ctx.drawImage(bitmap, 0, 0);
        }
        const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        f.data = new Uint8Array(await blob.arrayBuffer());
        $('skinHue').value = 0;
        $('skinLight').value = 100;
        $('skinHueValue').textContent = '0°';
        $('skinLightValue').textContent = '100%';
        await draft.ready();
        markEdited();
        showFile();
        api.toast('图片修改已写入皮肤草稿');
      } catch (e) {
        api.toast('图片修改失败：' + e.message);
      }
    };
    $('skinAtlasBtn').onclick = () => {
      selected = draft.files.findIndex(
        (f) => base(f.name) === base(draft.atlas?.metadata?.textureFileName || 'main.png'),
      );
      if (selected < 0) {
        api.toast('当前皮肤使用独立贴图，未提供合并图集');
        return;
      }
      spriteName = '';
      showFile();
      view('edit');
    };
    $('skinDefaultDownload').onclick = async () => {
      try {
        const r = await fetch('assets/default-skin.zip');
        if (!r.ok) throw Error('下载失败');
        api.download(await r.blob(), 'DanceCube_Default_Skin_Original.zip');
      } catch (e) {
        api.toast(e.message);
      }
    };
    $('skinExportBtn').onclick = () => {
      try {
        api.download(C.zipStore(root.DCSkinFormat.webFiles(draft)), 'DanceCube_Web_Skin.zip');
        api.toast('已导出网页 JSON / ZIP 贴图包');
      } catch (error) {
        api.toast(error.message);
      }
    };
    $('skinMalodyExport').onclick = () => {
      const dialog = document.createElement('dialog');
      dialog.className = 'skin-compat-dialog';
      const m = root.DCSkinFormat.manifest(draft);
      dialog.innerHTML = `<div class="modal-heading"><h3>Malody UIS 兼容导出</h3><button type="button" data-dismiss>×</button></div><form class="modal-content" id="skinCompatForm"><p>以下设置仅用于本次导出。网页 JSON 保留为本站格式；生成 Malody 4.x 的 MUI、PLIST 与 preview.json，不转换为 Lua 皮肤。</p><div class="settings-grid"><label class="field">文本编码<select id="compatEncoding"><option value="utf8">UTF-8</option><option value="bom">UTF-8 + BOM</option></select></label><label class="field">换行<select id="compatEol"><option value="lf">LF</option><option value="crlf">CRLF</option></select></label><label class="field">压缩包扩展名<select id="compatExtension"><option value="msz">.msz</option><option value="zip">.zip</option></select></label></div><label class="check-line"><input id="compatWeb" type="checkbox"> 将网页显示参数作为末尾注释保留</label><details><summary>高级：本次导出的 MUI 源码与内部文件设置</summary><p class="field-hint">图集定位会转换为 main.plist；组件、继承和动作会转换为 UIS。此处修改仅影响导出文件，不会覆盖网页草稿。</p><textarea id="compatMui" spellcheck="false"></textarea></details><p id="compatError" role="status"></p><div class="modal-actions"><button type="button" data-dismiss>取消</button><button type="submit" class="primary">生成 Malody 皮肤包</button></div></form>`;
      document.body.append(dialog);
      dialog.querySelector('#compatMui').value = DCMui.serialize(root.DCSkinFormat.docOf(m));
      const close = () => {
        dialog.close();
        dialog.remove();
      };
      dialog.querySelectorAll('[data-dismiss]').forEach((b) => (b.onclick = close));
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
      dialog.querySelector('form').onsubmit = (event) => {
        event.preventDefault();
        try {
          const files = root.DCSkinFormat.malodyFiles(draft, {
            bom: dialog.querySelector('#compatEncoding').value === 'bom',
            lineEnding: dialog.querySelector('#compatEol').value,
            includeWeb: dialog.querySelector('#compatWeb').checked,
            muiSource: dialog.querySelector('#compatMui').value,
          });
          api.download(
            C.zipStore(files),
            'DanceCube_Malody_Skin.' + dialog.querySelector('#compatExtension').value,
          );
          close();
          api.toast('已生成 Malody 兼容包');
        } catch (error) {
          dialog.querySelector('#compatError').textContent = error.message;
        }
      };
      dialog.showModal();
    };

    $('skinApplyBtn').onclick = async () => {
      try {
        await draft.ready();
        await api.saveSkin(draft.files);
        await api.onApplied(draft);
        markEdited(false);
        api.toast('皮肤已应用并保存到本机');
      } catch (e) {
        api.toast('应用失败：' + e.message);
      }
    };
    $('skinImportBtn').onclick = () => {
      const input = $('skinFile');
      input.onchange = async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
          if (file.size > 70 * 1024 * 1024) throw Error('皮肤包不能超过 70 MB');
          const files = await C.unzip(await file.arrayBuffer());
          const next = await create(files);
          draft = await create(root.DCSkinFormat.webFiles(next));
          selected = draft.files.findIndex((f) => base(f.name) === 'dc-skin.json');
          spriteName = '';
          for (const [id, key, def] of [
            ['webHue', 'hue', 0],
            ['webBrightness', 'brightness', 100],
            ['webOpacity', 'opacity', 100],
          ])
            $(id).value = draft.webConfig?.[key] ?? def;
          markEdited();
          showFile();
          api.toast('皮肤已载入草稿，点击应用到网页生效');
        } catch (e) {
          api.toast('导入失败：' + e.message);
        }
      };
      input.click();
    };
    for (const [id, key, def] of [
      ['webHue', 'hue', 0],
      ['webBrightness', 'brightness', 100],
      ['webOpacity', 'opacity', 100],
    ])
      $(id).value = draft.webConfig?.[key] ?? def;
    $('webSaveConfig').onclick = async () => {
      try {
        const doc = root.DCSkinFormat.docOf(draft.webManifest);
        doc.web = {
          ...doc.web,
          hue: +$('webHue').value,
          brightness: +$('webBrightness').value,
          opacity: +$('webOpacity').value,
        };
        root.DCSkinFormat.update(draft, doc);
        await draft.ready();
        markEdited();
        showFile();
        api.toast('网页参数已保存至 JSON 草稿；应用后在本机保留');
      } catch (error) {
        api.toast(error.message);
      }
    };
    await showFile();
  }
  root.DCSkin = { create, defaultFiles, parsePlist, parseMui, openTool };
})(window);
