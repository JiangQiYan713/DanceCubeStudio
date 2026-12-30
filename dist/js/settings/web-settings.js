/* Local website presentation, media cache and portable settings. */
'use strict';
(function (root) {
  const S = root.DCSettings,
    $ = (id) => document.getElementById(id),
    clone = (x) => JSON.parse(JSON.stringify(x));
  let hooks,
    backgroundRecord = null,
    cursorRecord = null,
    soundRecord = null,
    cursorImage = null,
    cursorPixels = null,
    cursorSupports = new Map(),
    backgroundURL = '',
    cursorURL = '',
    signature = '',
    generation = 0,
    defaultRecords = {},
    mutationRunning = false,
    pointerBound = false;
  function readMedia(raw = {}) {
    const records = {};
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw Error('配置媒体格式无效');
    for (const key of ['background', 'cursor', 'beatSound']) {
      const item = raw[key];
      if (item === undefined) continue;
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.mime !== 'string' ||
        !/^(image|video|audio)\/[a-z0-9.+-]+$/i.test(item.mime) ||
        (key === 'cursor' && !item.mime.startsWith('image/')) ||
        (key === 'beatSound' && !item.mime.startsWith('audio/')) ||
        (key === 'background' && !/^(image|video)\//.test(item.mime)) ||
        typeof item.base64 !== 'string'
      )
        throw Error('配置媒体类型无效');
      const base64 = item.base64.replace(/\s+/g, '');
      if (!base64 || !/^(?:[a-z0-9+/]{4})*(?:[a-z0-9+/]{2}==|[a-z0-9+/]{3}=)?$/i.test(base64))
        throw Error('配置媒体 base64 无效');
      records[key] = {
        name: String(item.name || key).slice(0, 200),
        mime: item.mime,
        data: Uint8Array.from(atob(base64), (x) => x.charCodeAt(0)),
      };
    }
    return records;
  }
  function mediaRef(record) {
    return record
      ? {
          name: record.name,
          mime: record.mime,
          size: record.data.length,
          crc32: root.DCCore.crc32(record.data).toString(16).padStart(8, '0'),
        }
      : null;
  }
  function matchesRef(record, ref) {
    if (ref === undefined) return !!record;
    if (
      !ref ||
      typeof ref !== 'object' ||
      !Number.isSafeInteger(ref.size) ||
      ref.size < 0 ||
      typeof ref.crc32 !== 'string' ||
      !/^[a-f0-9]{8}$/i.test(ref.crc32)
    )
      throw Error('配置媒体校验信息无效');
    const actual = mediaRef(record);
    return !!actual && actual.size === ref.size && actual.crc32 === ref.crc32.toLowerCase();
  }
  function validateRefs(records, refs = {}) {
    if (!refs || typeof refs !== 'object' || Array.isArray(refs)) throw Error('配置媒体校验信息无效');
    for (const key of ['background', 'cursor', 'beatSound'])
      if (records[key] && Object.hasOwn(refs, key) && !matchesRef(records[key], refs[key]))
        throw Error(
          (key === 'background' ? '背景' : key === 'beatSound' ? '节拍音' : '光标') +
            '媒体与配置校验信息不匹配',
        );
  }
  async function loadImage(record, label) {
    if (!record?.data?.length) throw Error(label + '为空');
    const url = URL.createObjectURL(new Blob([record.data], { type: record.mime }));
    try {
      const image = await new Promise((resolve, reject) => {
        const img = new Image(),
          timer = setTimeout(() => finish(Error(label + '读取超时，请重新导入')), 6000);
        let done = false;
        function finish(error) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          img.onload = img.onerror = null;
          if (error) {
            try {
              img.src = '';
            } catch (e) {}
            reject(error);
          } else resolve(img);
        }
        img.onload = () =>
          finish(
            (img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0
              ? null
              : Error(label + '尺寸无效'),
          );
        img.onerror = () => finish(Error(label + '无法解码为图片'));
        try {
          img.src = url;
        } catch (err) {
          finish(err);
        }
      });
      return { image, url };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
  async function prepareCursor(record) {
    const stage = await loadImage(record, '光标图片');
    stage.record = record;
    stage.pixels = null;
    stage.supports = new Map();
    try {
      const cv = document.createElement('canvas'),
        scale = Math.min(1, 256 / Math.max(stage.image.naturalWidth, stage.image.naturalHeight));
      cv.width = Math.max(1, Math.round(stage.image.naturalWidth * scale));
      cv.height = Math.max(1, Math.round(stage.image.naturalHeight * scale));
      const cx = cv.getContext('2d');
      cx.drawImage(stage.image, 0, 0, cv.width, cv.height);
      const rgba = cx.getImageData(0, 0, cv.width, cv.height).data;
      stage.pixels = [];
      for (let y = 0; y < cv.height; y++)
        for (let x = 0; x < cv.width; x++)
          if (rgba[(y * cv.width + x) * 4 + 3] >= 64)
            stage.pixels.push([(x + 0.5) / cv.width - 0.5, (y + 0.5) / cv.height - 0.5]);
    } catch (err) {}
    return stage;
  }
  function currentCursor() {
    return {
      record: cursorRecord,
      image: cursorImage,
      pixels: cursorPixels,
      supports: cursorSupports,
      url: cursorURL,
    };
  }
  function installCursor(stage) {
    cursorRecord = stage.record;
    cursorImage = stage.image;
    cursorPixels = stage.pixels;
    cursorSupports = stage.supports;
    cursorURL = stage.url;
  }
  async function stageMedia(records) {
    if (records.beatSound && hooks?.beatAudio) await hooks.beatAudio.decode(records.beatSound);
    if (records.background?.mime.startsWith('image/')) {
      const image = await loadImage(records.background, '背景图片');
      URL.revokeObjectURL(image.url);
    }
    return records.cursor ? prepareCursor(records.cursor) : null;
  }
  async function loadDefaults() {
    let staged;
    try {
      const r = await fetch('assets/web-defaults.json');
      if (!r.ok) return false;
      const raw = await r.json(),
        settings = S.forApp(S.unpack(raw)),
        records = readMedia(raw.media || {});
      validateRefs(records, raw.mediaRefs || {});
      if (
        settings.background.enabled &&
        settings.background.opacity > 0 &&
        settings.background.source === 'url' &&
        settings.background.url
      )
        S.effectiveURL(settings.background.url);
      if (
        settings.background.enabled &&
        settings.background.opacity > 0 &&
        settings.background.source === 'local' &&
        !records.background
      )
        throw Error('默认设置缺少本地背景媒体');
      if (settings.cursorOverride && !/^b\d\d$/.test(settings.cursorSet) && !records.cursor)
        throw Error('默认设置缺少光标媒体');
      staged = await stageMedia(records);
      Object.assign(root.DCProject.DEFAULT_SETTINGS, settings);
      defaultRecords = records;
      return true;
    } catch (e) {
      console.warn('Website defaults unavailable; keeping current defaults:', e.message);
      return false;
    } finally {
      if (staged?.url) URL.revokeObjectURL(staged.url);
    }
  }
  function theme(p) {
    const el = document.documentElement;
    el.dataset.theme = p.theme;
    el.style.setProperty('--playfield-opacity', String((p.playfieldOpacity ?? 100) / 100));
    for (const key of Object.keys(S.COLORS)) {
      if (p.theme === 'custom') el.style.setProperty('--' + key, p.customColors[key]);
      else el.style.removeProperty('--' + key);
    }
    for (const key of ['sidebar', 'topbar', 'editor', 'preview'])
      el.style.setProperty('--panel-opacity-' + key, String((p.panelOpacity?.[key] ?? 70) / 100));
    let shortcut = $('appearanceSettingsShortcut');
    if (!shortcut) {
      shortcut = document.createElement('button');
      shortcut.id = 'appearanceSettingsShortcut';
      shortcut.type = 'button';
      shortcut.textContent = '⚙ 网页设置';
      shortcut.title = '顶栏透明时仍可恢复网页设置';
      shortcut.onclick = () => open();
      document.body.append(shortcut);
    }
    shortcut.hidden = (p.panelOpacity?.topbar ?? 70) > 5;
  }
  function clearURL(which) {
    const url = which === 'background' ? backgroundURL : cursorURL;
    if (url) URL.revokeObjectURL(url);
    if (which === 'background') backgroundURL = '';
    else cursorURL = '';
  }
  function pointerMove(e) {
    const layer = $('webBackground');
    if (!layer || layer.hidden || !hooks || hooks.settings().background.mode !== 'follow') return;
    layer.style.setProperty('--wall-x', (e.clientX / innerWidth - 0.5) * -8 + '%');
    layer.style.setProperty('--wall-y', (e.clientY / innerHeight - 0.5) * -8 + '%');
  }
  async function init(h) {
    hooks = h;
    const values = await Promise.allSettled([
      h.get('web-background'),
      h.get('web-cursor'),
      h.get('web-beatSound'),
    ]);
    backgroundRecord = values[0].status === 'fulfilled' ? values[0].value : null;
    cursorRecord = values[1].status === 'fulfilled' ? values[1].value : null;
    soundRecord = values[2].status === 'fulfilled' ? values[2].value : null;
    const initial = {};
    if (h.fresh)
      for (const [key, record] of Object.entries(defaultRecords)) {
        initial[key] = record;
        if (key === 'background') backgroundRecord = record;
        else if (key === 'beatSound') soundRecord = record;
        else cursorRecord = record;
      }
    h.beatAudio?.setRecord(soundRecord);
    // (6.21.1: any of the sounds may use the uploaded one)
    const customKeys = ['beatSound', 'answerSound', 'hitSound', 'uiConfirm', 'uiWarn', 'uiScene'];
    if (!soundRecord && customKeys.some((k) => h.settings()[k]?.type === 'custom')) {
      for (const k of customKeys) if (h.settings()[k]?.type === 'custom') h.settings()[k].type = 'moderate';
      h.toast?.('自定义节拍音未缓存在此浏览器，已使用适中音效');
    }
    if (cursorRecord)
      try {
        const stage = await prepareCursor(cursorRecord);
        clearURL('cursor');
        installCursor(stage);
      } catch (e) {
        cursorImage = null;
        cursorPixels = null;
        clearURL('cursor');
        h.settings().cursorOverride = false;
        h.settings().cursorName = '';
        h.toast?.('网页光标缓存无法读取，已使用当前皮肤');
      }
    else {
      clearURL('cursor');
      cursorImage = cursorPixels = null;
      cursorSupports = new Map();
    }
    const writes = Object.entries(initial).map(([key, record]) => ['web-' + key, record]);
    if (writes.length)
      try {
        await h.put(writes);
      } catch (e) {
        h.toast?.('默认背景或光标暂未缓存，请导出配置备份');
      }
    await root.DCCursors?.init(h);
    signature = '';
    apply();
    if (!pointerBound) {
      document.addEventListener('pointermove', pointerMove, { passive: true });
      pointerBound = true;
    }
  }
  function apply() {
    if (!hooks) return;
    const p = hooks.settings();
    theme(p);
    let layer = $('webBackground');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'webBackground';
      layer.setAttribute('aria-hidden', 'true');
      document.body.prepend(layer);
    }
    const bg = p.background,
      visible = bg.enabled && bg.opacity > 0;
    layer.hidden = !visible;
    layer.style.opacity = bg.opacity / 100;
    layer.dataset.mode = bg.mode;
    layer.style.setProperty('--wall-zoom', bg.zoom);
    const next = JSON.stringify([
      visible,
      bg.source,
      bg.url,
      bg.type,
      backgroundRecord?.name,
      backgroundRecord?.data?.length,
    ]);
    if (next === signature) return;
    signature = next;
    generation++;
    const run = generation;
    for (const video of layer.querySelectorAll('video')) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    layer.replaceChildren();
    clearURL('background');
    delete layer.dataset.error;
    delete layer.dataset.state;
    if (!visible) return;
    let url,
      kind = S.backgroundKind(bg);
    try {
      if (bg.source === 'local') {
        if (!backgroundRecord) throw Error('本地背景未缓存，请重新导入');
        backgroundURL = URL.createObjectURL(
          new Blob([backgroundRecord.data], { type: backgroundRecord.mime }),
        );
        url = backgroundURL;
        kind = backgroundRecord.mime.startsWith('video/') ? 'video' : 'image';
      } else {
        if (!bg.url.trim()) return;
        url = S.effectiveURL(bg.url);
      }
      const media = document.createElement(kind === 'video' ? 'video' : kind === 'page' ? 'iframe' : 'img');
      media.className = 'wallpaper-media';
      if (kind === 'page') {
        const same = new URL(url, location.href).origin === location.origin;
        media.setAttribute('sandbox', same ? 'allow-scripts' : 'allow-scripts allow-same-origin');
        media.setAttribute('referrerpolicy', 'no-referrer');
        media.title = '网站背景';
        media.tabIndex = -1;
      } else if (kind === 'video') {
        media.muted = true;
        media.loop = true;
        media.autoplay = true;
        media.playsInline = true;
        media.preload = 'auto';
      } else media.alt = '';
      watchWallpaper(layer, media, kind, url, () => run === generation);
      media.src = url;
      layer.append(media);
      if (kind === 'video') media.play()?.catch(() => {});
    } catch (err) {
      layer.dataset.state = 'failed';
      layer.dataset.error = err.message;
    }
  }
  /* A solid colour matching the theme lies under the wallpaper (settings.css). It stays visible until the
     wallpaper has really loaded, and comes back if loading fails or takes too long. */
  function watchWallpaper(layer, media, kind, url, current) {
    const wait = kind === 'video' ? 30000 : 20000;
    let probe = null;
    layer.dataset.state = 'loading';
    const finish = (state, error) => {
        if (!current()) return;
        clearTimeout(timer);
        layer.dataset.state = state;
        if (error) layer.dataset.error = error;
        else delete layer.dataset.error;
      },
      fail = () => finish('failed', '背景资源无法加载，已用纯色背景代替；可在设置中更换 URL 或导入本地文件'),
      timer = setTimeout(fail, wait);
    media.onerror = fail;
    if (kind === 'video') media.onloadeddata = () => finish('ready');
    else if (kind === 'page') {
      // A frame also fires "load" for the browser's own error page, so check separately that the host answers.
      if (typeof fetch === 'function')
        probe = Promise.resolve().then(() =>
          fetch(url, { mode: 'no-cors', cache: 'no-store', referrerPolicy: 'no-referrer' }),
        );
      probe?.catch(() => {});
      media.onload = () => Promise.resolve(probe).then(() => finish('ready'), fail);
    } else media.onload = () => finish('ready');
  }
  async function fileRecord(file) {
    if (!file || !/^(image|video)\//.test(file.type)) throw Error('请选择图片或视频文件');
    return { name: file.name.slice(0, 200), mime: file.type, data: new Uint8Array(await file.arrayBuffer()) };
  }
  async function commitPreferences(input, records = {}, refs = {}, applySettings = hooks.commit) {
    if (mutationRunning) throw Error('正在应用上一份设置，请稍候');
    mutationRunning = true;
    let staged = null,
      writes = [],
      persisted = false,
      installed = false;
    const previousSettings = clone(hooks.settings()),
      previousBackground = backgroundRecord,
      previousSound = soundRecord,
      previousCursor = currentCursor(),
      messages = [];
    try {
      const value = S.normalize(input);
      validateRefs(records, refs);
      if (
        value.background.enabled &&
        value.background.opacity > 0 &&
        value.background.source === 'url' &&
        value.background.url
      )
        S.effectiveURL(value.background.url);
      if (
        value.background.enabled &&
        value.background.opacity > 0 &&
        value.background.source === 'local' &&
        !records.background &&
        !matchesRef(backgroundRecord, refs.background)
      )
        throw Error('配置缺少匹配的本地背景；请导出时勾选“包含本地背景 / 网页光标”，或先导入背景文件');
      staged = await stageMedia(records);
      if (
        value.cursorOverride &&
        !/^b\d\d$/.test(value.cursorSet) &&
        !staged &&
        (!cursorImage ||
          !matchesRef(cursorRecord, refs.cursor) ||
          (value.cursorName && value.cursorName !== cursorRecord?.name))
      ) {
        value.cursorOverride = false;
        value.cursorName = '';
        messages.push('未包含匹配的光标图片，已使用当前皮肤');
      }
      if (value.beatSound.type === 'custom') {
        const chosen = records.beatSound || soundRecord;
        if (
          !chosen ||
          !matchesRef(chosen, refs.beatSound) ||
          (value.beatSound.customName && value.beatSound.customName !== chosen.name)
        ) {
          value.beatSound.type = 'moderate';
          messages.push('未包含匹配的节拍音文件，已使用适中音效');
        } else {
          if (!hooks.beatAudio) throw Error('此浏览器暂不支持音效解码');
          await hooks.beatAudio.decode(chosen);
        }
      }
      writes = Object.entries(records).map(([key, record]) => ['web-' + key, record]);
      if (writes.length) {
        await hooks.put(writes);
        persisted = true;
      }
      if (records.background) backgroundRecord = records.background;
      if (records.beatSound) soundRecord = records.beatSound;
      hooks.beatAudio?.setRecord(soundRecord);
      if (staged) installCursor(staged);
      installed = true;
      signature = '';
      await applySettings(value);
      apply();
      if (staged && previousCursor.url) URL.revokeObjectURL(previousCursor.url);
      return messages;
    } catch (error) {
      if (installed) {
        backgroundRecord = previousBackground;
        soundRecord = previousSound;
        hooks.beatAudio?.setRecord(soundRecord);
        installCursor(previousCursor);
        signature = '';
        try {
          await applySettings(previousSettings);
        } catch (restoreError) {
          hooks.toast?.('恢复网页设置失败，请重新加载或导入备份');
        }
      }
      if (persisted)
        try {
          await hooks.put(
            writes.map(([key]) => [
              key,
              key === 'web-background'
                ? previousBackground
                : key === 'web-beatSound'
                  ? previousSound
                  : previousCursor.record,
            ]),
          );
        } catch (restoreError) {
          hooks.toast?.('恢复媒体缓存失败，请重新导入备份');
        }
      if (staged?.url) URL.revokeObjectURL(staged.url);
      if (installed) apply();
      throw error;
    } finally {
      mutationRunning = false;
    }
  }
  function cursorSupport(size, normal) {
    if (!cursorImage || !cursorPixels?.length) return size[0] / 2;
    const key = [...size, ...normal].map((x) => Number(x).toFixed(6)).join(',');
    if (cursorSupports.has(key)) return cursorSupports.get(key);
    const iw = cursorImage.naturalWidth,
      ih = cursorImage.naturalHeight,
      ratio = Math.min(size[0] / iw, size[1] / ih);
    let max = 0;
    for (const point of cursorPixels)
      max = Math.max(max, point[0] * iw * ratio * normal[0] + point[1] * ih * ratio * normal[1]);
    cursorSupports.set(key, max);
    return max;
  }
  async function previewCursor(record) {
    await commitPreferences(
      { ...hooks.settings(), cursorOverride: true, cursorSet: '', cursorName: record.name || '账号光标' },
      { cursor: record },
      {},
      async (value) => {
        hooks.settings().cursorOverride = value.cursorOverride;
        hooks.settings().cursorSet = '';
        hooks.settings().cursorName = value.cursorName;
      },
    );
    hooks.changed();
    hooks.toast('已应用网页单押光标；多押与长条继续使用皮肤的对应贴图，机台装备未修改');
  }
  /** kind: { slot: 'tap' | 'multi' | 'inner' | 'innerMulti', hold }. False when the skin should draw. */
  function drawCursor(c, x, y, w, h, { slot = 'tap', hold = false } = {}) {
    if (!hooks?.settings().cursorOverride) return false;
    if (hooks.settings().cursorSet) return !!root.DCCursors?.draw(c, slot, x, y, w, h, hold);
    // One picture from before 6.5.0, or from an imported settings file: outer single taps only.
    if (!cursorImage || slot !== 'tap' || hold) return false;
    const iw = cursorImage.naturalWidth || cursorImage.width,
      ih = cursorImage.naturalHeight || cursorImage.height,
      ratio = Math.min(w / iw, h / ih);
    c.save();
    c.drawImage(cursorImage, x - (iw * ratio) / 2, y - (ih * ratio) / 2, iw * ratio, ih * ratio);
    c.restore();
    return true;
  }
  async function clearMedia() {
    root.DCCursors?.clear();
    clearURL('cursor');
    backgroundRecord = cursorRecord = cursorImage = cursorPixels = soundRecord = null;
    hooks.beatAudio?.stop();
    hooks.beatAudio?.setRecord(null);
    cursorSupports = new Map();
    signature = '';
    clearURL('background');
    if (Object.keys(defaultRecords).length) {
      const staged = await stageMedia(defaultRecords);
      backgroundRecord = defaultRecords.background || null;
      soundRecord = defaultRecords.beatSound || null;
      hooks.beatAudio?.setRecord(soundRecord);
      if (staged) installCursor(staged);
      await hooks.put(Object.entries(defaultRecords).map(([key, record]) => ['web-' + key, record]));
    }
    apply();
  }
  const fieldNames = {
    bg: '页面底色',
    panel: '面板',
    panel2: '次级面板',
    border: '边框',
    text: '正文',
    muted: '次级文字',
    accent: '强调色',
    accent2: '次强调色',
    'on-accent': '强调色文字',
    grid: '编辑底色',
    laneA: '轨道奇数',
    laneB: '轨道偶数',
    gridline: '网格',
    strongline: '强网格',
    danger: '危险操作',
    note: '音符备用色',
  };
  /* A choice shown as cards. The select stays the form's field; the cards only operate it. */
  const cards = (key, choices, kind = '') =>
    `<div class="choice-cards ${kind}" data-choice-cards="${key}" role="radiogroup">${choices.join('')}</div>`;
  /* Field: [key, label, type, choices | min, max, step]. Every settings page is a list of titled groups. */
  const fields = {
    theme: [['theme', '主题', 'select', S.THEMES.map(([id, name]) => [id, name])]],
    device: [
      [
        'deviceMode',
        '界面布局',
        'select',
        [
          ['auto', '自动检测（电脑使用平板布局）'],
          ['tablet', '平板'],
          ['phone', '手机'],
        ],
      ],
      ['mobileShortcuts', '触屏设备也启用键盘快捷键', 'checkbox'],
    ],
    screen: [
      [
        'screenMode',
        '屏幕方向',
        'select',
        [
          ['landscape', '锁定横屏'],
          ['portrait', '锁定竖屏'],
          ['free', '自由旋转'],
        ],
      ],
      ['landscapeFlip', '横屏时上下翻转 180°', 'checkbox'],
    ],
    ruler: [
      [
        'beatFormat',
        '拍数显示',
        'select',
        [
          ['both', 'MC 数组 + 小数'],
          ['tuple', 'MC 大拍数组'],
          ['decimal', '小数拍'],
        ],
      ],
      [
        'rulerMode',
        '左侧数字类型',
        'select',
        [
          ['bar', '小节'],
          ['beat', '拍'],
        ],
      ],
      ['rulerSize', '左侧数字字号 · px', 'number', 7, 30, 1],
      ['rulerColor', '左侧数字颜色', 'color'],
      [
        'wheelDirection',
        '滚轮浏览',
        'select',
        [
          ['natural', '自然方向'],
          ['legacy', '旧版反向'],
        ],
      ],
    ],
    notes: [
      ['classicShowHolds', '经典谱使用秀谱六边形长条头尾（使用其他光标时不适用）', 'checkbox'],
      ['innerApproachRing', '内圈显示收缩提示圆环', 'checkbox'],
      ['innerNoteOpacity', '内圈音符相对不透明度 · %', 'range', 0, 100, 1],
      ['hitFx', '打击特效不透明度 · %', 'range', 0, 100, 1],
      ['playfieldOpacity', '播放画面不透明度 · %', 'range', 0, 100, 1],
      [
        'comboPosition',
        'Combo 位置',
        'select',
        [
          ['center', '最中间'],
          ['right', '中右'],
          ['left', '中左'],
          ['top', '正上'],
        ],
      ],
    ],
    arms: [
      [
        'armColors',
        '机械臂配色',
        'select',
        [
          ['blue-gold', '左蓝右金（默认，避开默认光标的颜色，对色觉差异友好）'],
          ['blue-red', '左蓝右红（多数音游的常见配色）'],
        ],
      ],
      [
        'handsOutline',
        '光标描边：左手、左肘、左膝要打的音符用左臂的颜色描边，右边同理，头和肚子用白色',
        'checkbox',
      ],
    ],
    performance: [
      [
        'targetFps',
        '预览目标帧率',
        'select',
        [
          [0, '不限制'],
          [60, '60 FPS'],
          [120, '120 FPS'],
        ],
      ],
      [
        'preload',
        '播放预加载',
        'select',
        [
          ['off', '关闭'],
          ['near', '预览线前后各 10 秒'],
          ['all', '全曲'],
        ],
      ],
      ['showFps', '显示实测帧率', 'checkbox'],
    ],
  };
  const PAGES = [
    ['look', '外观主题'],
    ['font', '字体'],
    ['wallpaper', '网站背景'],
    ['cursor', '光标'],
    ['device', '布局与操作'],
    ['other', '趣味'],
    ['editor', '谱面编辑区'],
    ['preview', '预览画面'],
    ['stage', '3D 演出'],
    ['keytest', '键位测试'],
    ['sound', '声音'],
    ['editorlink', '编辑区设置'],
    ['save', '保存与同步'],
    ['storage', '存储明细'],
    ['parts', '可选组件'],
    ['backup', '备份与恢复'],
    ['update', '更新与版本'],
    ['tasklog', '运行记录'],
  ];
  // Two levels since 6.6.0: a few groups, each with its pages. 6.17.10: only settings live here — tools are on
  // 工具, official data under 官方账号, documents (制谱须知 included) under 关于; 键位测试 joins 游玩与判定.
  // 6.18.7: 谱面编辑区 and 预览画面 live only in the editor's 编辑区设置 (set while looking at the editor; here a
  // pointer to them); 声音 is a group of its own, saying where each sound is heard.
  const GROUPS = [
    ['appearance', '外观', ['look', 'font', 'wallpaper', 'cursor', 'device', 'other']],
    ['chart', '演出与编辑', ['stage', 'editorlink']],
    ['sound', '声音', ['sound']],
    ['play', '游玩与判定', ['keytest']],
    ['system', '存储与数据', ['save', 'storage', 'parts', 'backup']],
    ['update', '更新与诊断', ['update', 'tasklog']],
    ['editoronly', '编辑区', ['editor', 'preview'], true],
  ];
  const groupOf = (key) => GROUPS.find((g) => g[2].includes(key));
  let openPage = 'look';
  /* 6.15.0 编辑区设置: the editor opens only the pages about the editor (the rest is reached from 主页). */
  const EDITOR_PAGES = ['editor', 'preview', 'sound'];
  const WEB_PAGES = PAGES.map(([k]) => k).filter((k) => !groupOf(k)[3]);
  function open(options = {}) {
    const scope = options.scope === 'editor' ? EDITOR_PAGES : null;
    const p = clone(hooks.settings()),
      original = clone(p),
      e = hooks.esc;
    // 6.18.7 卡顿: pages that draw or read much (光标 decodes every cursor picture, 可选组件 reads the
    // manifest) are filled the first time they are shown, not when 设置 opens.
    const lazy = {};
    let pendingFile = null,
      pendingSound = null,
      soundJob = null,
      soundRevision = 0;
    function input(key, label, type, choices, max, step, value = p[key]) {
      return `<label class="field ${type === 'checkbox' ? 'check-field' : type === 'range' ? 'range-setting' : ''}">${e(label)}${type === 'select' ? `<select data-pref="${key}">${choices.map(([v, name]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${e(name)}</option>`).join('')}</select>` : type === 'checkbox' ? `<input data-pref="${key}" type="checkbox" ${value ? 'checked' : ''}>` : `<input data-pref="${key}" type="${type}" value="${e(type === 'color' ? S.hex6(value) : value)}" ${type === 'color' ? `data-original-color="${e(value)}"` : ''} ${type === 'range' || type === 'number' ? `min="${choices}" max="${max}" step="${type === 'number' ? 'any' : step}"` : ''}>${type === 'range' ? `<output>${e(value)}</output>` : ''}`}</label>`;
    }
    const grid = (list) => `<div class="settings-grid">${list.map((f) => input(...f)).join('')}</div>`,
      nested = (key, label, type, ...rest) => {
        const [group, name] = key.split('.');
        return input(key, label, type, rest[0], rest[1], rest[2], p[group][name]);
      },
      option = (value, label, current) =>
        `<option value="${value}" ${String(value) === String(current) ? 'selected' : ''}>${e(label)}</option>`,
      hint = (text) => `<p class="field-hint">${text}</p>`,
      group = (title, body, id = '') =>
        `<fieldset class="settings-group" ${id ? `id="${id}"` : ''}><legend>${title}</legend>${body}</fieldset>`;
    const pages = {
      look: () =>
        group(
          '界面主题',
          cards(
            'theme',
            S.THEMES.map(([id, name, colors]) => {
              const [bg, panel, accent, second] =
                colors || ['bg', 'panel', 'accent', 'accent2'].map((k) => p.customColors[k]);
              return `<button type="button" data-choice="${id}" role="radio"><span class="theme-sample" style="background:${bg}"><i style="background:${panel}"></i><i style="background:${accent}"></i><i style="background:${second}"></i></span>${e(name)}</button>`;
            }),
          ) + `<div hidden>${grid(fields.theme)}</div>`,
        ) +
        group(
          '自定义主题 · 各区域色号',
          `<div class="settings-grid color-grid">${Object.entries(p.customColors)
            .map(([k, v]) => {
              const name = fieldNames[k] || k;
              return `<label class="field">${name}<input type="color" data-theme-color="${k}" value="${S.hex6(v)}"><input type="text" data-theme-hex="${k}" value="${v}" aria-label="${name}色号" pattern="#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})"></label>`;
            })
            .join('')}</div>`,
          'customThemeColors',
        ) +
        group(
          '板块不透明度 · 默认 70%',
          `<div class="settings-grid">${[
            ['sidebar', '歌曲库'],
            ['topbar', '顶部导航栏'],
            ['editor', '谱面编辑区'],
            ['preview', '实时预览'],
          ]
            .map(([key, label]) => nested('panelOpacity.' + key, label + ' · %', 'range', 0, 100, 1))
            .join('')}</div>`,
        ),
      wallpaper: () =>
        group(
          '显示',
          `<div class="settings-grid">${nested('background.enabled', '启用网站背景', 'checkbox')}${nested('background.opacity', '不透明度 · %', 'range', 0, 100, 1)}${nested(
            'background.mode',
            '展示方式',
            'select',
            [
              ['center', '完全居中 · 原尺寸'],
              ['static', '静止 · 铺满'],
              ['follow', '指定倍率 · 跟随鼠标'],
            ],
          )}${nested('background.zoom', '放大倍率', 'number', 0.1, 10, 0.05)}</div>`,
        ) +
        group(
          '来源',
          `<div class="settings-grid"><label class="field">背景来源<select id="webBackgroundSource">${option('url', '外部 URL', p.background.source)}${option('local', '已导入本地文件', p.background.source)}</select></label>${nested(
            'background.type',
            '外部 URL 类型',
            'select',
            [
              ['auto', '自动判断'],
              ['image', '图片'],
              ['video', '视频'],
              ['page', '网页壁纸'],
            ],
          )}<label class="field wide-field">外部 URL<input id="webBackgroundURL" type="url" value="${e(p.background.url)}" placeholder="https://…"></label><label class="field wide-field">导入本地图片 / 视频<input id="webBackgroundFile" type="file" accept="image/*,video/*"><small id="webBackgroundName">${e(backgroundRecord?.name || '未导入本地文件')}</small></label></div>`,
        ) +
        hint(
          `壁纸直接从填写的地址加载；加载失败或超时会先显示与当前主题相配的纯色背景。HTTPS 页面会把 HTTP 地址升级为 HTTPS。网页壁纸运行在隔离框架中。当前状态：${e($('webBackground')?.dataset.error || '正常')}`,
        ),
      device: () =>
        group('界面布局', grid(fields.device)) +
        group(
          '屏幕方向',
          grid(fields.screen) +
            hint(
              '锁定横屏 / 锁定竖屏由应用自己旋转画面：系统锁定旋转时也有效，倾斜设备画面不会乱转。“上下翻转”只在锁定横屏时出现，用于把横屏转 180°。自由旋转交给系统和重力感应。安卓应用需要 6.5.0 或更新版本；浏览器中会进入全屏，iPhone / iPad 的浏览器不支持。',
            ),
        ) +
        hint('电脑、平板、手机各有独立布局。自动检测会按屏幕大小与触屏选择，手机横屏、竖屏均可使用。'),
      editor: () =>
        group('刻度与浏览', grid(fields.ruler)) +
        group(
          '节拍线与辅助线',
          `<div class="line-style-table"><div class="line-style-head"><span>线条</span><span>颜色</span><span>粗细 px</span><span>不透明 %</span><span>线头</span><span>线型</span></div>${S.LINES.map(
            ([key, label]) => {
              const s = p.lineStyles[key];
              return `<div class="line-style-row" data-line="${key}"><span>${label}</span><input type="color" data-line-prop="color" value="${S.hex6(s.color)}" data-original-color="${e(s.color)}" aria-label="${label}颜色"><input type="number" data-line-prop="width" min="0" max="30" step="any" value="${s.width}" aria-label="${label}粗细"><input type="number" data-line-prop="opacity" min="0" max="100" step="any" value="${s.opacity}" aria-label="${label}透明度"><select data-line-prop="cap" aria-label="${label}线头">${option('butt', '平头', s.cap)}${option('round', '圆头', s.cap)}${option('square', '方头', s.cap)}</select><select data-line-prop="pattern" aria-label="${label}线型">${option('solid', '实线', s.pattern)}${option('dashed', '虚线', s.pattern)}${option('dotted', '点线', s.pattern)}</select></div>`;
            },
          ).join('')}</div>`,
        ) +
        hint(
          '交点采用最简分拍归类，例如 1/4 的中点属于 1/2 线。当前节拍细分控制可见的线；粗细设为 0 可隐藏。',
        ),
      preview: () =>
        group('音符与特效', grid(fields.notes)) +
        group(
          '性能',
          grid(fields.performance) +
            hint(`目标帧率受屏幕与浏览器限制，当前约 ${hooks.refresh() || '检测中'} Hz。`),
        ) +
        group(
          '位置微调 · 参考画面 pixel',
          `<div class="settings-grid">${[
            ['outer', '外圈消失点相对判定线'],
            ['inner', '内圈消失点相对判定线'],
            ['spawn', '生成点相对判定线'],
            ['holdFx', '长条特效相对音符'],
          ]
            .map(
              ([key, label]) =>
                `<label class="field">${label}<input data-offset="${key}" type="number" step="any" value="${p.previewOffsets[key]}"></label>`,
            )
            .join('')}</div>` +
            hint(
              '以 700 × 808 为基准，数值随全屏 / 局部画面同比缩放。正值远离中心，负值靠近中心；判定时刻不变，极端值可能令音符重叠。',
            ),
        ) +
        hint(
          '物量：单点 1，假键 0，长条 / 内圈长条 / 整根滑条均为 1 + floor(持续秒数 ÷ 0.2)，滑条再乘堆叠次数。假键以较低的不透明度显示。',
        ),
      cursor: () => root.DCCursors.page(),
      // 6.21.1 声音: every volume is a slider; a matrix of the sounds and where they are heard
      // (√ on, ⚪ heard there but turned off, empty: not heard there); the interface sounds fold away.
      sound: () => {
        const types = [...(root.DCBeatSound?.TYPES || [['moderate', '适中']]), ['custom', '上传音效']],
          row = (key, name, text, extra = '') =>
            `<div class="sound-row" data-sound-row="${key}"><div class="sound-row-head"><b>${name}</b><small>${text}</small></div><div class="settings-grid">${nested(key + '.enabled', '启用', 'checkbox')}${nested(key + '.type', '音色', 'select', types)}${nested(key + '.volume', '音量 · %', 'range', 0, 100, 1)}</div><div class="sound-actions"><button type="button" class="sound-try" data-sound-try="${key}">▶ 试听</button>${extra}</div></div>`;
        return (
          group(
            '使用场景一览',
            `<div id="soundMatrix" class="sound-matrix"></div>` +
              hint('√ 启用；⚪ 在这里会响，但你关掉了（或音量为 0）；空白：这个场景不用这个声音。') +
              `<details class="sound-ui-list"><summary>界面音效（3 项，点击展开）</summary><div id="soundMatrixUi" class="sound-matrix"></div></details>`,
          ) +
          group(
            '主音乐',
            `<div class="sound-row" data-sound-row="volume"><div class="sound-row-head"><b>主音乐</b><small>歌曲文件本身的声音：编辑区播放、3D 演出、谱面试玩和歌曲库试听。音色服从歌曲文件，只能调音量。</small></div><div class="settings-grid">${input('volume', '音量 · %', 'range', 0, 100, 1)}</div></div>` +
              hint('编辑页播放栏的 ♪ 滑块是同一个值。默认 65%。'),
          ) +
          group(
            '节拍音 · 正解音 · 打击音',
            row(
              'beatSound',
              '节拍音',
              '预卷的 4 拍（第 −4、−3、−2、−1 拍），每拍响一声；编辑区播放、3D 演出、谱面试玩都一样。默认清脆，100%。',
              `<label class="check-line">${`<input data-pref="beatSound.everyBeat" type="checkbox" ${p.beatSound.everyBeat ? 'checked' : ''}>`} 整首歌每拍都响</label>`,
            ) +
              row(
                'answerSound',
                '正解音',
                '单点或长条的头恰好越过判定线的那一瞬间响一声（同一时刻只响一次，假键不响），与是否按中无关。默认适中，100%。',
                `<label class="check-line"><input data-pref="answerSound.holdTails" type="checkbox" ${p.answerSound.holdTails ? 'checked' : ''}> 长条尾也响</label>`,
              ) +
              row(
                'hitSound',
                '打击音',
                '谱面试玩和键位测试里，任意轨道从未按下变为按下的那一瞬间响一声。默认拍手，音量 0%（不启用）。',
              ),
          ) +
          group(
            '界面音效',
            `<details class="sound-ui-list"><summary>3 项，点击展开</summary>${row('uiConfirm', '确认类按钮', '应用设置、确认、保存、上传、发送等执行类按钮。默认像素，50%。')}${row('uiWarn', '警告弹窗', '需要你确认的警告、删除、风险提示弹出时。默认牛铃，50%。')}${row('uiScene', '场景切换', '进入谱面试玩、键位测试、3D 演出、编辑页等切换场景的按钮。默认水滴，50%。')}</details>`,
          ) +
          group(
            '节拍音与正解音 · 延迟校准',
            `<div class="settings-grid">${nested('beatSound.delay2Ms', '延迟 · ms', 'number', -10000, 10000, 1)}</div><div class="button-row delay-steps">${[-10, -1, 1, 10].map((v) => `<button type="button" data-delay-step="${v}">${v > 0 ? '提前 ' : '延后 '}${Math.abs(v)} ms</button>`).join('')}<output id="beatSoundDelayTotal" aria-live="polite"></output></div>` +
              hint(
                '听到的声音比画面晚，就调大（提前发声）；比画面早就调小。预览的播放栏里也有同一个数值，可以边播边调。暂停、跳转会取消待播的声音。',
              ),
          ) +
          group(
            '上传音效',
            `<div id="customBeatSoundFields"><label class="field">上传音效 · 最长 10 秒 / 10 MB<input id="webBeatSoundFile" type="file" accept="audio/*,.wav,.ogg,.mp3,.m4a,.flac"><small id="webBeatSoundName">${e(soundRecord?.name || '未上传')}</small></label><div class="settings-grid">${nested('beatSound.autoCalibrate', '上传后自动分析起音并校准', 'checkbox')}${nested('beatSound.delay1Ms', '文件开头的静音 ms', 'number', 0, 10000, 1)}</div><button type="button" id="analyzeBeatSound">重新分析文件开头</button></div>` +
              hint(
                '上传一个音效后，上面每种声音的音色都可以选“上传音效”。播放时先扣除文件开头的静音，再加上面的延迟。',
              ),
          )
        );
      },
      backup: () =>
        group(
          '导出与导入',
          hint(
            '配置会覆盖网页设置。勾选后可把本地背景、网页光标与上传音效一并写入 JSON，文件会增大；不包含舞立方账号、token、歌曲或谱面。',
          ) +
            `<label class="check-line"><input id="includeWebMedia" type="checkbox"> 导出包含本地背景 / 网页光标 / 节拍音</label><div class="modal-actions"><button id="exportWebSettings" type="button">导出设置 JSON</button><label class="button-link">导入并应用 JSON<input id="importWebSettings" type="file" accept=".json,application/json" hidden></label></div>`,
        ) +
        group('内置歌曲', '<div id="builtinCenter"></div>') +
        group(
          '恢复默认',
          `<button id="restoreWebDefaults" type="button">恢复网页默认设置…</button><div id="webResetConfirm" hidden><p class="modal-copy">确认恢复网页默认设置？歌曲、谱面、音乐和皮肤保留。</p><button id="confirmWebDefaults" type="button">确认恢复默认</button></div><p class="field-hint">全部重置会清除本机的歌曲、谱面、分析、皮肤、配方模板和网页设置，并退出官方账号。</p><button id="settingsResetAll" type="button" class="danger-text">全部重置…</button>`,
        ),
      // 6.8.0: filled by update-center.js after the form is in place.
      update: () =>
        group(
          '检查更新',
          `<p class="field-hint">${root.DC_ANDROID || root.DC_DESKTOP ? '连接 GitHub（或加速节点）读取最新版本，显示每一步，可以随时停止；发现新版本时会再问你是否更新。' : '重新读取网站的文件清单，看是否有更新的版本。'}主页只在发现新版本时显示提示。</p><button type="button" data-settings-launch="update">检查更新</button>`,
        ) + '<div id="updateCenter" class="update-center"></div>',
      stage: () => group('玩法分析 · 3D 演出', grid(fields.arms)),
      keytest: () =>
        group(
          '键位测试',
          `<p class="field-hint">不需要谱面，检查判定区与按键是否顺手、延迟是否合适。会先应用这里的设置再打开。</p><button type="button" data-settings-launch="keytest">打开键位测试</button>`,
        ),
      storage: () =>
        group(
          '存储明细',
          `<p class="field-hint">每首歌、缓存（含官方曲绘缓存）和应用本体各占多少空间。</p><button type="button" data-settings-launch="storage">查看存储明细</button>`,
        ),
      tasklog: () =>
        group(
          '运行记录',
          `<p class="field-hint">较长操作的每一步与用时，便于排查卡顿和闪退。</p><button type="button" data-settings-launch="tasklog">查看运行记录</button>`,
        ),
      save: () => '<div id="saveCenter" class="save-center"></div>',
      parts: () => '<div id="optionalPanel" class="optional-panel"></div>',
      // 6.18.25 字体 (app/fonts.js): applied when chosen, not with 应用设置
      font: () => '<div id="fontPanel" class="font-panel"></div>',
      other: () => '<div id="sillyMode"></div>',
      editorlink: () =>
        group(
          '谱面编辑区与预览画面',
          hint(
            '这两部分的设置只在编辑页里：打开任意谱面进入编辑页，点左上的「编辑区设置」。对着编辑区和实时预览调整，改动马上能看到。',
          ) + (root.DCPages ? '<button type="button" id="settingsToEditor">去歌曲库选一个谱面</button>' : ''),
        ),
    };
    hooks.open(
      hooks.header(scope ? '编辑区设置' : '网页设置') +
        `<div class="web-settings"><form id="webSettingsForm" novalidate><div class="settings-nav"><nav class="settings-groups" aria-label="设置大类">${GROUPS.filter(
          (g) => !g[3],
        )
          .map(([key, label]) => `<button type="button" data-settings-group="${key}">${label}</button>`)
          .join(
            '',
          )}</nav><nav class="settings-tabs" role="tablist" aria-label="设置分类">${PAGES.map(([key, label]) => `<button type="button" role="tab" id="settingsTab-${key}" data-settings-tab="${key}" data-group="${groupOf(key)[0]}" aria-controls="settingsPage-${key}">${label}</button>`).join('')}</nav></div><div class="settings-pages">${PAGES.map(([key, label]) => `<section class="web-setting-group" role="tabpanel" id="settingsPage-${key}" data-settings-page="${key}" aria-labelledby="settingsTab-${key}"><h4>${label}</h4>${pages[key]()}</section>`).join('')}</div><footer class="settings-footer"><p id="webSettingsStatus" role="status">仅影响本站，自动保存在此浏览器。</p><button type="submit" class="primary">应用设置</button></footer></form></div>`,
      true,
    );
    function showPage(key) {
      openPage = key;
      const group = groupOf(key)[0];
      for (const b of form.querySelectorAll('[data-settings-group]')) {
        const on = b.dataset.settingsGroup === group;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      for (const tab of form.querySelectorAll('[data-settings-tab]')) {
        const on = tab.dataset.settingsTab === key;
        tab.hidden = scope ? !scope.includes(tab.dataset.settingsTab) : tab.dataset.group !== group;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', String(on));
        if (on) tab.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      }
      for (const page of form.querySelectorAll('[data-settings-page]'))
        page.hidden = page.dataset.settingsPage !== key;
      lazy[key]?.();
    }
    $('modal')?.classList.add('settings-modal');
    const form = $('webSettingsForm');
    for (const tab of form.querySelectorAll('[data-settings-tab]'))
      tab.onclick = () => showPage(tab.dataset.settingsTab);
    for (const b of form.querySelectorAll('[data-settings-group]'))
      b.onclick = () => {
        const pages = GROUPS.find((g) => g[0] === b.dataset.settingsGroup)[2];
        showPage(pages.includes(openPage) ? openPage : pages[0]);
      };
    if (scope) {
      form.querySelector('.settings-groups').hidden = true;
      form.classList.add('editor-scope');
    }
    showPage(
      scope
        ? scope.includes(openPage)
          ? openPage
          : scope[0]
        : WEB_PAGES.includes(openPage)
          ? openPage
          : 'look',
    );
    function markChoices() {
      for (const box of form.querySelectorAll('[data-choice-cards]')) {
        const value = form.querySelector(`[data-pref="${box.dataset.choiceCards}"]`).value;
        for (const b of box.querySelectorAll('[data-choice]')) {
          b.setAttribute('aria-checked', String(b.dataset.choice === value));
          (b.closest('[data-choice-cell]') || b).classList.toggle('active', b.dataset.choice === value);
        }
      }
    }
    for (const box of form.querySelectorAll('[data-choice-cards]')) {
      const select = form.querySelector(`[data-pref="${box.dataset.choiceCards}"]`);
      for (const b of box.querySelectorAll('[data-choice]'))
        b.onclick = () => {
          select.value = b.dataset.choice;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        };
      select.addEventListener('change', markChoices);
    }
    markChoices();
    const status = (s) => {
        const el = $('webSettingsStatus');
        if (el && form.isConnected) el.textContent = s;
      },
      close = () => {
        if (form.isConnected && $('webSettingsForm') === form) $('modal').close();
      };
    for (const el of form.querySelectorAll('[data-pref]')) {
      if (el.type === 'range') el.oninput = () => (el.nextElementSibling.textContent = el.value);
      if (el.dataset.pref === 'targetFps')
        for (const option of el.options)
          option.disabled = +option.value > 60 && (!hooks.refresh() || hooks.refresh() < +option.value * 0.9);
      if (el.dataset.pref === 'preload')
        for (const option of el.options)
          option.disabled = option.value !== 'off' && (!hooks.refresh() || hooks.refresh() < 100);
    }
    for (const el of form.querySelectorAll('[data-theme-color]'))
      el.oninput = () => (form.querySelector(`[data-theme-hex="${el.dataset.themeColor}"]`).value = el.value);
    for (const el of form.querySelectorAll('[data-theme-hex]'))
      el.oninput = () => {
        if (S.color(el.value))
          form.querySelector(`[data-theme-color="${el.dataset.themeHex}"]`).value = S.hex6(el.value);
      };
    $('webBackgroundFile').onchange = (event) => {
      pendingFile = event.target.files[0];
      if (pendingFile) {
        $('webBackgroundName').textContent = pendingFile.name;
        $('webBackgroundSource').value = 'local';
      }
    };
    function colorValue(el) {
      const original = el.dataset.originalColor;
      return original && S.hex6(original).toLowerCase() === el.value.toLowerCase() ? original : el.value;
    }
    function invalid(el, message) {
      el.setAttribute('aria-invalid', 'true');
      const page = el.closest('[data-settings-page]');
      if (page) showPage(page.dataset.settingsPage);
      el.focus();
      throw Error(message);
    }
    function numeric(el, fallback) {
      if (el.validity?.badInput) invalid(el, '请填写有效数字');
      if (!el.value.trim()) return fallback;
      const value = Number(el.value);
      if (!Number.isFinite(value)) invalid(el, '请填写有效数字');
      if ((el.min !== '' && value < Number(el.min)) || (el.max !== '' && value > Number(el.max)))
        invalid(el, '数值范围为 ' + el.min + '—' + el.max);
      return value;
    }
    function collect() {
      form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
      for (const el of form.querySelectorAll('[data-pref]')) {
        const keys = el.dataset.pref.split('.'),
          target = keys.length === 2 ? p[keys[0]] : p,
          key = keys.at(-1),
          fallback = keys.length === 2 ? original[keys[0]][key] : original[key];
        if (el.disabled) continue;
        target[key] =
          el.type === 'checkbox'
            ? el.checked
            : el.type === 'number' || el.type === 'range' || key === 'targetFps'
              ? numeric(el, fallback)
              : el.type === 'color'
                ? colorValue(el)
                : el.value || fallback;
      }
      p.background.url = $('webBackgroundURL').value.trim();
      p.background.source = $('webBackgroundSource').value || original.background.source;
      for (const el of form.querySelectorAll('[data-theme-hex]')) {
        const v = el.value.trim();
        if (S.color(v)) p.customColors[el.dataset.themeHex] = v;
        else if (v && p.theme === 'custom')
          invalid(el, '自定义主题色号无效，请使用 #RGB、#RRGGBB 或 #RRGGBBAA');
        else p.customColors[el.dataset.themeHex] = original.customColors[el.dataset.themeHex];
      }
      for (const row of form.querySelectorAll('[data-line]'))
        for (const el of row.querySelectorAll('[data-line-prop]'))
          p.lineStyles[row.dataset.line][el.dataset.lineProp] =
            el.type === 'number'
              ? numeric(el, original.lineStyles[row.dataset.line][el.dataset.lineProp])
              : el.type === 'color'
                ? colorValue(el)
                : el.value;
      for (const el of form.querySelectorAll('[data-offset]'))
        p.previewOffsets[el.dataset.offset] = numeric(el, original.previewOffsets[el.dataset.offset]);
      const bg = p.background;
      if (bg.enabled && bg.opacity > 0 && bg.source === 'url' && bg.url)
        try {
          S.effectiveURL(bg.url);
        } catch (err) {
          invalid($('webBackgroundURL'), err.message);
        }
      // The cursor page changes its settings at once, so they may be newer than this form.
      for (const key of ['cursorOverride', 'cursorName', 'cursorSet']) p[key] = hooks.settings()[key];
      return S.normalize(p);
    }
    function updateDependencies() {
      $('customThemeColors').hidden = form.querySelector('[data-pref="theme"]').value !== 'custom';
      const flip = form.querySelector('[data-pref="landscapeFlip"]');
      if (flip)
        flip.closest('label').hidden = form.querySelector('[data-pref="screenMode"]').value !== 'landscape';
      const enabled = form.querySelector('[data-pref="background.enabled"]').checked,
        opacity = Number(form.querySelector('[data-pref="background.opacity"]').value),
        source = $('webBackgroundSource').value,
        active = enabled && opacity > 0;
      for (const key of ['background.mode', 'background.type', 'background.zoom']) {
        const el = form.querySelector('[data-pref="' + key + '"]');
        el.disabled =
          !active ||
          (key === 'background.type' && source !== 'url') ||
          (key === 'background.zoom' &&
            form.querySelector('[data-pref="background.mode"]').value !== 'follow');
      }
      $('webBackgroundURL').disabled = !active || source !== 'url';
      $('webBackgroundFile').disabled = !active;
      updateSoundTotal();
      updateSoundMatrix();
    }
    for (const el of [
      form.querySelector('[data-pref="theme"]'),
      form.querySelector('[data-pref="background.enabled"]'),
      form.querySelector('[data-pref="background.opacity"]'),
      form.querySelector('[data-pref="background.mode"]'),
      form.querySelector('[data-pref="beatSound.type"]'),
      form.querySelector('[data-pref="screenMode"]'),
      $('webBackgroundSource'),
    ]) {
      el.addEventListener('input', updateDependencies);
      el.addEventListener('change', updateDependencies);
    }
    const fileChange = $('webBackgroundFile').onchange;
    $('webBackgroundFile').onchange = (event) => {
      fileChange(event);
      updateDependencies();
    };
    updateDependencies();
    root.DCUpdateCenter?.render($('updateCenter'), { esc: e, toast: hooks.toast });
    root.DCSaveCenter?.render($('saveCenter'), { esc: e, toast: hooks.toast });
    lazy.parts = () => {
      delete lazy.parts;
      root.DCOptional?.panel?.($('optionalPanel'));
    };
    if (openPage === 'parts') lazy.parts();
    root.DCSillyMode?.renderSetting($('sillyMode'), { esc: e });
    root.DCBuiltin?.render($('builtinCenter'), { esc: e });
    function updateSoundTotal() {
      const custom = ['beatSound', 'answerSound'].some(
          (k) => form.querySelector(`[data-pref="${k}.type"]`).value === 'custom',
        ),
        a = custom ? Number(form.querySelector('[data-pref="beatSound.delay1Ms"]').value) || 0 : 0,
        b = Number(form.querySelector('[data-pref="beatSound.delay2Ms"]').value) || 0;
      $('beatSoundDelayTotal').textContent = '合计 ' + +(a + b).toFixed(3) + ' ms';
      // the file can always be uploaded; its own timing counts only while a sound uses it
      for (const el of $('customBeatSoundFields').querySelectorAll('input:not([type=file]),button'))
        el.disabled = !custom;
    }
    // 6.21.1: which sound is heard where, from the form as it is now
    function soundOn(key) {
      const v = (k) => form.querySelector(`[data-pref="${k}"]`);
      if (key === 'volume') return Number(v('volume').value) > 0;
      return v(key + '.enabled').checked && Number(v(key + '.volume').value) > 0;
    }
    function updateSoundMatrix() {
      const SCENES = [
          ['editor', '编辑区播放'],
          ['show', '3D 演出'],
          ['play', '谱面试玩'],
          ['keytest', '键位测试'],
          ['library', '歌曲库试听'],
        ],
        SOUND_ROWS = [
          ['volume', '主音乐', ['editor', 'show', 'play', 'library']],
          ['beatSound', '节拍音', ['editor', 'show', 'play']],
          ['answerSound', '正解音', ['editor', 'show', 'play']],
          ['hitSound', '打击音', ['play', 'keytest']],
        ],
        UI_ROWS = [
          ['uiConfirm', '确认类按钮'],
          ['uiWarn', '警告弹窗'],
          ['uiScene', '场景切换'],
        ];
      const mark = (on, cell) =>
        on
          ? `<td class="on" data-sound-cell="${cell}" title="启用">√</td>`
          : `<td class="off" data-sound-cell="${cell}" title="此处会用到，但已关闭或音量为 0">⚪</td>`;
      $('soundMatrix').innerHTML =
        `<table><thead><tr><th scope="col">声音</th>${SCENES.map(([, n]) => `<th scope="col">${n}</th>`).join('')}</tr></thead><tbody>${SOUND_ROWS.map(
          ([key, name, scenes]) =>
            `<tr><th scope="row">${name}</th>${SCENES.map(([id]) => (scenes.includes(id) ? mark(soundOn(key), key + ':' + id) : `<td data-sound-cell="${key}:${id}"></td>`)).join('')}</tr>`,
        ).join('')}</tbody></table>`;
      $('soundMatrixUi').innerHTML =
        `<table><thead><tr><th scope="col">声音</th><th scope="col">整个界面</th></tr></thead><tbody>${UI_ROWS.map(([key, name]) => `<tr><th scope="row">${name}</th>${mark(soundOn(key), key + ':ui')}</tr>`).join('')}</tbody></table>`;
    }
    // ticking a sound whose volume is 0 turns it up to 100%
    for (const key of ['beatSound', 'answerSound', 'hitSound', 'uiConfirm', 'uiWarn', 'uiScene']) {
      const box = form.querySelector(`[data-pref="${key}.enabled"]`),
        range = form.querySelector(`[data-pref="${key}.volume"]`);
      box?.addEventListener('change', () => {
        if (box.checked && !(Number(range.value) > 0)) {
          range.value = '100';
          range.nextElementSibling.textContent = '100';
        }
        updateSoundMatrix();
      });
      range?.addEventListener('input', updateSoundMatrix);
    }
    form.querySelector('[data-pref="volume"]')?.addEventListener('input', updateSoundMatrix);
    for (const b of form.querySelectorAll('[data-delay-step]'))
      b.onclick = () => {
        const el = form.querySelector('[data-pref="beatSound.delay2Ms"]');
        el.value = String(Math.max(-10000, Math.min(10000, (Number(el.value) || 0) + +b.dataset.delayStep)));
        updateSoundTotal();
      };
    for (const el of form.querySelectorAll('[data-pref^="beatSound."],[data-pref="answerSound.type"]')) {
      el.addEventListener('input', updateSoundTotal);
      el.addEventListener('change', updateSoundTotal);
    }
    function ensureSoundReady() {
      if (soundJob) throw Error('音效正在分析，请稍候');
    }
    async function soundFile(file) {
      if (file.size > 10 * 1024 * 1024) throw Error('节拍音文件不能超过 10 MB');
      const mime =
        file.type ||
        (/\.wav$/i.test(file.name) ? 'audio/wav' : /\.ogg$/i.test(file.name) ? 'audio/ogg' : 'audio/mpeg');
      if (!mime.startsWith('audio/')) throw Error('请选择音频文件');
      return { name: file.name.slice(0, 200), mime, data: new Uint8Array(await file.arrayBuffer()) };
    }
    $('webBeatSoundFile').onchange = (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      const revision = ++soundRevision;
      soundJob = (async () => {
        if (!hooks.beatAudio) throw Error('此浏览器暂不支持音效解码');
        status('正在读取并分析音效…');
        const record = await soundFile(file);
        await hooks.beatAudio.decode(record);
        const auto = form.querySelector('[data-pref="beatSound.autoCalibrate"]').checked,
          ms = auto ? await hooks.beatAudio.analyze(record) : null;
        if (!form.isConnected || revision !== soundRevision) return;
        pendingSound = record;
        p.beatSound.customName = record.name;
        $('webBeatSoundName').textContent = record.name;
        if (ms !== null) form.querySelector('[data-pref="beatSound.delay1Ms"]').value = String(ms);
        updateSoundTotal();
        status(
          auto
            ? '起音已校准为 ' + ms + ' ms，可试听并调整二级延迟'
            : '音效已读取，请确认一级延迟；无前置静音可设为 0',
        );
      })()
        .catch((error) => status(error.message))
        .finally(() => {
          if (revision === soundRevision) soundJob = null;
        });
    };
    $('analyzeBeatSound').onclick = async () => {
      try {
        ensureSoundReady();
        if (!hooks.beatAudio) throw Error('此浏览器暂不支持音效分析');
        soundJob = hooks.beatAudio.analyze(pendingSound || soundRecord);
        const ms = await soundJob;
        if (!form.isConnected) return;
        form.querySelector('[data-pref="beatSound.delay1Ms"]').value = String(ms);
        updateSoundTotal();
        status('起音已校准为 ' + ms + ' ms');
      } catch (error) {
        status(error.message);
      } finally {
        soundJob = null;
      }
    };
    for (const b of form.querySelectorAll('[data-sound-try]'))
      b.onclick = async () => {
        try {
          ensureSoundReady();
          if (!hooks.beatAudio) throw Error('此浏览器暂不支持音效试听');
          const key = b.dataset.soundTry,
            v = collect(),
            type = v[key].type;
          if (type === 'custom' && !(pendingSound || soundRecord)) throw Error('还没有上传音效');
          b.classList.add('playing');
          await hooks.beatAudio.audition(
            { ...v.beatSound, type, volume: v[key].volume || 100 },
            pendingSound || soundRecord,
          );
          status('试听：' + (root.DCBeatSound?.TYPES.find(([id]) => id === type)?.[1] || '上传音效'));
        } catch (error) {
          status(error.message);
        } finally {
          b.classList.remove('playing');
        }
      };
    const once = (key, job) => {
      lazy[key] = () => {
        delete lazy[key];
        job();
      };
      if (openPage === key && !form.querySelector(`[data-settings-page="${key}"]`).hidden) lazy[key]();
    };
    once('cursor', () => root.DCCursors.bind(status));
    once('font', () => root.DCFonts?.panel($('fontPanel')));
    async function commit(value) {
      ensureSoundReady();
      const local =
          value.background.enabled && value.background.opacity > 0 && value.background.source === 'local',
        records = pendingFile && local ? { background: await fileRecord(pendingFile) } : {};
      if (pendingSound) records.beatSound = pendingSound;
      return commitPreferences(value, records);
    }

    // Pages that open a tool: settings changed so far are applied first, then the tool opens.
    const LAUNCH = {
      // 6.18.7: only the key test (no chart to pick): window.DCKeyTest from app/labs.js
      keytest: () => (root.DCKeyTest ? root.DCKeyTest() : $('playLabBtn').click()),
      storage: () => root.DCStorageReport?.open(),
      tasklog: () => root.DCTask?.historyModal(),
      update: () => root.DCUpdateTerminal?.open(),
    };
    const REPLACES = ['keytest', 'storage', 'tasklog'];
    const toEditor = form.querySelector('#settingsToEditor');
    if (toEditor)
      toEditor.onclick = async () => {
        try {
          await commit(collect());
        } catch (err) {
          return status(err.message);
        }
        close();
        root.DCPages.show('library');
      };
    for (const b of form.querySelectorAll('[data-settings-launch]'))
      b.onclick = async () => {
        try {
          await commit(collect());
        } catch (err) {
          return status(err.message);
        }
        // 6.21.1: a tool that opens in this same window replaces 设置 when it is ready; closing first showed
        // the page underneath (主页) for a moment in between
        if (!REPLACES.includes(b.dataset.settingsLaunch)) close();
        LAUNCH[b.dataset.settingsLaunch]?.();
      };
    form.onsubmit = async (event) => {
      event.preventDefault();
      try {
        const messages = await commit(collect());
        close();
        hooks.toast(['网页设置已保存', ...messages].join('；'));
      } catch (err) {
        status(err.message);
      }
    };
    $('exportWebSettings').onclick = async () => {
      try {
        ensureSoundReady();
        const value = collect(),
          output = S.pack(value),
          records = {
            background:
              pendingFile &&
              value.background.enabled &&
              value.background.opacity > 0 &&
              value.background.source === 'local'
                ? await fileRecord(pendingFile)
                : backgroundRecord,
            cursor: cursorRecord,
            beatSound: pendingSound || soundRecord,
          };
        output.mediaRefs = {};
        if (records.beatSound) output.mediaRefs.beatSound = mediaRef(records.beatSound);
        if (value.background.source === 'local' && records.background)
          output.mediaRefs.background = mediaRef(records.background);
        if (value.cursorOverride && records.cursor) output.mediaRefs.cursor = mediaRef(records.cursor);
        if ($('includeWebMedia').checked) {
          output.media = {};
          for (const [key, record] of Object.entries(records))
            if (record) {
              let binary = '';
              for (let i = 0; i < record.data.length; i += 32768)
                binary += String.fromCharCode(...record.data.slice(i, i + 32768));
              output.media[key] = { name: record.name, mime: record.mime, base64: btoa(binary) };
            }
        }
        hooks.download(JSON.stringify(output, null, 2), 'DanceCube-web-settings.json', 'application/json');
        status('已导出网站设置');
      } catch (err) {
        status(err.message);
      }
    };
    $('importWebSettings').onchange = async (event) => {
      try {
        const file = event.target.files[0];
        if (!file) return;
        const raw = JSON.parse(await file.text()),
          value = S.unpack(raw),
          records = readMedia(raw.media || {}),
          refs = raw.mediaRefs || {};
        if (typeof refs !== 'object' || Array.isArray(refs)) throw Error('配置媒体校验信息无效');
        const messages = await commitPreferences(value, records, refs);
        pendingFile = null;
        close();
        hooks.toast(['已导入并应用网站设置', ...messages].join('；'));
      } catch (err) {
        status('导入失败：' + err.message);
      } finally {
        event.target.value = '';
      }
    };
    $('restoreWebDefaults').onclick = () => ($('webResetConfirm').hidden = false);
    $('settingsResetAll').onclick = () => root.DCResetAll?.();
    $('confirmWebDefaults').onclick = async () => {
      try {
        const messages = await commitPreferences(clone(root.DCProject.DEFAULT_SETTINGS), defaultRecords);
        close();
        hooks.toast(['网页默认设置已恢复', ...messages].join('；'));
      } catch (err) {
        status('恢复默认失败：' + err.message);
      }
    };
  }

  root.DCWebSettings = {
    loadDefaults,
    init,
    apply,
    theme,
    open,
    previewCursor,
    drawCursor,
    cursorSupport,
    clearMedia,
    mediaRef,
    get cursor() {
      return cursorImage;
    },
  };
})(window);
