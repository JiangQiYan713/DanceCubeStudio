/* Local classic-6K playtest. No chart mutation, score upload or frame-rate cap. */
(function (root) {
  'use strict';
  const C = root.DCCore,
    P = root.DCPlayCore,
    $ = (id) => document.getElementById(id),
    esc = (s) =>
      String(s).replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  const labels = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' },
    colors = { perfect: '#ffde79', great: '#65dfff', good: '#9bffa5', miss: '#ff738d' };
  let active = null,
    preferences = null;
  const ZONES = { size: 3.5, distance: 1, slideSize: 1.5, slideDistance: 1.7, stretch: 75 },
    STORE = 'dc-studio-play-prefs';
  const defaults = () => ({
    mode: 'standard',
    custom: [40, 60, 80, 99],
    speed: 5.6,
    brightness: 5,
    volume: 65,
    offset: 0,
    visualOffset: 0,
    showPads: true,
    hitFx: 100,
    padFeedback: 0,
    hitSound: false,
    hitSoundType: 'rim',
    hitSoundVolume: 100,
    answerSound: true,
    answerSoundType: 'wood',
    answerSoundVolume: 100,
    syncSize: true,
    syncDistance: true,
    allSize: ZONES.size,
    allDistance: ZONES.distance,
    slideSize: ZONES.slideSize,
    slideDistance: ZONES.slideDistance,
    slideStretch: ZONES.stretch,
    pads: Array.from({ length: 6 }, (_, i) => ({
      key: 'Digit' + (i + 1),
      distance: ZONES.distance,
      size: ZONES.size,
    })),
    slidePads: Array.from({ length: 6 }, () => ({ distance: ZONES.slideDistance, size: ZONES.slideSize })),
    ...root.DCPlayStatus.DEFAULTS,
    // 键位测试 only (6.10.0): its own zone display, where its notes appear and where they go.
    keyTestPads: true,
    keyTestNotes: true,
    viewScale: 100,
    viewX: 0,
    viewY: 0,
    keyTestSpawn: 'judge',
    keyTestVanish: 'screen',
    prefsVersion: PREFS_VERSION,
  });
  /* Setups kept before 6.10.0 still hold the old defaults; those values move to the new ones, values the
     player changed stay. */
  const PREFS_VERSION = 3,
    // 6.10.0 set the click zones 1.3 from the centre; 6.10.1 goes back to 1.
    DEFAULTS_V2 = { allDistance: 1.3 },
    OLD_DEFAULTS = {
      hitSoundVolume: 60,
      answerSound: false,
      answerSoundVolume: 60,
      allSize: 3,
      allDistance: 1,
      slideSize: 1.6,
      slideDistance: 1.3,
      slideStretch: 50,
      statusTaper: 0.55,
      statusSize: 1,
      statusDistance: 0.38,
      statusInset: 2,
      statusOpacity: 85,
    };
  function upgrade(saved, base) {
    if (!saved || saved.prefsVersion >= PREFS_VERSION) return saved;
    const out = { ...saved, prefsVersion: PREFS_VERSION };
    if (saved.prefsVersion === 2) {
      for (const [key, old] of Object.entries(DEFAULTS_V2)) if (out[key] === old) out[key] = base[key];
      if (Array.isArray(out.pads))
        out.pads = out.pads.map((p) => (p?.distance === 1.3 ? { ...p, distance: ZONES.distance } : p));
      return out;
    }
    for (const [key, old] of Object.entries(OLD_DEFAULTS)) if (out[key] === old) out[key] = base[key];
    for (const [list, size, distance, newSize, newDistance] of [
      ['pads', 3, 1, ZONES.size, ZONES.distance],
      ['slidePads', 1.6, 1.3, ZONES.slideSize, ZONES.slideDistance],
    ])
      if (Array.isArray(out[list]))
        out[list] = out[list].map((p) => ({
          ...p,
          size: p?.size === size ? newSize : p?.size,
          distance: p?.distance === distance ? newDistance : p?.distance,
        }));
    return out;
  }
  /* 6.21.1: 节拍音, 正解音 and 打击音 are the website's (设置 › 声音): the setup shows them and writes changes
     back there; h.sounds() reads them, h.setSounds(patch) saves them. */
  let soundHooks = null;
  const SOUND_KEYS = [
    ['beatSound', 'metronome'],
    ['answerSound', 'answer'],
    ['hitSound', 'hit'],
  ];
  function fromWeb(config, h) {
    soundHooks = h;
    const s = h.sounds?.();
    if (!s) return;
    for (const [key, name] of SOUND_KEYS) {
      config[key] = !!(s[name].enabled && s[name].volume > 0);
      config[key + 'Type'] = s[name].type;
      config[key + 'Volume'] = s[name].volume;
    }
    config.beatEveryBeat = !!s.metronome.everyBeat;
    config.answerHoldTails = !!s.answer.holdTails;
  }
  function toWeb(config) {
    if (!soundHooks?.setSounds) return;
    const patch = {};
    for (const [key] of SOUND_KEYS)
      if (config[key + 'Type'] !== undefined)
        patch[key] = { enabled: !!config[key], type: config[key + 'Type'], volume: config[key + 'Volume'] };
    soundHooks.setSounds(patch);
  }
  /* The last setup is kept in this browser, without the preview settings it was opened with. */
  function remember(config) {
    toWeb(config);
    preferences = C.clone(config);
    delete preferences.previewPrefs;
    try {
      root.localStorage.setItem(STORE, JSON.stringify(preferences));
    } catch {}
  }
  function recall() {
    if (preferences) return preferences;
    try {
      const base = defaults(),
        saved = upgrade(JSON.parse(root.localStorage.getItem(STORE)), base),
        value = {};
      for (const key of Object.keys(base))
        if (typeof saved?.[key] === typeof base[key]) value[key] = saved[key];
      validConfig({ ...base, ...value });
      preferences = value;
    } catch {}
    return preferences;
  }
  /* Both zone sets share one scale, so they stay aligned with the playfield on every screen. */
  const slidePads = (config) =>
      (config.slidePads || config.pads).map((p) => ({ ...p, stretch: (config.slideStretch || 0) / 100 })),
    zoneFit = (config) => P.fitScale([...config.pads, ...slidePads(config)]);
  /* The setup dialog: the items on the left (a bar on top on phones), one at a time on the right. */
  const SETUP_PAGES = [
    ['pick', '选择谱面'],
    ['range', '游玩范围与计分'],
    ['view', '画面与校准'],
    ['sound', '声音'],
    ['pads', '判定区与热键'],
    ['status', '键位状态提示区'],
    ['keytest', '键位测试'],
  ];
  const SOUND_FIELDS = [
      ['playHitSound', 'hitSound'],
      ['playAnswerSound', 'answerSound'],
      ['playBeatSound', 'beatSound'],
    ],
    soundTypes = (h) => [
      ...root.DCBeatSound.TYPES,
      ...(h.beatRecord?.() ? [['custom', '网页设置中上传的音效']] : []),
    ];
  const keyToken = (code) => code.replace(/^Numpad([0-9])$/, 'Digit$1');
  const keyName = (code) =>
    ({ Space: '空格', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' })[code] ||
    code
      .replace(/^Digit/, '')
      .replace(/^Key/, '')
      .replace(/^Numpad/, '小键盘 ');
  const fmt = (t) =>
    `${t < 0 ? '−' : ''}${Math.floor(Math.abs(t) / 60)}:${(Math.abs(t) % 60).toFixed(2).padStart(5, '0')}`;
  function canvas2d(canvas, w, h) {
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return c;
  }
  function hex(c, x, y, r) {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = ((i * 60 - 90) * Math.PI) / 180,
        px = x + Math.cos(a) * r,
        py = y + Math.sin(a) * r;
      if (i) c.lineTo(px, py);
      else c.moveTo(px, py);
    }
    c.closePath();
  }
  /*
   * 6.10.5: one size and position for the whole playfield (frame, notes, touch zones, 键位状态提示区) in the
   * playtest and the key test. The size is a percentage; the offsets are percentages of the shorter side of
   * the screen, right and down positive. Everything is laid out as before and then moved on the canvas;
   * touches go the other way before they are hit-tested.
   */
  const VIEW = {
    viewScale: [50, 200, 100, '整体大小须为 50～200%'],
    viewX: [-50, 50, 0, '左右偏移须为 −50～50%'],
    viewY: [-50, 50, 0, '上下偏移须为 −50～50%'],
  };
  function viewOf(config, w, h) {
    const m = Math.min(w, h);
    return {
      s: (config.viewScale ?? 100) / 100,
      dx: ((config.viewX || 0) / 100) * m,
      dy: ((config.viewY || 0) / 100) * m,
      w,
      h,
    };
  }
  function applyView(c, v) {
    c.translate(v.w / 2 + v.dx, v.h / 2 + v.dy);
    c.scale(v.s, v.s);
    c.translate(-v.w / 2, -v.h / 2);
  }
  const toScreen = (v, x, y) => [(x - v.w / 2) * v.s + v.w / 2 + v.dx, (y - v.h / 2) * v.s + v.h / 2 + v.dy],
    fromScreen = (v, x, y) => [(x - v.w / 2 - v.dx) / v.s + v.w / 2, (y - v.h / 2 - v.dy) / v.s + v.h / 2];
  const VIEW_FIELDS = [
    ['viewScale', '整体大小', '%', 1],
    ['viewX', '左右偏移', '%', 1],
    ['viewY', '上下偏移', '%', 1],
  ];
  const viewText = (key, value) => (key === 'viewScale' ? value + '%' : (value > 0 ? '+' : '') + value + '%');
  /** The three sliders, in the setup (attr data-view) and over the key test (data-key-view). */
  function viewFields(config, attr) {
    return (
      VIEW_FIELDS.map(([key, name, , step]) => {
        const [min, max] = VIEW[key],
          value = config[key] ?? VIEW[key][2];
        return `<label class="range-field">${name} <output ${attr}-out="${key}">${viewText(key, value)}</output><input ${attr}="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
      }).join('') + `<button type="button" ${attr}-reset>恢复 100% · 不偏移</button>`
    );
  }
  /** Hooks the sliders made by viewFields to config; change() runs after each move. */
  function bindViewFields(scope, attr, config, change) {
    const sync = () =>
      scope.querySelectorAll(`[${attr}]`).forEach((input) => {
        const key = input.getAttribute(attr);
        input.value = config[key] ?? VIEW[key][2];
        scope.querySelector(`[${attr}-out="${key}"]`).textContent = viewText(key, +input.value);
      });
    scope.querySelectorAll(`[${attr}]`).forEach((input) => {
      input.oninput = () => {
        config[input.getAttribute(attr)] = +input.value;
        sync();
        change();
      };
    });
    scope.querySelector(`[${attr}-reset]`).onclick = () => {
      for (const key of Object.keys(VIEW)) config[key] = VIEW[key][2];
      sync();
      change();
    };
    return sync;
  }
  function sceneLayout(w, h, skin, config) {
    const l = root.DCPreview.layout(w, h, skin, config.previewPrefs || {}),
      target = Math.min(w, h) * 0.3 * zoneFit(config),
      factor = target / (l.radius * l.scale);
    l.scale *= factor;
    l.picture.scale *= factor;
    return l;
  }
  /*
   * 6.10.1: touch zones are outlines only, fully transparent, so the 键位状态提示区 and the notes under them
   * stay visible: click zones solid in the theme colour, slide zones dashed in cyan. A held zone (in the key
   * test, with 按键反馈 above 0) only gets a thicker outline.
   */
  const SLIDE_COLOR = '#4fd3ff';
  const accentOf = () =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#c0a0ff';
  function drawSlideZones(c, w, h, config) {
    c.save();
    c.setLineDash([7, 6]);
    c.lineWidth = 1.5;
    c.strokeStyle = SLIDE_COLOR;
    c.globalAlpha = 0.85;
    for (const p of P.pads(w, h, slidePads(config), zoneFit(config))) {
      c.beginPath();
      P.outline(p).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.stroke();
    }
    c.restore();
  }
  function drawTapZones(c, list, held = [], feedback = 0) {
    c.save();
    c.strokeStyle = accentOf();
    c.globalAlpha = 0.9;
    for (const p of list) {
      c.lineWidth = held[p.lane] && feedback > 0 ? 3.5 : 1.5;
      hex(c, p.x, p.y, p.r);
      c.stroke();
    }
    c.restore();
  }
  function drawPads(c, w, h, config, held = []) {
    const list = P.pads(w, h, config.pads, zoneFit(config));
    if (config.showPads === false) return list;
    drawTapZones(c, list, held, config.padFeedback);
    drawSlideZones(c, w, h, config);
    return list;
  }
  const validPad = (p) =>
    Number.isFinite(p.distance) && Number.isFinite(p.size) && p.distance > 0 && p.size > 0;
  function validConfig(config) {
    if (!Number.isFinite(config.hitFx ?? 100) || config.hitFx < 0 || config.hitFx > 100)
      throw Error('打击特效强度须为 0～100%');
    if (
      !Number.isFinite(config.speed) ||
      config.speed < 1 ||
      config.speed > 12 ||
      !Number.isFinite(config.brightness) ||
      config.brightness < 0 ||
      config.brightness > 100 ||
      !Number.isFinite(config.volume) ||
      config.volume < 0 ||
      config.volume > 100
    )
      throw Error('请检查流速、亮度与音量范围');
    if (![config.hitSoundVolume ?? 0, config.answerSoundVolume ?? 0].every((v) => v >= 0 && v <= 100))
      throw Error('打击音与正解音音量须为 0～100%');
    P.windows(config.mode, config.custom);
    const keys = config.pads.map((p) => keyToken(p.key));
    if (new Set(keys).size !== 6) throw Error('六个轨道请设置不同的热键（数字行与小键盘数字视为同一键）');
    const slide = slidePads(config);
    if (![...config.pads, ...slide].every(validPad)) throw Error('键位大小和距离须为任意有限正数');
    // Not up to the centre: a finger crossing it would brush the tips of the other lanes.
    const stretch = config.slideStretch ?? 0;
    if (!Number.isFinite(stretch) || stretch < 0 || stretch > 80) throw Error('滑动区向中心拉长须为 0～80%');
    const overlap = P.overlappingPads(slide);
    if (overlap.length)
      throw Error(
        '轨道 ' +
          overlap.map((pair) => pair.map((i) => i + 1).join(' 与 ')).join('、') +
          ' 的滑动判定区重叠，请增大滑动区距离或缩小滑动区',
      );
    if (!Number.isFinite(config.padFeedback ?? 0) || config.padFeedback < 0 || config.padFeedback > 100)
      throw Error('按键反馈不透明度须为 0～100%');
    if (!Number.isFinite(config.visualOffset ?? 0) || Math.abs(config.visualOffset ?? 0) > 500)
      throw Error('音画偏移须在 −500～500 ms 内');
    if (!Number.isFinite(config.offset) || Math.abs(config.offset) > 500)
      throw Error('输入校准须在 −500～500 ms 内');
    for (const [key, [min, max, , message]] of Object.entries(VIEW)) {
      const value = config[key] ?? VIEW[key][2];
      if (!Number.isFinite(value) || value < min || value > max) throw Error(message);
    }
    root.DCPlayStatus.validate(config);
    return config;
  }
  async function open(h) {
    if (active) return;
    const songs = h
      .songs()
      .map((s) => ({ ...s, charts: s.charts.filter((c) => c.mode !== 'show') }))
      .filter((s) => s.charts.length);
    if (!songs.length) {
      h.toast('歌曲库里没有经典 6K 谱面，请先导入或创建');
      return;
    }
    const config = { ...defaults(), ...C.clone(recall() || {}) };
    fromWeb(config, h);
    config.previewPrefs = h.previewPrefs?.() || {};
    if (!preferences) {
      config.speed = config.previewPrefs.noteSpeed || config.speed;
      config.hitFx = config.previewPrefs.hitFx ?? 100;
    }
    config.volume = h.volume?.() ?? config.volume;
    h.open(
      h.header(
        h.mode === 'keytest'
          ? '◎ 键位测试 <span class="tiny-tag">判定区 · 热键 · 提示区</span>'
          : '▷ 谱面试玩 <span class="tiny-tag">实验室 · CLASSIC 6K</span>',
      ) +
        `<form id="playSetup" class="play-setup" data-page="pick"><nav class="play-nav" role="tablist" aria-label="试玩设置项目">${SETUP_PAGES.map(([id, name], i) => `<button type="button" role="tab" data-play-page="${id}" aria-selected="${i === 0}"><b>${i + 1}</b><span>${name}</span></button>`).join('')}</nav><div class="play-setup-main"><section class="play-section" data-page="pick" role="tabpanel"><h4><b>1</b>选择谱面</h4><p class="modal-copy">用键盘或触屏试玩本机歌曲。全时长游玩 / 局部练习均独立计分，编辑中的谱面不会被改写。</p><div class="play-pick"><div id="playArt" class="play-art" aria-hidden="true"><span>DC</span></div><div class="play-pick-fields"><label class="field">分组<select id="playGroup"></select></label><label class="field">歌曲<select id="playSong"></select></label><label class="field">经典 6K 难度<select id="playChart"></select></label></div></div></section><section class="play-section" data-page="range" role="tabpanel" hidden><h4><b>2</b>游玩范围与计分</h4><div class="two-fields"><label class="field">游玩范围<select id="playRange"><option value="full">全时长游玩</option><option value="part">局部时长练习</option></select></label><label class="field">计分方式<select id="playMode"><option value="standard">默认模式</option><option value="professional">专业模式</option><option value="custom">自定义模式</option></select></label></div><div id="playRangeFields" class="play-range" hidden><div class="play-range-track"><canvas id="playRangeStrip" aria-hidden="true"></canvas><input id="playFromSlider" type="range" min="0" max="1" step="0.001" value="0" aria-label="练习开始"><input id="playToSlider" type="range" min="0" max="1" step="0.001" value="1" aria-label="练习结束"></div><div class="two-fields"><label class="field">开始 · 音频秒数<input id="playFrom" type="number" min="0" step="0.001" value="0"></label><label class="field">结束 · 音频秒数<input id="playTo" type="number" min="0.001" step="0.001"></label></div><div class="play-mini"><canvas id="playMiniPreview" aria-label="练习区间谱面小窗预览"></canvas><div class="play-mini-side"><output id="playMiniTime">0:00.00</output><button type="button" id="playMiniStart">看开始处</button><button type="button" id="playMiniEnd">看结束处</button><button type="button" id="playMiniPlay" aria-pressed="false">▶ 预览区间</button><small>小窗只播放画面，不出声。拖动滑条时显示滑条所在时刻。</small></div></div></div><p id="playSelection" class="field-hint" role="status">正在读取歌曲时长…</p><div id="playCustom" class="play-custom" hidden>${['Perfect 内档 ＜', 'Perfect 外档 ＜', 'Great ＜', 'Good ＜ / Miss ≥'].map((label, i) => `<label class="field">${label}<input data-window="${i}" type="number" min="1" max="99" step="1" value="${config.custom[i]}">ms</label>`).join('')}</div><p id="playRules" class="field-hint"></p><p class="field-hint">按下点击区，或手指滑入另一轨的滑动区，都会触发一次单点操作。假键自动显示 Perfect，不计物量，也不会占用你的点击。每次按下优先作用于本轨最早可判定的一根音符；长条可松手再接回，持续按住不会激活下一根。</p><p class="field-hint">长条：超过 80% 为 Perfect，60%～80% 为 Great，5%～60% 为 Good，其余 Miss。所有模式相同；须在头部前 100ms 至尾部后 100ms 之间重新按下；（累计有效按住时长＋一次性 200ms）÷ 原长条时长。补偿只对已激活的长条生效，多次接回不重复添加。松手时超过 80% 将立即完成 Perfect。</p><p class="field-hint">这是本地实验室成绩，不写入官方账号。触控、音响与屏幕延迟会影响实际手感，可通过输入校准调整。</p></section><section class="play-section" data-page="view" role="tabpanel" hidden><h4><b>3</b>画面与校准</h4><div class="two-fields"><label class="field">音符流速<input id="playSpeed" type="number" min="1" max="12" step="0.1" value="${config.speed}" required></label><label class="field">背景亮度 · %<input id="playBrightness" type="number" min="0" max="100" value="${config.brightness}" required></label><label class="field">音画偏移 · ms<input id="playVisualOffset" type="number" min="-500" max="500" value="${config.visualOffset || 0}" required></label><label class="field">输入校准 · ms<input id="playOffset" type="number" min="-500" max="500" value="${config.offset}" required></label></div><label class="range-field">主音乐音量 <output id="playVolumeValue">${config.volume}%</output><input id="playVolume" type="range" min="0" max="100" step="1" value="${config.volume}"></label><label class="range-field">打击特效强度 <output id="playHitFxValue">${config.hitFx}%</output><input id="playHitFx" type="range" min="0" max="100" step="1" value="${config.hitFx}"></label><label class="range-field">按键反馈不透明度 <output id="playPadFeedbackValue">${config.padFeedback}%</output><input id="playPadFeedback" type="range" min="0" max="100" step="1" value="${config.padFeedback}"></label><p class="field-hint">0% 关闭触控键位的按下高亮；此项不影响皮肤打击特效或实际判定。</p><p class="field-hint">音画正值让画面晚到、负值提前；输入正值把判定时间后移、负值前移。试玩始终使用原速音频；流速仅影响视觉。默认不设帧率上限，实际由浏览器和屏幕刷新率决定。</p><button id="playAutoCalibration" type="button">120 BPM · 四拍音画 / 自动输入校准</button><label class="check-line"><input id="playShowPads" type="checkbox" ${config.showPads !== false ? 'checked' : ''}>游玩时显示触控键位（关闭后键位预览仍会显示，开始游戏才隐藏；判定不受影响）</label></section><section class="play-section" data-page="sound" role="tabpanel" hidden><h4><b>4</b>声音</h4><p class="field-hint">与 网页设置 › 声音 是同一套设置，在这里修改也会改那里。音量为 0 即不启用。</p><div class="play-sounds">${[
          ['BeatSound', '节拍音', '预卷的 4 拍，每拍响一次（网页设置里可改为每拍都响）'],
          ['AnswerSound', '正解音', '单点或长条头恰好越过判定线的瞬间发声，与是否按中无关'],
          ['HitSound', '打击音', '任意轨道从未按下变为按下的瞬间发声'],
        ]
          .map(([id, name, text]) => {
            const key = id[0].toLowerCase() + id.slice(1);
            return `<fieldset><label class="check-line"><input id="play${id}" type="checkbox" ${config[key] ? 'checked' : ''}><span><b>${name}</b><small>${text}</small></span></label><div class="two-fields"><label class="field">音色<select id="play${id}Type">${soundTypes(
              h,
            )
              .map(
                ([value, label]) =>
                  `<option value="${value}" ${value === config[key + 'Type'] ? 'selected' : ''}>${label}</option>`,
              )
              .join(
                '',
              )}</select></label><label class="field range-setting">音量 · %<input id="play${id}Volume" type="range" min="0" max="100" step="1" value="${config[key + 'Volume']}"><output>${config[key + 'Volume']}</output></label></div><button type="button" data-audition="${id}">试听</button></fieldset>`;
          })
          .join(
            '',
          )}</div></section><section class="play-section" data-page="pads" role="tabpanel" hidden><h4><b>5</b>判定区与热键</h4><p class="field-hint">点选热键后按下新键。数字行 / 小键盘数字通用；Esc 暂停。距离相对于中心，大小为独立倍率；布局会自动适配屏幕。</p><p class="field-hint"><b>点击</b>：手指按下的第一帧落在哪个<b>点击区</b>（主题色实线六边形），就触发哪一轨；落在重叠处时算离几何中心最近的轨道。按在所有点击区外不触发任何轨道，要主动划入某个滑动区才开始。<b>换轨</b>：手指划入另一轨的<b>滑动区</b>（青色虚线六边形）的瞬间，放下原来的轨道并触发新轨道。<b>按住</b>：手指仍在本轨点击区内，且没有划入新的滑动区；靠滑入得到的轨道，留在它的滑动区内也算按住。<b>放下</b>：手指抬起、离开点击区，或划入新的滑动区。点击区可以重叠；滑动区不能重叠，但可以从轨道判定点向中心拉长。</p><div class="two-fields play-pad-masters"><div><label class="check-line"><input id="playSyncSize" type="checkbox" ${config.syncSize ? 'checked' : ''}>六轨统一大小</label><label class="field">点击区大小 ×<input id="playAllSize" type="number" min="0" step="any" value="${config.allSize}"></label><label class="field">滑动区大小 ×<input id="playSlideSize" type="number" min="0" step="any" value="${config.slideSize}"></label></div><div><label class="check-line"><input id="playSyncDistance" type="checkbox" ${config.syncDistance ? 'checked' : ''}>六轨统一距离</label><label class="field">点击区距离 ×<input id="playAllDistance" type="number" min="0" step="any" value="${config.allDistance}"></label><label class="field">滑动区距离 ×<input id="playSlideDistance" type="number" min="0" step="any" value="${config.slideDistance}"></label></div></div><label class="range-field">滑动区向中心拉长 <output id="playSlideStretchValue">${config.slideStretch}%</output><input id="playSlideStretch" type="range" min="0" max="80" step="5" value="${config.slideStretch}"></label><p class="field-hint">勾选后锁定对应的逐轨输入并同步全局数值；取消勾选可独立调整。大小、距离均接受正数；滑动区重叠时无法开始试玩。默认点击区大小 3.5 倍、距离 1 倍；滑动区大小 1.5 倍、距离 1.7 倍，向中心拉长 75%。</p><div class="play-pad-table"><table><thead><tr><th>轨道</th><th>热键</th><th>点击距离</th><th>点击大小</th><th>滑动距离</th><th>滑动大小</th></tr></thead><tbody>${config.pads.map((p, i) => `<tr><th scope="row">轨道 ${i + 1}</th><td data-label="热键"><button type="button" class="play-bind" data-bind="${i}" aria-label="设置轨道 ${i + 1} 热键">${esc(keyName(p.key))}</button></td><td data-label="点击距离"><input aria-label="轨道 ${i + 1} 距离" data-pad="${i}" data-property="distance" type="number" min="0" step="any" value="${p.distance}" required></td><td data-label="点击大小"><input aria-label="轨道 ${i + 1} 大小" data-pad="${i}" data-property="size" type="number" min="0" step="any" value="${p.size}" required></td>${['distance', 'size'].map((key) => `<td data-label="${key === 'size' ? '滑动大小' : '滑动距离'}"><input aria-label="轨道 ${i + 1} 滑动区${key === 'size' ? '大小' : '距离'}" data-slide-pad="${i}" data-slide-property="${key}" type="number" min="0" step="any" value="${config.slidePads[i][key]}" required></td>`).join('')}</tr>`).join('')}</tbody></table></div><button id="playResetLayout" type="button">恢复默认键位</button></section><section class="play-section" data-page="status" role="tabpanel" hidden><h4><b>6</b>键位状态提示区</h4><p class="field-hint">每个轨道一个梯形（宽边朝外框，窄边朝中心），标着轨道编号。轨道被判定为按下时，编号加粗并填充主题色；松开后恢复。</p><label class="check-line"><input id="playStatusShow" type="checkbox" ${config.statusShow ? 'checked' : ''}>游玩和键位测试时显示</label>${[
          ['statusTaper', '梯度 · 窄边 ÷ 宽边', 0.1, 1, 0.05, ''],
          ['statusSize', '大小', 0.2, 3, 0.05, '×'],
          ['statusDistance', '中心距离', 0, 1.6, 0.01, '×'],
          ['statusInset', '填充与边框的距离', 0, 20, 0.5, 'px'],
          ['statusOpacity', '填充不透明度', 0, 100, 1, '%'],
        ]
          .map(
            ([key, label, min, max, step, unit]) =>
              `<label class="range-field">${label} <output data-status-value="${key}">${config[key]}${unit}</output><input data-status="${key}" data-unit="${unit}" type="range" min="${min}" max="${max}" step="${step}" value="${config[key]}"></label>`,
          )
          .join(
            '',
          )}<p class="field-hint">默认梯度 0.75、大小 1.3 倍、中心距离 1.3 倍（相对外框半径）、填充距边框 3.5 px、不透明度 68%。键位预览里轨道 1 显示为按下状态。</p></section><section class="play-section" data-page="keytest" role="tabpanel" hidden><h4><b>7</b>键位测试</h4><p class="field-hint">没有谱面的测试空间：按下或滑入后放出一根音符，按住多久就有多长，用来检查判定区是否顺手。不计分、不记录。短于 100ms 的按下显示为单点；不同轨道在 40ms 内先后按下显示为多押。测试画面上方显示总生成的物量、最近 1 秒的物量和当前被激发的键位数（关闭音符生成时按按下次数统计）。</p><label class="check-line"><input id="playKeyTestPads" type="checkbox" ${config.keyTestPads !== false ? 'checked' : ''}>显示判定区（只对键位测试有效，和正式试玩的设置分开）</label><label class="check-line"><input id="playKeyTestNotes" type="checkbox" ${config.keyTestNotes !== false ? 'checked' : ''}>启用音符生成（关闭后按下不放出音符，只看判定区、键位状态提示区和计数）</label><div class="two-fields"><label class="field">音符生成点<select id="playKeyTestSpawn"><option value="centre" ${config.keyTestSpawn === 'centre' ? 'selected' : ''}>中心孵化，和预览一样</option><option value="judge" ${config.keyTestSpawn !== 'centre' ? 'selected' : ''}>从判定点发散</option></select></label><label class="field">音符消失点<select id="playKeyTestVanish"><option value="screen" ${config.keyTestVanish !== 'judge' ? 'selected' : ''}>超出画面</option><option value="judge" ${config.keyTestVanish === 'judge' ? 'selected' : ''}>抵达判定点</option></select></label></div><p id="playKeyTestHint" class="field-hint"></p><button id="playKeyTest" type="button" class="primary">键位测试 ↗ 全屏</button><fieldset class="play-view-fields" id="playViewFields"><legend>画面整体调整 · 试玩与键位测试共用</legend><p class="field-hint">边框、音符、判定区与键位状态提示区一起缩放和移动，背景图不动。偏移按屏幕短边的百分比计算，正值向右、向下。测试中可点“整体调整”边看边调，退出后保留在这里。</p>${viewFields(config, 'data-view')}</fieldset></section></div><aside class="play-setup-aside" aria-label="键位预览"><div class="eyebrow">TOUCH & KEYBOARD</div><h4>六边形键位预览</h4><canvas id="playLayout" aria-label="六轨键位布局预览"></canvas></aside><div class="play-setup-footer"><p id="playError" role="alert"></p><button type="button" data-close>取消</button><button id="playStart" type="submit" class="primary" disabled>开始试玩 ↗ 全屏</button></div></form>`,
      true,
    );
    const form = $('playSetup'),
      modal = $('modal'),
      ab = new AbortController(),
      cache = new Map();
    let selected = null,
      selectionToken = 0,
      closeCalibration = null;
    function drawLayout() {
      if (!form.isConnected) return;
      const canvas = $('playLayout'),
        w = canvas.getBoundingClientRect().width || 340,
        // The height is set per layout in play.css; drawing with another one would squash the picture.
        hg = canvas.getBoundingClientRect().height || 360,
        c = canvas2d(canvas, w, hg);
      c.clearRect(0, 0, w, hg);
      if (![...config.pads, ...slidePads(config)].every(validPad)) return;
      const l = sceneLayout(w, hg, h.skin(), config);
      c.save();
      applyView(c, viewOf(config, w, hg));
      root.DCPreview.drawFrame(c, h.skin(), l);
      // The preview always shows the zones; hiding them starts with the game itself.
      drawPads(c, w, hg, { ...config, showPads: true });
      // Lane 1 is shown pressed, so that the fill can be judged while it is set.
      try {
        root.DCPlayStatus.validate(config);
        root.DCPlayStatus.draw(c, l, { ...config, statusShow: true }, [true]);
      } catch {
        /* A value out of range: the message is shown under the form. */
      }
      c.restore();
    }
    function ruleText() {
      const mode = $('playMode').value;
      config.mode = mode;
      $('playCustom').hidden = mode !== 'custom';
      form.querySelectorAll('[data-window]').forEach((e) => (e.disabled = mode !== 'custom'));
      const a = mode === 'custom' ? config.custom : P.windows(mode);
      $('playRules').textContent =
        `单点：Perfect < ${a[1]}ms（内档 < ${a[0]}ms），Great < ${a[2]}ms，Good < ${a[3]}ms，其余 Miss。两档 Perfect 均为 100 分。未操作单点在到线后 100ms 消失。`;
    }
    function readConfig() {
      for (const [id, key] of [
        ['playSpeed', 'speed'],
        ['playBrightness', 'brightness'],
        ['playVolume', 'volume'],
        ['playOffset', 'offset'],
        ['playVisualOffset', 'visualOffset'],
        ['playHitFx', 'hitFx'],
        ['playPadFeedback', 'padFeedback'],
        ['playHitSoundVolume', 'hitSoundVolume'],
        ['playAnswerSoundVolume', 'answerSoundVolume'],
        ['playBeatSoundVolume', 'beatSoundVolume'],
      ])
        config[key] = +$(id).value;
      for (const [id, key] of SOUND_FIELDS) {
        config[key] = $(id).checked;
        config[key + 'Type'] = $(id + 'Type').value;
      }
      form.querySelectorAll('[data-window]').forEach((e) => (config.custom[+e.dataset.window] = +e.value));
      form
        .querySelectorAll('[data-pad]')
        .forEach((e) => (config.pads[+e.dataset.pad][e.dataset.property] = +e.value));
      form
        .querySelectorAll('[data-slide-pad]')
        .forEach((e) => (config.slidePads[+e.dataset.slidePad][e.dataset.slideProperty] = +e.value));
      config.showPads = $('playShowPads').checked;
      config.statusShow = $('playStatusShow').checked;
      config.keyTestPads = $('playKeyTestPads').checked;
      config.keyTestNotes = $('playKeyTestNotes').checked;
      config.keyTestSpawn = $('playKeyTestSpawn').value === 'centre' ? 'centre' : 'judge';
      config.keyTestVanish = $('playKeyTestVanish').value === 'judge' ? 'judge' : 'screen';
      form.querySelectorAll('[data-status]').forEach((e) => (config[e.dataset.status] = +e.value));
      return validConfig(config);
    }
    function selectionInfo() {
      if (!selected) return;
      try {
        validConfig(config);
        const part = $('playRange').value === 'part',
          model = P.prepare(selected.chart, {
            duration: selected.buffer.duration,
            start: part ? +$('playFrom').value : null,
            end: part ? +$('playTo').value : null,
          });
        $('playSelection').textContent =
          `${fmt(model.start)}～${fmt(model.end)} · ${model.total.toLocaleString()} 物量 · 满分 ${model.maxScore.toLocaleString()}${selected.chart.rec?.status === 'pending' ? ' · REC 草稿，请对照原谱核验' : ''}${selected.background ? '' : ' · 无曲绘，将使用纯色背景'}`;
        $('playError').textContent = '';
        $('playStart').disabled = false;
      } catch (e) {
        $('playError').textContent = e.message;
        $('playStart').disabled = true;
      }
    }
    /* Practice range: two sliders over a strip of the notes, and a small silent window of the chart. */
    let mini = null,
      miniRaf = 0,
      miniAt = 0;
    const duration = () => selected?.buffer.duration || 0;
    function rangeFromSliders(moved) {
      const d = duration();
      if (!d) return;
      let from = +$('playFromSlider').value,
        to = +$('playToSlider').value;
      const gap = Math.min(0.5, d / 4);
      if (to - from < gap) {
        if (moved === 'from') from = Math.max(0, to - gap);
        else to = Math.min(d, from + gap);
      }
      $('playFromSlider').value = from;
      $('playToSlider').value = to;
      $('playFrom').value = from.toFixed(3);
      $('playTo').value = to.toFixed(3);
      drawStrip();
      showMini(moved === 'to' ? to : from);
      selectionInfo();
    }
    function slidersFromNumbers() {
      $('playFromSlider').value = +$('playFrom').value || 0;
      $('playToSlider').value = +$('playTo').value || duration();
      drawStrip();
      showMini(+$('playFrom').value || 0);
    }
    function drawStrip() {
      const canvas = $('playRangeStrip');
      if (!canvas || !selected || $('playRangeFields').hidden) return;
      const box = canvas.getBoundingClientRect(),
        w = box.width || 300,
        hg = box.height || 46,
        c = canvas2d(canvas, w, hg),
        d = duration(),
        from = +$('playFrom').value,
        to = +$('playTo').value,
        x = (t) => (t / d) * w,
        style = getComputedStyle(document.documentElement),
        accent = style.getPropertyValue('--accent').trim() || '#c0a0ff';
      c.clearRect(0, 0, w, hg);
      c.fillStyle = accent;
      for (const n of mini?.model.items || []) {
        const row = C.LAYOUTS.dancecube.indexOf(n.n.lane),
          y = 4 + (row * (hg - 8)) / 6;
        c.globalAlpha = n.time >= from && n.time <= to ? 0.95 : 0.3;
        c.fillRect(
          x(n.time),
          y,
          Math.max(1.5, n.end !== null ? x(n.end) - x(n.time) : 1.5),
          (hg - 8) / 6 - 1,
        );
      }
      c.globalAlpha = 0.5;
      c.fillStyle = '#000';
      c.fillRect(0, 0, x(from), hg);
      c.fillRect(x(to), 0, w - x(to), hg);
      c.globalAlpha = 1;
    }
    function buildMini() {
      mini = null;
      if (!selected) return;
      const model = P.prepare(selected.chart, { duration: duration() }),
        nodes = C.scrollNodes(model.chart),
        visual = model.items.map((n) => ({
          ...n,
          scroll: C.scrollIntegral(nodes, 0, n.time),
          endScroll: n.end === null ? null : C.scrollIntegral(nodes, 0, n.end),
        }));
      mini = {
        model,
        nodes,
        chords: C.chordHighlights(model.chart.notes),
        index: new root.DCRhythm.PreviewIndex(visual, nodes, root.DCPreview.motionRate(config.speed)),
      };
    }
    function showMini(time) {
      miniAt = time;
      const canvas = $('playMiniPreview');
      if (!canvas || !mini || $('playRangeFields').hidden) return;
      const box = canvas.getBoundingClientRect(),
        w = box.width || 220,
        hg = box.height || 200,
        c = canvas2d(canvas, w, hg),
        skin = h.skin(),
        l = root.DCPreview.layout(w, hg, skin, config.previewPrefs || {});
      c.clearRect(0, 0, w, hg);
      c.fillStyle = '#05060c';
      c.fillRect(0, 0, w, hg);
      root.DCPreview.drawFrame(c, skin, l);
      const scrollNow = C.scrollIntegral(mini.nodes, 0, time);
      for (const item of mini.index.query(time))
        if (time < (item.end !== null && !item.fake ? item.end : item.time))
          root.DCPreview.drawClassicNote(c, skin, l, item, {
            time,
            scrollNow,
            speed: config.speed,
            multi: mini.chords.has(item.id),
            prefs: config.previewPrefs || {},
          });
      $('playMiniTime').textContent = fmt(time);
    }
    function stopMini() {
      cancelAnimationFrame(miniRaf);
      miniRaf = 0;
      $('playMiniPlay')?.setAttribute('aria-pressed', 'false');
      if ($('playMiniPlay')) $('playMiniPlay').textContent = '▶ 预览区间';
    }
    function playMini() {
      if (miniRaf) return stopMini();
      const from = +$('playFrom').value,
        to = +$('playTo').value;
      let began = performance.now(),
        offset = miniAt >= from && miniAt < to ? miniAt - from : 0;
      $('playMiniPlay').setAttribute('aria-pressed', 'true');
      $('playMiniPlay').textContent = '■ 停止';
      const step = (now) => {
        if (!form.isConnected) return stopMini();
        let t = from + offset + (now - began) / 1000;
        if (t > to) {
          began = now;
          offset = 0;
          t = from;
        }
        showMini(t);
        miniRaf = requestAnimationFrame(step);
      };
      miniRaf = requestAnimationFrame(step);
    }
    async function changeChart() {
      const token = ++selectionToken;
      selected = null;
      $('playStart').disabled = true;
      $('playSelection').textContent = '正在读取本地音频与时长…';
      $('playError').textContent = '';
      try {
        const song = songs.find((s) => s.id === $('playSong').value),
          chart = song.charts.find((c) => c.id === $('playChart').value),
          media = await h.media(song.id, chart);
        if (!media?.audio) throw Error('这份难度缺少音乐，请返回歌曲库导入 / 补充音频');
        const key = song.id + ':' + chart.id;
        let buffer = cache.get(key);
        if (!buffer) {
          buffer = media.buffer || (await h.audio().decodeAudioData(media.audio.data.slice().buffer));
          cache.set(key, buffer);
        }
        if (token !== selectionToken || !form.isConnected) return;
        // 6.14.0: the list holds charts without notes; the loaded one comes back with the media.
        const snapshot = C.validateChart(media.chart || chart),
          model = P.prepare(snapshot, { duration: buffer.duration });
        selected = { song, chart: snapshot, buffer, background: media.background };
        stopMini();
        $('playFrom').value = 0;
        $('playTo').value = (Math.floor(model.end * 1000) / 1000).toFixed(3);
        for (const id of ['playFromSlider', 'playToSlider']) $(id).max = buffer.duration.toFixed(3);
        buildMini();
        slidersFromNumbers();
        selectionInfo();
      } catch (e) {
        if (token !== selectionToken || !form.isConnected) return;
        $('playSelection').textContent = '暂时无法开始';
        $('playError').textContent = e.message;
      }
    }
    /* 分组 → 歌曲 → 难度, starting from what is open in the editor. */
    const groups = (h.groups?.() || []).filter((g) => songs.some((s) => s.groupId === g.id)),
      ungrouped = songs.some((s) => !s.groupId || !groups.some((g) => g.id === s.groupId));
    $('playGroup').innerHTML =
      '<option value="*">全部歌曲</option>' +
      groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('') +
      (ungrouped && groups.length ? '<option value="">未分组</option>' : '');
    const inGroup = (s, group) =>
      group === '*' || (group ? s.groupId === group : !groups.some((g) => g.id === s.groupId));
    function changeGroup(keep) {
      const group = $('playGroup').value,
        list = songs.filter((s) => inGroup(s, group));
      $('playSong').innerHTML = list
        .map(
          (s) => `<option value="${esc(s.id)}">${esc(s.title + (s.artist ? ' · ' + s.artist : ''))}</option>`,
        )
        .join('');
      if (keep && list.some((s) => s.id === keep)) $('playSong').value = keep;
      changeSong();
    }
    function showArt(song) {
      const cover = typeof song?.cover === 'function' ? song.cover() : song?.cover;
      // A cover not read yet is filled in by the page when it is ready (data-cover-of, 6.13.0).
      $('playArt').innerHTML = cover
        ? `<img src="${esc(cover)}" alt="">`
        : `<span${song ? ` data-cover-of="${esc(song.id)}" style="display:contents"` : ''}>DC</span>`;
    }
    function changeSong() {
      const song = songs.find((s) => s.id === $('playSong').value);
      showArt(song);
      $('playChart').innerHTML = song.charts
        .map(
          (c) =>
            `<option value="${esc(c.id)}">${esc(C.LEVELS[c.tier].name + ' ' + c.level + ' · ' + c.name)}</option>`,
        )
        .join('');
      if (song.charts.some((c) => c.id === h.currentChart())) $('playChart').value = h.currentChart();
      changeChart();
    }
    const opening = songs.find((s) => s.id === h.currentSong());
    if (opening && groups.some((g) => g.id === opening.groupId)) $('playGroup').value = opening.groupId;
    $('playMode').value = config.mode;
    ruleText();
    $('playGroup').onchange = () => changeGroup($('playSong').value);
    $('playSong').onchange = changeSong;
    $('playChart').onchange = changeChart;
    $('playMode').onchange = ruleText;
    $('playRange').onchange = () => {
      const part = $('playRange').value === 'part';
      $('playRangeFields').hidden = !part;
      $('playFrom').disabled = $('playTo').disabled = !part;
      if (!part) stopMini();
      else requestAnimationFrame(slidersFromNumbers);
      selectionInfo();
    };
    $('playFrom').oninput = $('playTo').oninput = () => {
      slidersFromNumbers();
      selectionInfo();
    };
    $('playFromSlider').oninput = () => {
      stopMini();
      rangeFromSliders('from');
    };
    $('playToSlider').oninput = () => {
      stopMini();
      rangeFromSliders('to');
    };
    $('playMiniStart').onclick = () => {
      stopMini();
      showMini(+$('playFrom').value);
    };
    $('playMiniEnd').onclick = () => {
      stopMini();
      showMini(Math.max(0, +$('playTo').value - 0.001));
    };
    $('playMiniPlay').onclick = playMini;
    form.querySelectorAll('[data-window]').forEach(
      (e) =>
        (e.oninput = () => {
          config.custom[+e.dataset.window] = +e.value;
          ruleText();
        }),
    );
    form.querySelectorAll('[data-pad]').forEach(
      (e) =>
        (e.oninput = () => {
          config.pads[+e.dataset.pad][e.dataset.property] = Number(e.value);
          drawLayout();
          selectionInfo();
        }),
    );
    form.querySelectorAll('[data-slide-pad]').forEach(
      (e) =>
        (e.oninput = () => {
          config.slidePads[+e.dataset.slidePad][e.dataset.slideProperty] = Number(e.value);
          drawLayout();
          selectionInfo();
        }),
    );
    function syncMasters() {
      for (const [id, key, flag, valueKey] of [
        ['playSlideSize', 'size', 'syncSize', 'slideSize'],
        ['playSlideDistance', 'distance', 'syncDistance', 'slideDistance'],
      ]) {
        const enabled = config[flag];
        $(id).disabled = !enabled;
        form.querySelectorAll('[data-slide-property="' + key + '"]').forEach((e) => {
          e.disabled = enabled;
          if (enabled) e.value = config.slidePads[+e.dataset.slidePad][key] = config[valueKey];
        });
      }
      for (const [id, key, flag, valueKey] of [
        ['playAllSize', 'size', 'syncSize', 'allSize'],
        ['playAllDistance', 'distance', 'syncDistance', 'allDistance'],
      ]) {
        const enabled = config[flag];
        $(id).disabled = !enabled;
        form.querySelectorAll('[data-property="' + key + '"]').forEach((e) => {
          e.disabled = enabled;
          if (enabled) e.value = config.pads[+e.dataset.pad][key] = config[valueKey];
        });
      }
    }
    for (const [id, key, check, flag, valueKey] of [
      ['playAllSize', 'size', 'playSyncSize', 'syncSize', 'allSize'],
      ['playAllDistance', 'distance', 'playSyncDistance', 'syncDistance', 'allDistance'],
    ]) {
      $(id).oninput = () => {
        config[valueKey] = Number($(id).value);
        syncMasters();
        drawLayout();
        selectionInfo();
      };
      $(check).onchange = () => {
        config[flag] = $(check).checked;
        syncMasters();
        drawLayout();
        selectionInfo();
      };
    }
    for (const [id, valueKey] of [
      ['playSlideSize', 'slideSize'],
      ['playSlideDistance', 'slideDistance'],
    ])
      $(id).oninput = () => {
        config[valueKey] = Number($(id).value);
        syncMasters();
        drawLayout();
        selectionInfo();
      };
    $('playSlideStretch').oninput = () => {
      config.slideStretch = +$('playSlideStretch').value;
      $('playSlideStretchValue').textContent = config.slideStretch + '%';
      drawLayout();
      selectionInfo();
    };
    $('playPadFeedback').oninput = () => {
      config.padFeedback = +$('playPadFeedback').value;
      $('playPadFeedbackValue').textContent = config.padFeedback + '%';
    };
    form.querySelectorAll('[data-status]').forEach(
      (e) =>
        (e.oninput = () => {
          config[e.dataset.status] = +e.value;
          form.querySelector(`[data-status-value="${e.dataset.status}"]`).textContent =
            e.value + e.dataset.unit;
          drawLayout();
          selectionInfo();
        }),
    );
    $('playStatusShow').onchange = () => (config.statusShow = $('playStatusShow').checked);
    /* From the judgement point a note would vanish where it starts: only "out of the screen" makes sense. */
    function keyTestOptions() {
      const centre = $('playKeyTestSpawn').value === 'centre',
        vanish = $('playKeyTestVanish'),
        notes = $('playKeyTestNotes').checked;
      $('playKeyTestSpawn').disabled = vanish.disabled = !notes;
      vanish.querySelector('[value="judge"]').disabled = !centre;
      if (!centre) vanish.value = 'screen';
      $('playKeyTestHint').textContent = !notes
        ? '不生成音符：按下只点亮键位状态提示区并计数。'
        : centre
          ? vanish.value === 'judge'
            ? '音符从中心出发，到判定点消失，和预览一样。'
            : '音符从中心出发，经过判定点后继续向外，飞出画面才消失。'
          : '音符从判定点出发向外飞出画面。“抵达判定点”只能和“中心孵化”一起用。';
    }
    const syncView = bindViewFields(form, 'data-view', config, () => {
      remember(config);
      drawLayout();
    });
    $('playKeyTestSpawn').onchange =
      $('playKeyTestVanish').onchange =
      $('playKeyTestNotes').onchange =
        keyTestOptions;
    keyTestOptions();
    function showPage(id) {
      form.dataset.page = id;
      form.querySelectorAll('[data-play-page]').forEach((b) => {
        b.setAttribute('aria-selected', String(b.dataset.playPage === id));
        if (b.dataset.playPage === id) b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      });
      form.querySelectorAll('.play-section[data-page]').forEach((e) => (e.hidden = e.dataset.page !== id));
      form.querySelector('.play-setup-main').scrollTop = 0;
      drawLayout();
      drawStrip();
    }
    form
      .querySelectorAll('[data-play-page]')
      .forEach((b) => (b.onclick = () => showPage(b.dataset.playPage)));
    /* 6.18.7: 键位测试 (设置 → 游玩与判定) shows only the layout pages — 判定区与热键, 键位状态提示区, 键位测试 —
       and no 开始试玩; 谱面试玩 (from a difficulty) hides them and keeps a link that opens 键位测试. */
    const KEY_PAGES = ['pads', 'status', 'keytest'],
      keyMode = h.mode === 'keytest';
    let shown = 0;
    for (const b of form.querySelectorAll('[data-play-page]')) {
      b.hidden = keyMode !== KEY_PAGES.includes(b.dataset.playPage);
      // numbered 1, 2, 3… in the window as it is shown (nav and section headings alike)
      if (b.hidden) continue;
      const n = String(++shown),
        head = form.querySelector(`.play-section[data-page="${b.dataset.playPage}"] h4 b`);
      b.querySelector('b').textContent = n;
      if (head) head.textContent = n;
    }
    if (keyMode) {
      $('playStart').hidden = true;
      form.classList.add('key-mode');
      showPage('keytest');
    } else {
      form
        .querySelector('.play-nav')
        .insertAdjacentHTML(
          'beforeend',
          '<button type="button" id="playKeyLink" class="play-nav-link" title="判定区、热键、键位状态提示区和键位测试">键位与判定区 ↗</button>',
        );
      $('playKeyLink').onclick = () => {
        try {
          readConfig();
          remember(config);
        } catch {}
        modal.close();
        setTimeout(() => open({ ...h, mode: 'keytest' }), 0);
      };
    }
    form.querySelector('.play-nav').onkeydown = (e) => {
      const tabs = [...form.querySelectorAll('[data-play-page]')],
        at = tabs.findIndex((b) => b.getAttribute('aria-selected') === 'true'),
        step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = tabs[(at + step + tabs.length) % tabs.length];
      showPage(next.dataset.playPage);
      next.focus();
    };
    $('playKeyTest').onclick = () => {
      if (closeCalibration) return;
      try {
        readConfig();
        remember(config);
        // The adjustments made inside the test come back here and are kept.
        startKeyTest(h, C.clone(config), (values) => {
          Object.assign(config, values);
          remember(config);
          syncView();
          drawLayout();
        });
      } catch (e) {
        $('playError').textContent = e.message;
      }
    };
    $('playVolume').oninput = () => ($('playVolumeValue').textContent = $('playVolume').value + '%');
    $('playHitFx').oninput = () => {
      config.hitFx = +$('playHitFx').value;
      $('playHitFxValue').textContent = config.hitFx + '%';
    };
    function bindButtons() {
      form.querySelectorAll('[data-bind]').forEach((button) => {
        button.onclick = () => {
          button.textContent = '按下新键…';
          button.focus();
        };
        button.onblur = () => (button.textContent = keyName(config.pads[+button.dataset.bind].key));
        button.onkeydown = (e) => {
          if (e.key === 'Tab') return;
          e.preventDefault();
          e.stopPropagation();
          if (e.code === 'Escape') {
            button.blur();
            return;
          }
          if (
            e.repeat ||
            e.ctrlKey ||
            e.altKey ||
            e.metaKey ||
            /^(?:Shift|Control|Alt|Meta|F\d)/.test(e.code) ||
            !e.code
          )
            return;
          config.pads[+button.dataset.bind].key = keyToken(e.code);
          button.textContent = keyName(config.pads[+button.dataset.bind].key);
          drawLayout();
        };
      });
    }
    bindButtons();
    $('playResetLayout').onclick = () => {
      const base = defaults();
      for (const key of ['pads', 'slidePads', 'syncSize', 'syncDistance', 'allSize', 'allDistance'])
        config[key] = base[key];
      for (const key of ['slideSize', 'slideDistance', 'slideStretch']) config[key] = base[key];
      for (const key of Object.keys(root.DCPlayStatus.DEFAULTS)) config[key] = base[key];
      $('playStatusShow').checked = config.statusShow;
      form.querySelectorAll('[data-status]').forEach((e) => {
        e.value = config[e.dataset.status];
        form.querySelector(`[data-status-value="${e.dataset.status}"]`).textContent =
          e.value + e.dataset.unit;
      });
      $('playSlideStretch').value = config.slideStretch;
      $('playSlideStretchValue').textContent = config.slideStretch + '%';
      $('playSyncSize').checked = $('playSyncDistance').checked = true;
      $('playAllSize').value = config.allSize;
      $('playAllDistance').value = config.allDistance;
      $('playSlideSize').value = config.slideSize;
      $('playSlideDistance').value = config.slideDistance;
      form
        .querySelectorAll('[data-pad]')
        .forEach((e) => (e.value = config.pads[+e.dataset.pad][e.dataset.property]));
      form
        .querySelectorAll('[data-bind]')
        .forEach((e) => (e.textContent = keyName(config.pads[+e.dataset.bind].key)));
      syncMasters();
      drawLayout();
      selectionInfo();
    };
    syncMasters();
    root.addEventListener('resize', drawLayout, { signal: ab.signal });
    modal.addEventListener(
      'close',
      () => {
        selectionToken++;
        stopMini();
        ab.abort();
        closeCalibration?.();
      },
      { once: true },
    );
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!selected || closeCalibration) return;
      try {
        readConfig();
        const part = $('playRange').value === 'part',
          model = P.prepare(selected.chart, {
            duration: selected.buffer.duration,
            start: part ? +$('playFrom').value : null,
            end: part ? +$('playTo').value : null,
          });
        remember(config);
        const data = { ...selected, model, config: C.clone(config) };
        modal.close();
        startGame(h, data);
      } catch (error) {
        $('playError').textContent = error.message;
      }
    };
    const audition = new root.DCBeatSound.Player({
      audio: h.audio,
      output: () => h.audio().destination,
    });
    audition.setRecord(h.beatRecord?.());
    form.querySelectorAll('[data-audition]').forEach((button) => {
      button.onclick = () =>
        audition
          .audition({
            type: $('play' + button.dataset.audition + 'Type').value,
            volume: +$('play' + button.dataset.audition + 'Volume').value || 0,
          })
          .catch((error) => ($('playError').textContent = error.message));
    });
    // 6.21.1: volume sliders show their value; ticking a sound whose volume is 0 turns it up to 100%
    for (const [id] of SOUND_FIELDS) {
      const box = $(id),
        range = $(id + 'Volume');
      if (!box || !range) continue;
      range.oninput = () => {
        range.nextElementSibling.textContent = range.value;
        box.checked = +range.value > 0 && box.checked;
      };
      box.onchange = () => {
        if (box.checked && !(+range.value > 0)) range.value = '100';
        range.nextElementSibling.textContent = range.value;
      };
    }
    ab.signal.addEventListener('abort', () => audition.stop(), { once: true });
    $('playShowPads').onchange = () => {
      config.showPads = $('playShowPads').checked;
      drawLayout();
    };
    $('playAutoCalibration').onclick = () => {
      if (closeCalibration) return;
      try {
        readConfig();
        $('playStart').disabled = true;
        closeCalibration = root.DCPlayCalibration.open(h, {
          config,
          skin: h.skin(),
          host: form,
          onApply: (values) => {
            Object.assign(config, values);
            remember(config);
            $('playOffset').value = values.offset;
            $('playVisualOffset').value = values.visualOffset;
          },
          onClose: () => {
            closeCalibration = null;
            selectionInfo();
            $('playAutoCalibration')?.focus();
          },
        });
      } catch (e) {
        $('playError').textContent = e.message;
      }
    };
    $('playFrom').disabled = $('playTo').disabled = true;
    changeGroup(opening?.id);
    drawLayout();
  }
  /*
   * 键位测试 (6.7.0): the playfield with the player's zones and no chart. A lane that is pressed, or slid
   * into, sends a hold note out from its judgement point past the frame, at the set note speed, until it
   * leaves the screen. Nothing is scored or kept.
   * 6.10.0: notes may instead start at the centre like the preview, and may vanish at the judgement point;
   * the zones can be hidden for the test alone; the bar counts the notes made, the notes of the last
   * second and the lanes held.
   */
  /* Key test: a press shorter than TEST_TAP is shown as a tap; starts closer than TEST_MULTI make a multi
     press. */
  const TEST_TAP = 0.1,
    TEST_MULTI = 0.04;
  /** Where a key test note is: its head and tail as distances along the lane, measured from the judgement
      point outwards (negative is on the way in). Null once it is gone. */
  function testNote(b, t, rate, approach, reach, config, growth = 0.19) {
    const centre = config.keyTestSpawn === 'centre',
      atJudge = centre && config.keyTestVanish === 'judge',
      tap = b.end !== null && b.end - b.start < TEST_TAP,
      headPhase = (t - b.start) * rate,
      tailPhase = tap ? headPhase : b.end === null ? 0 : (t - b.end) * rate;
    if (!centre) {
      // From the judgement point: full size at once, outwards at the speed of a note on its way in.
      const head = headPhase * approach,
        tail = tailPhase * approach;
      return tail > reach ? null : { head, tail, tap, headSize: 1, tailSize: 1 };
    }
    // 6.10.2: hatched in the centre as in the preview (DCPreview.appearance): for the first `growth` of its
    // way the note stays at the start and grows from nothing to full size, then it travels to the judgement
    // point in the rest of the time, and (out of the screen) on past it at the same speed.
    const g = Math.min(0.95, Math.max(0.001, growth)),
      size = (phase) => Math.min(1, Math.max(0, phase / g)),
      at = (phase) => (Math.max(0, (phase - g) / (1 - g)) - 1) * approach,
      head = at(headPhase),
      tail = at(tailPhase),
      headSize = size(headPhase);
    if (atJudge ? tail >= 0 : tail > reach) return null;
    return {
      head: atJudge ? Math.min(head, 0) : head,
      tail,
      tap,
      headSize,
      tailSize: Math.max(headSize, size(tailPhase)),
    };
  }
  function startKeyTest(h, config, onView = () => {}) {
    h.quiet?.(true);
    const layer = document.createElement('dialog');
    layer.id = 'playKeyTestScreen';
    layer.className = 'play-game key-test';
    layer.setAttribute('aria-label', '键位测试');
    layer.innerHTML = `<canvas id="keyTestCanvas" aria-label="键位测试画面"></canvas><div class="key-test-bar"><b>键位测试</b><span id="keyTestState">按下判定区，或滑入滑动区</span><span class="key-test-stats" aria-live="off"><span>总物量 <b id="keyTestTotal">0</b></span><span>每秒 <b id="keyTestRate">0</b></span><span>激发键位 <b id="keyTestHeld">0</b></span></span><small>不计分 · 不记录 · Esc 退出</small><button type="button" id="keyTestPads" data-play-action aria-pressed="${config.keyTestPads !== false}">${config.keyTestPads !== false ? '隐藏判定区' : '显示判定区'}</button><button type="button" id="keyTestAdjust" data-play-action aria-expanded="false" aria-controls="keyTestAdjustPanel">整体调整</button><button type="button" id="keyTestClose" data-play-action>退出测试</button></div><div id="keyTestAdjustPanel" class="key-test-adjust" data-play-action hidden><b>画面整体调整</b><small>边框、音符、判定区、键位状态提示区一起变化；试玩同样使用，自动保存</small>${viewFields(config, 'data-key-view')}</div>`;
    document.body.append(layer);
    if (layer.showModal) {
      try {
        layer.showModal();
      } catch {
        layer.setAttribute('open', '');
      }
    } else layer.setAttribute('open', '');
    try {
      layer.requestFullscreen?.()?.catch?.(() => {});
    } catch {
      /* Page full screen is enough. */
    }
    const ab = new AbortController(),
      sig = { signal: ab.signal },
      skin = h.skin(),
      owners = new Map(),
      pointers = new Map(),
      bars = [],
      starts = [],
      // 6.10.3: touch points as cross-hairs; a ring spreads from the first and the last frame of a touch.
      ripples = [];
    let total = 0,
      shown = '';
    let w = 1,
      hg = 1,
      c = null,
      l = null,
      padList = [],
      slideList = [],
      backdrop = null,
      raf = 0,
      // The whole playfield's size and position (viewOf), set by resize().
      view = null;
    const held = () => {
      const out = Array(6).fill(false);
      for (const lane of owners.values()) if (lane !== null) out[lane] = true;
      return out;
    };
    const clock = () => performance.now() / 1000;
    // 6.21.1 打击音 in the key test too: a lane going from not pressed to pressed
    let hitBuffer = null,
      hitPlayer = null;
    const hitOn = config.hitSound && config.hitSoundVolume > 0 && h.audio;
    if (hitOn)
      try {
        hitPlayer = new root.DCBeatSound.Player({ audio: h.audio, output: () => h.audio().destination });
        hitPlayer.setRecord(h.beatRecord?.());
        hitPlayer
          .prepare({ type: config.hitSoundType })
          .catch(() => hitPlayer.prepare({ type: 'clap' }))
          .then((b) => (hitBuffer = b))
          .catch(() => {});
      } catch {}
    const lead = () => (config.hitSoundType === 'custom' ? h.beatLead?.() || 0 : 0);
    function move(owner, lane) {
      const before = held(),
        old = owners.get(owner) ?? null;
      if (old === lane) return;
      if (lane === null) owners.delete(owner);
      else owners.set(owner, lane);
      const after = held(),
        t = clock();
      for (let i = 0; i < 6; i++) {
        if (after[i] && !before[i]) {
          if (hitBuffer)
            try {
              h.audio().resume?.();
              hitPlayer.voice(hitBuffer, h.audio().currentTime, config.hitSoundVolume, lead());
            } catch {}
          if (config.keyTestNotes !== false) bars.push({ lane: i, start: t, end: null });
          starts.push(t);
          total++;
        }
        if (!after[i] && before[i]) for (const b of bars) if (b.lane === i && b.end === null) b.end = t;
      }
      const on = after.map((v, i) => (v ? i + 1 : 0)).filter(Boolean);
      $('keyTestState').textContent = on.length ? '按下：轨道 ' + on.join('、') : '按下判定区，或滑入滑动区';
    }
    function resize() {
      const rect = layer.getBoundingClientRect();
      w = rect.width || root.innerWidth;
      hg = rect.height || root.innerHeight;
      c = canvas2d($('keyTestCanvas'), w, hg);
      l = sceneLayout(w, hg, skin, config);
      padList = P.pads(w, hg, config.pads, zoneFit(config));
      slideList = P.pads(w, hg, slidePads(config), zoneFit(config));
      backdrop = document.createElement('canvas');
      const bc = canvas2d(backdrop, w, hg);
      bc.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#100e15';
      bc.fillRect(0, 0, w, hg);
      view = viewOf(config, w, hg);
      bc.save();
      applyView(bc, view);
      root.DCPreview.drawFrame(bc, skin, l);
      drawPads(bc, w, hg, { ...config, showPads: config.keyTestPads !== false });
      bc.restore();
    }
    function stats(t) {
      while (starts.length && starts[0] <= t - 1) starts.shift();
      const text = [total, starts.length, held().filter(Boolean).length].join();
      if (text === shown) return;
      shown = text;
      $('keyTestTotal').textContent = total.toLocaleString();
      $('keyTestRate').textContent = starts.length;
      $('keyTestHeld').textContent = held().filter(Boolean).length;
    }
    function frame() {
      if (!layer.isConnected) return;
      const t = clock();
      c.clearRect(0, 0, w, hg);
      if (backdrop) c.drawImage(backdrop, 0, 0, w, hg);
      c.save();
      applyView(c, view);
      const origin = l.origin || [0, 0],
        reach = (Math.hypot(w, hg) + Math.abs(view.dx) + Math.abs(view.dy)) / view.s,
        rate = root.DCPreview.motionRate(config.speed);
      for (let i = bars.length - 1; i >= 0; i--) {
        const b = bars[i],
          end = l.boundary[b.lane],
          start = l.starts[b.lane],
          jx = l.cx + end[0] * l.scale,
          jy = l.cy + end[1] * l.scale,
          // From the centre the note runs along its own way in, as in the preview; from the judgement
          // point it goes straight out from the middle of the frame.
          centre = config.keyTestSpawn === 'centre',
          dx = centre ? end[0] - start[0] : end[0] - origin[0],
          dy = centre ? end[1] - start[1] : end[1] - origin[1],
          length = Math.hypot(dx, dy) || 1,
          ux = dx / length,
          uy = dy / length,
          approach = Math.hypot(end[0] - start[0], end[1] - start[1]) * l.scale,
          at = testNote(b, t, rate, approach, reach, config, l.growth);
        if (!at) {
          bars.splice(i, 1);
          continue;
        }
        const { head, tail, tap, headSize, tailSize } = at,
          size = 52.8 * l.scale,
          cfg = skin?.config?.('note-' + (b.lane + 1)) || {},
          // Shorter than 100 ms: a tap. Notes of other lanes starting within 40 ms: a multi press.
          multi = bars.some((o) => o !== b && o.lane !== b.lane && Math.abs(o.start - b.start) < TEST_MULTI),
          hx = jx + ux * head,
          hy = jy + uy * head,
          tx = jx + ux * tail,
          ty = jy + uy * tail;
        if (!tap) {
          if (!skin?.drawHold?.(c, cfg.tex2 || 'changtiao.png', hx, hy, tx, ty, size * 0.82 * tailSize)) {
            c.save();
            c.strokeStyle =
              getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#c0a0ff';
            c.globalAlpha = 0.8;
            c.lineCap = 'round';
            c.lineWidth = size * 0.5 * tailSize;
            c.beginPath();
            c.moveTo(hx, hy);
            c.lineTo(tx, ty);
            c.stroke();
            c.restore();
          }
          // The end of a hold shows the head picture too.
          root.DCPreview.drawHead(c, skin, cfg, tx, ty, size * tailSize, size * tailSize, {
            multi,
            hold: true,
          });
        }
        if (headSize > 0)
          root.DCPreview.drawHead(c, skin, cfg, hx, hy, size * headSize, size * headSize, {
            multi,
            hold: !tap,
          });
      }
      root.DCPlayStatus.draw(c, l, config, held());
      c.restore();
      drawTouches(t);
      stats(t);
      raf = requestAnimationFrame(frame);
    }
    // Where the finger is on the screen (cross-hair, rings) and in the playfield (hit testing).
    const point = (event) => {
      const rect = layer.getBoundingClientRect(),
        x = event.clientX - rect.left,
        y = event.clientY - rect.top,
        [fx, fy] = fromScreen(view || viewOf(config, w, hg), x, y);
      return { x: fx, y: fy, sx: x, sy: y };
    };
    layer.addEventListener(
      'pointerdown',
      (e) => {
        if (e.target.closest('[data-play-action]') || e.button > 0) return;
        e.preventDefault();
        layer.setPointerCapture?.(e.pointerId);
        const p = point(e),
          lane = P.hitPad(p.x, p.y, padList);
        pointers.set(e.pointerId, { ...p, origin: lane === null ? null : 'tap' });
        ripples.push({ x: p.sx, y: p.sy, at: clock(), end: false });
        move('pointer:' + e.pointerId, lane);
      },
      sig,
    );
    layer.addEventListener(
      'pointermove',
      (e) => {
        if (!pointers.has(e.pointerId)) return;
        e.preventDefault();
        for (const sample of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
          const old = pointers.get(e.pointerId),
            p = point(sample),
            owner = 'pointer:' + e.pointerId;
          let origin = old.origin;
          for (const event of P.traceInput(
            old.x,
            old.y,
            p.x,
            p.y,
            owners.get(owner) ?? null,
            padList,
            slideList,
            old.origin || 'tap',
          )) {
            move(owner, event.lane);
            origin = event.origin;
          }
          pointers.set(e.pointerId, { ...p, origin });
        }
      },
      sig,
    );
    const up = (e) => {
      if (!pointers.has(e.pointerId)) return;
      const last = pointers.get(e.pointerId);
      ripples.push({ x: last.sx, y: last.sy, at: clock(), end: true });
      pointers.delete(e.pointerId);
      move('pointer:' + e.pointerId, null);
    };
    const RIPPLE_TIME = 0.42;
    function drawTouches(t) {
      const style = getComputedStyle(document.documentElement),
        accent = style.getPropertyValue('--accent').trim() || '#c0a0ff',
        text = style.getPropertyValue('--text').trim() || '#ede9f4',
        unit = Math.max(14, Math.min(w, hg) * 0.028);
      c.save();
      c.lineCap = 'round';
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i],
          k = (t - r.at) / RIPPLE_TIME;
        if (k >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        // Eased out: fast at first, slowing as it fades.
        const grow = 1 - (1 - k) ** 3;
        c.globalAlpha = (1 - k) * 0.9;
        c.strokeStyle = r.end ? text : accent;
        c.lineWidth = 2.5 * (1 - k) + 1;
        c.beginPath();
        c.arc(r.x, r.y, unit * (0.6 + 3.4 * grow), 0, Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;
      for (const p of pointers.values()) {
        const arm = unit * 1.3,
          gap = unit * 0.35;
        for (const [width, colour] of [
          [4, 'rgba(0,0,0,0.55)'],
          [1.6, accent],
        ]) {
          c.lineWidth = width;
          c.strokeStyle = colour;
          c.beginPath();
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            c.moveTo(p.sx + dx * gap, p.sy + dy * gap);
            c.lineTo(p.sx + dx * arm, p.sy + dy * arm);
          }
          c.stroke();
        }
        c.fillStyle = accent;
        c.beginPath();
        c.arc(p.sx, p.sy, 2, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      layer.addEventListener(type, up, sig);
    layer.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'Escape') {
          e.preventDefault();
          close();
          return;
        }
        if (e.target.closest?.('input,button')) return;
        const lane = config.pads.findIndex((p) => keyToken(p.key) === keyToken(e.code));
        if (lane < 0 || e.repeat) return;
        e.preventDefault();
        move('key:' + e.code, lane);
      },
      sig,
    );
    layer.addEventListener(
      'keyup',
      (e) => {
        if (owners.has('key:' + e.code)) move('key:' + e.code, null);
      },
      sig,
    );
    layer.addEventListener(
      'cancel',
      (e) => {
        e.preventDefault();
        close();
      },
      sig,
    );
    root.addEventListener('resize', resize, sig);
    function close() {
      if (!layer.isConnected) return;
      h.quiet?.(false);
      ab.abort();
      cancelAnimationFrame(raf);
      if (document.fullscreenElement === layer) document.exitFullscreen?.().catch(() => {});
      layer.close?.();
      layer.remove();
      $('playKeyTest')?.focus();
    }
    $('keyTestClose').onclick = close;
    $('keyTestPads').onclick = () => {
      config.keyTestPads = config.keyTestPads === false;
      $('keyTestPads').setAttribute('aria-pressed', String(config.keyTestPads));
      $('keyTestPads').textContent = config.keyTestPads ? '隐藏判定区' : '显示判定区';
      resize();
    };
    $('keyTestAdjust').onclick = () => {
      const panel = $('keyTestAdjustPanel');
      panel.hidden = !panel.hidden;
      $('keyTestAdjust').setAttribute('aria-expanded', String(!panel.hidden));
    };
    bindViewFields(layer, 'data-key-view', config, () => {
      // Fingers already down keep their lane; the zones move from the next touch.
      resize();
      onView(Object.fromEntries(Object.keys(VIEW).map((k) => [k, config[k]])));
    });
    resize();
    raf = requestAnimationFrame(frame);
    return { close, move, held, bars, ripples, pointers, stats: () => ({ total, rate: starts.length }) };
  }
  function startGame(h, data) {
    h.quiet?.(true);
    const { config, model } = data,
      screen = document.createElement('section');
    screen.id = 'playGame';
    screen.className = 'play-game';
    screen.dataset.state = 'loading';
    screen.dataset.padsHidden = String(config.showPads === false);
    screen.style.setProperty('--pad-feedback', String(config.padFeedback / 100));
    screen.tabIndex = -1;
    screen.setAttribute('role', 'application');
    screen.setAttribute('aria-label', '经典六键谱面试玩');
    screen.innerHTML = `<canvas id="playCanvas" aria-label="试玩谱面"></canvas><div id="playTouchPads" class="play-touch-pads">${config.pads.map((p, i) => `<button type="button" tabindex="-1" data-lane="${i}" class="play-touch-pad" aria-label="轨道 ${i + 1}，热键 ${esc(keyName(p.key))}"><b>${esc(keyName(p.key))}</b><small>轨道 ${i + 1}</small></button>`).join('')}</div><progress id="playProgress" class="play-progress" max="1" value="0" aria-label="全曲进度"></progress><header class="play-hud"><div><span class="eyebrow">${model.practice ? 'PRACTICE' : 'PLAYTEST'} · ${esc(config.mode === 'professional' ? '专业模式' : config.mode === 'custom' ? '自定义模式' : '默认模式')}</span><h2>${esc(data.song.title)}</h2><p>${esc(C.LEVELS[model.chart.tier].name + ' ' + model.chart.level + ' · ' + model.chart.name)}</p></div><div class="play-score"><span class="play-potential" title="后续物量全部取得满分时，本局能达到的最高完成度"><small>理论最高</small><b id="playPotential">100.00%</b></span><b id="playScore">0</b><span id="playCompletion">0.00%</span><small>满分 ${model.maxScore.toLocaleString()}</small></div><button id="playTogglePads" data-play-action type="button" aria-pressed="${config.showPads !== false}">${config.showPads !== false ? '隐藏键位' : '显示键位'}</button><button id="playPause" data-play-action type="button" aria-label="暂停试玩">Ⅱ 暂停</button></header><aside id="playJudgements" class="play-judgements" aria-label="四种判定统计"><small>判定 · 音符数</small>${['perfect', 'great', 'good', 'miss'].map((g) => `<div><span>${labels[g]}</span><b id="playJudge-${g}">0</b></div>`).join('')}<div id="playLiveJudge" class="play-live-judge" aria-hidden="true"></div></aside><footer class="play-transport"><span id="playTime">${fmt(model.start)}</span><i></i><span>${fmt(model.end)}</span><span id="playFps">不限帧</span></footer><div id="playCover" class="play-cover" role="dialog" aria-modal="true" aria-label="试玩资源加载"><div class="play-card"><div class="eyebrow">DANCECUBE STUDIO</div><h2>准备试玩资源</h2><p id="playLoadText" role="status">正在准备全屏…</p><progress id="playLoad" max="100" value="0" aria-label="资源加载进度"></progress><p id="playFullscreenHint" class="field-hint"></p><button id="playCancelLoad" data-play-action type="button">取消并返回</button></div></div>`;
    document.body.append(screen);
    document.body.classList.add('playtest-on');
    const inert = [...document.querySelectorAll('.app-shell,.topbar')].map((e) => [e, e.inert]);
    inert.forEach(([e]) => (e.inert = true));
    const wallpaper = $('webBackground'),
      wallFrames = [...(wallpaper?.querySelectorAll('iframe') || [])].map((e) => ({
        e,
        parent: e.parentNode,
        next: e.nextSibling,
      })),
      wallVideos = [...(wallpaper?.querySelectorAll('video') || [])].map((e) => ({ e, playing: !e.paused }));
    wallFrames.forEach(({ e }) => e.remove());
    wallVideos.forEach(({ e }) => e.pause());
    const ab = new AbortController(),
      context = h.audio(),
      gain = context.createGain();
    gain.gain.value = config.volume / 100;
    gain.connect(context.destination);
    // 6.21.1: the sounds have their own volumes (设置 › 声音), not the music's
    const sfx = context.createGain();
    sfx.connect(context.destination);
    const hitVoice = new root.DCBeatSound.Player({ audio: () => context, output: () => sfx }),
      answerVoice = new root.DCBeatSound.Player({ audio: () => context, output: () => sfx }),
      beatVoice = new root.DCBeatSound.Player({ audio: () => context, output: () => sfx }),
      sounds = {},
      // 正解音: one click per moment, however many notes start there (hold ends too when chosen). Fake
      // notes stay silent.
      answers = [
        ...new Set(
          model.items
            .filter((n) => n.units && !n.clipped)
            .flatMap((n) =>
              config.answerHoldTails && n.end !== null && n.end > n.time ? [n.time, n.end] : [n.time],
            )
            .filter((t) => t >= model.start - 1e-6 && t <= model.end + 1e-6)
            .map((t) => +t.toFixed(4)),
        ),
      ]
        .sort((a, b) => a - b)
        .map((time) => ({ time })),
      // 节拍音: the four beats before the start (the start of the range when practising), or every beat
      metronome = root.DCBeatSound.metronome(model.chart, {
        everyBeat: !!config.beatEveryBeat,
        from: model.practice ? C.timeToBeat(model.chart, model.start) : null,
      }).filter((e) => e.time <= model.end),
      // playing begins two seconds before the start, earlier when the count-in needs it
      lead = config.beatSound && metronome.length ? Math.max(2, model.start - metronome[0].time + 0.3) : 2;
    let state = 'loading',
      cancelled = false,
      raf = 0,
      engine = null,
      inputs = null,
      source = null,
      background = null,
      skin = h.skin(),
      layout = null,
      padList = [],
      slideList = [],
      w = 1,
      hg = 1,
      c = null,
      anchor = 0,
      clock = 0,
      frozen = model.start - lead,
      lastHud = 0,
      fpsTimes = [],
      lastJudge = null,
      ownedFullscreen = false,
      resumeAt = 0,
      backdrop = null,
      disposeChart = null,
      // The whole playfield's size and position (viewOf), set by resize().
      view = null;
    const pointers = new Map(),
      effects = new P.Effects(),
      sig = { signal: ab.signal };
    active = { close };
    function now() {
      return state === 'playing' ? anchor + Math.max(0, context.currentTime - clock) : frozen;
    }
    function inputTime() {
      return Math.min(model.end + 0.1, now() + config.offset / 1000);
    }
    async function prepareSounds() {
      for (const [voice, key] of [
        [hitVoice, 'hitSound'],
        [answerVoice, 'answerSound'],
        [beatVoice, 'beatSound'],
      ]) {
        voice.setRecord(h.beatRecord?.());
        try {
          sounds[key] = await voice.prepare({ type: config[key + 'Type'] });
        } catch {
          sounds[key] = await voice.prepare({ type: 'wood' });
        }
      }
    }
    // An uploaded sound may start with silence; its measured lead is skipped by both players.
    const soundLead = (key) => (config[key + 'Type'] === 'custom' ? h.beatLead?.() || 0 : 0);
    function strike() {
      if (config.hitSound && state === 'playing')
        hitVoice.voice(sounds.hitSound, context.currentTime, config.hitSoundVolume, soundLead('hitSound'));
    }
    function stopAudio() {
      answerVoice.stop();
      beatVoice.stop();
      if (source) {
        try {
          source.stop();
        } catch {}
        source.disconnect();
        source = null;
      }
    }
    function scheduleAudio(time, when = context.currentTime) {
      stopAudio();
      answerVoice.start(
        null,
        {
          enabled: config.answerSound,
          type: config.answerSoundType,
          volume: config.answerSoundVolume,
          delay1Ms: soundLead('answerSound'),
        },
        { epoch: when, position: time, rate: 1, buffer: sounds.answerSound, times: answers },
      );
      beatVoice.start(
        null,
        {
          enabled: config.beatSound,
          type: config.beatSoundType,
          volume: config.beatSoundVolume,
          delay1Ms: soundLead('beatSound'),
        },
        { epoch: when, position: time, rate: 1, buffer: sounds.beatSound, times: metronome },
      );
      const offset = Math.max(0, time);
      if (offset >= data.buffer.duration) return;
      source = context.createBufferSource();
      source.buffer = data.buffer;
      source.connect(gain);
      source.start(when + Math.max(0, -time), offset);
    }
    function close() {
      if (cancelled) return;
      h.quiet?.(false);
      disposeChart?.();
      cancelled = true;
      state = 'closed';
      ab.abort();
      cancelAnimationFrame(raf);
      inputs?.clear();
      stopAudio();
      hitVoice.stop();
      gain.disconnect();
      background?.close?.();
      if (document.fullscreenElement === screen || screen.contains(document.fullscreenElement))
        document.exitFullscreen?.().catch(() => {});
      screen.remove();
      wallFrames.forEach(({ e, parent, next }) => {
        if (parent.isConnected) parent.insertBefore(e, next?.parentNode === parent ? next : null);
      });
      wallVideos.forEach(({ e, playing }) => {
        if (playing && e.isConnected) e.play().catch(() => {});
      });
      backdrop = null;
      inert.forEach(([e, v]) => (e.inert = v));
      document.body.classList.remove('playtest-on');
      active = null;
      $('playLabBtn')?.focus();
    }
    /*
     * 6.10.1: the first seconds of a first play could stall once. The song and the chart were ready, but
     * the show-style hold and hit pictures were only fetched when first drawn, and nothing had been drawn
     * yet. Now they are loaded and decoded first, every picture and the first notes are drawn once off
     * screen, and the screen gets two frames to settle after going full screen.
     */
    async function warmUp(frames) {
      progress(90, '正在预加载六边形长条与打击特效…');
      const A = root.DCPreviewAssets;
      await A?.load?.();
      await Promise.all([...(A?.sprites.values() || [])].map((image) => image.decode?.().catch(() => {})));
      if (cancelled) return;
      progress(95, '正在预热画面…');
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(w));
      off.height = Math.max(1, Math.round(hg));
      const oc = off.getContext('2d');
      if (oc) {
        try {
          if (backdrop) oc.drawImage(backdrop, 0, 0);
          for (const name of frames) skin.draw?.(oc, name, 40, 40, 48, 48);
          for (const file of A?.sprites.keys() || []) A.draw(oc, file, 40, 40, 48, 48, skin);
          // The opening of the chart, drawn the way the game will draw it.
          const first = model.items[0]?.time ?? model.start;
          for (const t of [model.start, first - 0.5, first, first + 1]) {
            const scrollNow = C.scrollIntegral(nodes, 0, t);
            for (const item of visualIndex.query(t).slice(0, 80))
              root.DCPreview.drawClassicNote(oc, skin, layout, item, {
                time: t,
                scrollNow,
                speed: config.speed,
                multi: chords.has(item.id),
                prefs: config.previewPrefs || {},
              });
          }
        } catch {
          /* Only a warm-up: the game draws the same things again. */
        }
      }
      for (let i = 0; i < 2 && !cancelled; i++) await new Promise((r) => requestAnimationFrame(() => r()));
      resize();
    }
    function progress(value, text) {
      if (cancelled) return;
      $('playLoad').value = value;
      $('playLoadText').textContent = text;
    }
    function resize() {
      const rect = screen.getBoundingClientRect();
      w = rect.width || root.innerWidth;
      hg = rect.height || root.innerHeight;
      c = canvas2d($('playCanvas'), w, hg);
      layout = sceneLayout(w, hg, skin, config);
      padList = P.pads(w, hg, config.pads, zoneFit(config));
      slideList = P.pads(w, hg, slidePads(config), zoneFit(config));
      view = viewOf(config, w, hg);
      screen.querySelectorAll('[data-lane]').forEach((button, i) => {
        const p = padList[i],
          [x, y] = toScreen(view, p.x, p.y),
          r = p.r * view.s;
        Object.assign(button.style, {
          left: x + 'px',
          top: y + 'px',
          width: r * Math.sqrt(3) + 'px',
          height: r * 2 + 'px',
          fontSize: Math.max(12, r * 0.5) + 'px',
        });
      });
      backdrop = document.createElement('canvas');
      const bc = canvas2d(backdrop, w, hg);
      bc.fillStyle = getComputedStyle(screen).getPropertyValue('--bg').trim() || '#100e15';
      bc.fillRect(0, 0, w, hg);
      if (background) {
        const scale = Math.max(w / background.width, hg / background.height);
        bc.save();
        bc.globalAlpha = config.brightness / 100;
        bc.drawImage(
          background,
          (w - background.width * scale) / 2,
          (hg - background.height * scale) / 2,
          background.width * scale,
          background.height * scale,
        );
        bc.restore();
      }
      bc.save();
      applyView(bc, view);
      root.DCPreview.drawFrame(bc, skin, layout);
      if (config.showPads !== false) {
        drawTapZones(bc, padList);
        drawSlideZones(bc, w, hg, config);
      }
      bc.restore();
      placeJudgements();
      if (engine) draw(now());
    }
    function placeJudgements() {
      const panel = $('playJudgements'),
        pw = w < 900 ? 94 : 130,
        ph = 126,
        X = (x) => toScreen(view, x, 0)[0],
        Y = (y) => toScreen(view, 0, y)[1],
        right = X(layout.cx + Math.max(...layout.boundary.map((p) => p[0])) * layout.scale),
        top = Y(layout.cy + Math.min(...layout.boundary.map((p) => p[1])) * layout.scale),
        padRight = X(Math.max(...padList.map((p) => p.x + p.r)));
      let x, y;
      if (padRight + 12 + pw <= w - 10) {
        x = padRight + 12;
        y = Math.max(105, top);
      } else if (right + 10 + pw <= w - 10) {
        x = right + 10;
        y = Math.max(100, Math.min(top, Y(layout.cy) - padList[4].r * view.s - ph - 12));
      } else {
        x = w - pw - 10;
        y = Math.max(108, top - ph - 18);
      }
      Object.assign(panel.style, { left: x + 'px', top: y + 'px', width: pw + 'px' });
    }
    function clearInputs() {
      inputs?.clear();
      effects.clear();
      pointers.clear();
      screen.querySelectorAll('[data-lane]').forEach((e) => e.classList.remove('pressed'));
    }
    function updatePressed() {
      screen.querySelectorAll('[data-lane]').forEach((e, i) => {
        const pressed = !!engine?.pressed[i];
        e.classList.toggle('pressed', pressed);
        e.setAttribute('aria-pressed', String(pressed));
      });
    }
    function bindEngine() {
      effects.clear();
      engine = new P.Engine(model, config);
      inputs = new P.Inputs(engine, inputTime);
      // 6.21.1 打击音: a lane going from not pressed to pressed, a note there or not
      engine.onPress = strike;
      engine.onJudge = (row) => {
        effects.hit(row, engineById.get(row.id), now());
        if (row.auto && lastJudge && !lastJudge.auto && now() - lastJudge.at < 0.28) return;
        lastJudge = { ...row, at: now() };
        const el = $('playLiveJudge');
        el.textContent = labels[row.grade];
        el.style.color = colors[row.grade];
        el.classList.remove('fade');
      };
    }
    function begin() {
      if (cancelled) return;
      disposeChart?.();
      disposeChart = null;
      frozen = model.start - lead;
      anchor = frozen;
      clock = context.currentTime;
      state = 'playing';
      bindEngine();
      pointers.clear();
      updatePressed();
      screen.dataset.state = state;
      $('playCover').hidden = true;
      screen.focus();
      scheduleAudio(anchor);
      raf = requestAnimationFrame(frame);
    }
    function pause(reason = '已暂停') {
      if (state !== 'playing') return;
      frozen = now();
      engine.advance(inputTime());
      clearInputs();
      state = 'paused';
      screen.dataset.state = state;
      stopAudio();
      cancelAnimationFrame(raf);
      draw(frozen);
      $('playCover').hidden = false;
      $('playCover').setAttribute('aria-label', '试玩暂停');
      $('playCover').innerHTML =
        `<div class="play-card"><div class="eyebrow">PAUSED</div><h2>${esc(reason)}</h2><p>已释放所有键位。点击继续后有 1 秒准备时间。</p><label class="range-field">打击特效强度 <output id="playPauseFxValue">${config.hitFx}%</output><input id="playPauseFx" type="range" min="0" max="100" step="1" value="${config.hitFx}"></label><div class="play-pause-sounds"><label class="check-line"><input id="playPauseHitSound" type="checkbox" ${config.hitSound ? 'checked' : ''}>打击音</label><label class="check-line"><input id="playPauseAnswerSound" type="checkbox" ${config.answerSound ? 'checked' : ''}>正解音</label></div><div class="modal-actions"><button id="playResume" data-play-action class="primary">继续试玩</button><button id="playRetry" data-play-action>重新开始</button><button id="playQuit" data-play-action>返回编辑器</button></div></div>`;
      $('playPauseFx').oninput = () => {
        config.hitFx = +$('playPauseFx').value;
        remember(config);
        $('playPauseFxValue').textContent = config.hitFx + '%';
      };
      for (const [id, key] of [
        ['playPauseHitSound', 'hitSound'],
        ['playPauseAnswerSound', 'answerSound'],
      ])
        $(id).onchange = () => {
          config[key] = $(id).checked;
          if (config[key] && !(config[key + 'Volume'] > 0)) config[key + 'Volume'] = 100;
          remember(config);
        };
      $('playResume').onclick = resume;
      $('playRetry').onclick = retry;
      $('playQuit').onclick = close;
      $('playResume').focus();
    }
    async function resume() {
      if (state !== 'paused') return;
      try {
        await context.resume();
        if (cancelled) return;
        anchor = frozen;
        clock = context.currentTime + 1;
        resumeAt = clock;
        state = 'playing';
        screen.dataset.state = state;
        $('playCover').hidden = true;
        scheduleAudio(frozen, clock);
        screen.focus();
        raf = requestAnimationFrame(frame);
      } catch (e) {
        h.toast('音频恢复失败：' + e.message);
      }
    }
    async function retry() {
      try {
        await context.resume();
        if (cancelled) return;
        stopAudio();
        cancelAnimationFrame(raf);
        resumeAt = 0;
        lastJudge = null;
        $('playLiveJudge').textContent = '';
        begin();
      } catch (e) {
        h.toast('无法重新开始：' + e.message);
      }
    }
    function finish() {
      if (state !== 'playing') return;
      frozen = model.end;
      clearInputs();
      stopAudio();
      cancelAnimationFrame(raf);
      const result = engine.finish(),
        award = root.DCPlayResults.assessment(result),
        R = root.DCPlayResults;
      // Only full-length plays make a local record; practice never does.
      if (!result.practice)
        result.record = R.recordBest(
          R.bestKey({
            songId: data.song.id,
            chartId: data.chart.id,
            chart: model.chart,
            mode: config.mode,
            custom: config.custom,
          }),
          result,
        );
      const pct = (v) => (v * 100 === 100 ? '100.00' : (v * 100).toFixed(2)) + '%',
        recordLine = result.practice
          ? `<p class="play-record practice">局部练习 ${fmt(result.start)}～${fmt(result.end)} · 不计入本地纪录</p>`
          : result.record.isNew
            ? `<p class="play-record new">${result.record.previous ? '新纪录！上次最高 ' + pct(result.record.previous.completion) : '首次记录'} · ${R.MODE_NAMES[config.mode]}</p>`
            : `<p class="play-record">本地最高 ${pct(result.record.best.completion)} · ${result.record.best.score.toLocaleString()} 分 · ${R.MODE_NAMES[config.mode]}</p>`;
      state = 'finished';
      screen.dataset.state = state;
      draw(frozen);
      updateHud(frozen);
      $('playCover').hidden = false;
      $('playCover').setAttribute('aria-label', '试玩结束');
      $('playCover').innerHTML =
        `<div class="play-card"><div class="eyebrow">${result.practice ? 'PRACTICE COMPLETE' : 'PLAYTEST COMPLETE'}</div><h2>${result.practice ? '局部练习完成' : '全时长游玩完成'}</h2><div id="playRank" class="play-rank ${award.glow ? 'glow' : ''}" style="--rank-color:${award.color}">${award.rank}</div>${award.clear ? `<div id="playClearBanner" class="play-clear-banner" role="status">${award.clearName}</div>` : ''}<strong class="play-finish-score">${result.completion * 100 === 100 ? '100.00' : (result.completion * 100).toFixed(2)}%</strong><p>${result.score.toLocaleString()} / ${result.maxScore.toLocaleString()} 分 · 最大 Combo ${result.maxCombo.toLocaleString()}</p>${recordLine}<div class="modal-actions"><button id="playOpenResult" data-play-action class="primary">打开成绩图</button><button id="playRetry" data-play-action>再玩一次</button><button id="playQuit" data-play-action>返回编辑器</button></div></div>`;
      $('playOpenResult').onclick = () => showResult(result);
      $('playRetry').onclick = retry;
      $('playQuit').onclick = close;
      $('playOpenResult').focus();
    }
    function updateHud(time) {
      $('playScore').textContent = engine.score.toLocaleString();
      // Rounded down, so that any lost point shows.
      $('playPotential').textContent = (Math.floor(engine.potential() * 10000 + 1e-6) / 100).toFixed(2) + '%';
      $('playCompletion').textContent = ((engine.score / model.maxScore) * 100).toFixed(2) + '%';
      $('playTime').textContent = fmt(Math.max(model.start, time));
      for (const grade of Object.keys(labels))
        $('playJudge-' + grade).textContent = engine.stats[grade].notes;
      $('playProgress').value = C.clamp((time - model.start) / (model.end - model.start), 0, 1);
    }
    function frame(timestamp) {
      if (cancelled || state !== 'playing') return;
      const frameStarted = performance.now(),
        time = now();
      engine.advance(inputTime());
      draw(time);
      screen.dataset.renderMs = (performance.now() - frameStarted).toFixed(2);
      fpsTimes.push(timestamp);
      while (fpsTimes.length && fpsTimes[0] < timestamp - 1000) fpsTimes.shift();
      if (timestamp - lastHud > 80) {
        updateHud(time);
        lastHud = timestamp;
        $('playFps').textContent = fpsTimes.length + ' FPS · 不限帧';
        $('playFps').title = '本帧渲染 ' + screen.dataset.renderMs + ' ms；实际帧率受浏览器与屏幕限制';
      }
      if (
        time >=
        model.end + 0.100001 + Math.max(0, -config.offset / 1000, (config.visualOffset || 0) / 1000)
      ) {
        finish();
        return;
      }
      raf = requestAnimationFrame(frame);
    }
    function draw(audioTime) {
      if (!c || !engine) return;
      const time = audioTime - (config.visualOffset || 0) / 1000;
      c.clearRect(0, 0, w, hg);
      if (backdrop) c.drawImage(backdrop, 0, 0, w, hg);
      c.save();
      if (view) applyView(c, view);
      const scrollNow = C.scrollIntegral(nodes, 0, time),
        items = visualIndex.query(time).slice(),
        seen = new Set(items.map((n) => n.id));
      for (const lane of engine.taps) {
        let index = upperTime(lane, time - 0.101);
        for (; index < lane.length && lane[index].time <= time; index++) {
          const n = lane[index];
          if (!seen.has(n.id) && (!n.result || (n.result.grade === 'miss' && n.result.deltaMs === null))) {
            items.push(visualById.get(n.id));
            seen.add(n.id);
          }
        }
      }
      for (const n of engine.activeHolds)
        if (!seen.has(n.id) && !n.result) {
          items.push(visualById.get(n.id));
          seen.add(n.id);
        }
      for (const item of items) {
        if (!item) continue;
        const record = engineById.get(item.id),
          hold = item.end !== null && !item.fake,
          missed = record?.result?.grade === 'miss' && record.result.deltaMs === null;
        if ((record?.result && (hold || !missed)) || time >= (hold ? item.end + 0.1 : item.time + 0.1))
          continue;
        const alpha = hold && time >= item.time + 0.1 && engine.holding[item.n.lane] !== record ? 0.5 : 1;
        root.DCPreview.drawClassicNote(c, skin, layout, item, {
          time,
          scrollNow,
          speed: config.speed,
          multi: chords.has(item.id),
          prefs: config.previewPrefs || {},
          late: !item.fake,
          alpha,
        });
      }
      for (const r of effects.records(engine, audioTime))
        root.DCPreview.drawEffects(
          c,
          skin,
          layout,
          root.DCPreview.effectDescriptor(skin, layout, String(r.n.lane + 1)),
          r,
          audioTime,
          { auto: true, hitFx: config.hitFx, playing: state === 'playing', judgement: false },
        );
      for (const r of effects.judgeRecords(audioTime))
        root.DCPreview.drawJudgement(
          c,
          skin,
          layout,
          root.DCPreview.effectDescriptor(skin, layout, String(r.n.lane + 1)),
          r.grade,
          { hitFx: config.hitFx, frame: judgeFrames[r.grade]?.[0] },
        );
      root.DCPreview.drawCombo(c, skin, layout, engine.combo, { auto: true });
      root.DCPlayStatus.draw(c, layout, config, engine.pressed);
      if (lastJudge && audioTime - lastJudge.at < 0.3) $('playLiveJudge').classList.remove('fade');
      else $('playLiveJudge').classList.add('fade');

      updatePressed();
      let countdown =
        audioTime < model.start
          ? Math.ceil(model.start - audioTime)
          : context.currentTime < resumeAt
            ? Math.ceil(resumeAt - context.currentTime)
            : 0;
      if (countdown) {
        c.save();
        c.textAlign = 'center';
        c.fillStyle = '#fff';
        c.font = `750 ${Math.max(32, Math.min(w, hg) * 0.08)}px system-ui`;
        c.fillText(String(countdown), w / 2, hg / 2 - 48 * layout.scale);
        c.restore();
      }
      c.restore();
    }
    function showResult(result) {
      disposeChart?.();
      disposeChart = null;
      $('playCover').setAttribute('aria-label', '试玩成绩图与分析');
      $('playCover').innerHTML =
        `<div class="play-result-card"><div class="modal-heading"><h3>试玩成绩图 · ${result.practice ? '局部练习' : '全时长'}</h3><button id="playQuit" data-play-action aria-label="返回编辑器">×</button></div><canvas id="playResultImage" aria-label="试玩成绩图"></canvas><div class="modal-actions"><button id="playDownloadResult" data-play-action>下载成绩图 PNG</button><button id="playRetry" data-play-action>再玩一次</button><button id="playReturn" data-play-action class="primary">返回编辑器</button></div><section class="play-analysis"><h4>判定分析 · ${result.rows.length.toLocaleString()} 个音符</h4><p class="field-hint">按需加载全部音符的柱状图。单点：提前为蓝色，延后为品红色，Miss 显示 100ms+；长条：灰色表示失分比。</p><div class="modal-actions"><button id="playLoadChart" data-play-action>加载判定柱状图</button><button id="playDownloadDetails" data-play-action>下载全部明细 CSV</button></div><div id="playResultChart" class="play-chart" hidden><div class="play-chart-legend"><span class="early">提前单点</span><span class="late">延后单点 / Miss</span><span class="hold">长条失分比</span></div><canvas id="playChartCanvas" tabindex="0" role="img" aria-label="音符判定柱状图，点击柱形查看坐标，也可用左右方向键选择"></canvas><div class="two-fields"><label class="range-field">横向缩放<input id="playChartZoom" data-chart-zoom type="range" min="0" max="100" step="1" value="0"></label><label class="range-field">左右移动<input id="playChartPan" data-chart-pan type="range" min="0" max="0" step="1" value="0"></label></div><p data-chart-range class="field-hint"></p><p id="playChartInfo" data-chart-info class="play-chart-info" role="status">点击柱形查看 (x, y)；也可聚焦图表后使用左右方向键。</p></div></section></div>`;
      $('playLoadChart').onclick = () => {
        $('playResultChart').hidden = false;
        disposeChart = root.DCPlayResults.mount($('playResultChart'), result, { signal: ab.signal });
        $('playLoadChart').hidden = true;
        $('playChartCanvas').focus();
      };
      const image = $('playResultImage');
      drawResultImage(image, data, result, background);
      $('playQuit').onclick = $('playReturn').onclick = close;
      $('playRetry').onclick = retry;
      $('playDownloadResult').onclick = () =>
        image.toBlob((blob) => {
          if (blob) downloadInside(blob, 'DanceCube-playtest-result.png');
          else h.toast('成绩图生成失败');
        }, 'image/png');
      $('playDownloadDetails').onclick = () => {
        const lines = [
          'lane,time_seconds,end_seconds,units,judgement,perfect_tier,delta_ms,held_seconds,bonus_seconds,effective_held_seconds,held_ratio,score',
          ...result.rows
            .slice()
            .sort((a, b) => a.time - b.time || a.lane - b.lane)
            .map((r) =>
              [
                r.lane + 1,
                r.time,
                r.end ?? '',
                r.units,
                labels[r.grade],
                r.tier ?? '',
                r.deltaMs ?? '',
                r.held ?? '',
                r.bonus ?? '',
                r.effectiveHeld ?? '',
                r.ratio ?? '',
                r.points,
              ].join(','),
            ),
        ];
        downloadInside(
          new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
          'DanceCube-playtest-details.csv',
        );
      };
      $('playReturn').focus();
    }
    const downloads = [];
    function downloadInside(blob, name) {
      const url = URL.createObjectURL(blob);
      downloads.push(url);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.textContent = '↧ ' + name + ' · 点击下载';
      a.className = 'download-ready';
      $('playCover').querySelector('.modal-actions').append(a);
      a.click();
    }
    ab.signal.addEventListener('abort', () => downloads.forEach((url) => URL.revokeObjectURL(url)), {
      once: true,
    });
    function point(event) {
      const rect = screen.getBoundingClientRect(),
        [x, y] = fromScreen(
          view || viewOf(config, w, hg),
          event.clientX - rect.left,
          event.clientY - rect.top,
        );
      return { x, y };
    }
    function acceptsInput() {
      return state === 'playing' && now() <= model.end + 0.1 + Math.max(0, -config.offset / 1000);
    }
    screen.addEventListener(
      'pointerdown',
      (e) => {
        if (!acceptsInput() || e.target.closest('[data-play-action]') || e.button > 0) return;
        e.preventDefault();
        screen.setPointerCapture?.(e.pointerId);
        const p = point(e),
          lane = P.hitPad(p.x, p.y, padList);
        pointers.set(e.pointerId, { ...p, origin: lane === null ? null : 'tap' });
        inputs.move('pointer:' + e.pointerId, lane, context.currentTime >= resumeAt);
        updatePressed();
      },
      sig,
    );
    screen.addEventListener(
      'pointermove',
      (e) => {
        if (!pointers.has(e.pointerId) || !acceptsInput()) return;
        e.preventDefault();
        for (const sample of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
          const old = pointers.get(e.pointerId),
            p = point(sample);
          const owner = 'pointer:' + e.pointerId;
          let origin = old.origin;
          for (const event of P.traceInput(
            old.x,
            old.y,
            p.x,
            p.y,
            inputs.owners.get(owner) ?? null,
            padList,
            slideList,
            old.origin || 'tap',
          )) {
            inputs.move(owner, event.lane, context.currentTime >= resumeAt);
            origin = event.origin;
          }
          pointers.set(e.pointerId, { ...p, origin });
        }
        updatePressed();
      },
      sig,
    );
    function up(e) {
      if (!pointers.has(e.pointerId)) return;
      inputs.move('pointer:' + e.pointerId, null);
      pointers.delete(e.pointerId);
      updatePressed();
    }
    screen.addEventListener('pointerup', up, sig);
    screen.addEventListener('pointercancel', up, sig);
    screen.addEventListener('lostpointercapture', up, sig);
    root.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (state === 'playing') pause();
          return;
        }
        const lane = config.pads.findIndex((p) => keyToken(p.key) === keyToken(e.code));
        if (lane < 0) return;
        if (e.target.closest?.('button,a,summary') && state !== 'playing') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat || !acceptsInput()) return;
        inputs.move('key:' + e.code, lane, context.currentTime >= resumeAt);
        updatePressed();
      },
      { ...sig, capture: true },
    );
    root.addEventListener(
      'keyup',
      (e) => {
        if (!inputs?.owners.has('key:' + e.code)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        inputs.move('key:' + e.code, null);
        updatePressed();
      },
      { ...sig, capture: true },
    );
    root.addEventListener('blur', () => pause('窗口失去焦点，已暂停'), sig);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) pause('页面已隐藏，已暂停');
      },
      sig,
    );
    root.addEventListener('resize', resize, sig);
    document.addEventListener(
      'fullscreenchange',
      () => {
        if (document.fullscreenElement === screen) ownedFullscreen = true;
        else if (ownedFullscreen) pause('已退出全屏，试玩暂停');
        resize();
      },
      sig,
    );
    if (context.addEventListener)
      context.addEventListener(
        'statechange',
        () => {
          if (context.state === 'suspended' || context.state === 'interrupted') pause('音频暂停，已释放键位');
        },
        sig,
      );
    $('playTogglePads').onclick = () => {
      config.showPads = screen.dataset.padsHidden === 'true';
      if (preferences) preferences.showPads = config.showPads;
      screen.dataset.padsHidden = String(!config.showPads);
      $('playTogglePads').textContent = config.showPads ? '隐藏键位' : '显示键位';
      $('playTogglePads').setAttribute('aria-pressed', String(config.showPads));
      if (layout) resize();
    };
    $('playPause').onclick = () => pause();
    $('playCancelLoad').onclick = close;
    let nodes = C.scrollNodes(model.chart),
      chords = C.chordHighlights(model.chart.notes),
      visualById = new Map(),
      engineById = new Map(),
      visualIndex = null,
      judgeFrames = {};
    function upperTime(list, time) {
      let lo = 0,
        hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (list[mid].time <= time) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    const originalBind = bindEngine;
    bindEngine = function () {
      originalBind();
      engineById = new Map(engine.items.map((n) => [n.id, n]));
    };
    screen.focus();
    /* Request in this user gesture, before awaiting resource work. */
    let fullscreen = Promise.resolve();
    const fallback = () => {
      if (!cancelled)
        $('playFullscreenHint').textContent =
          '浏览器未允许系统全屏，将使用页面全屏；可在浏览器菜单进入全屏。';
    };
    if (screen.requestFullscreen) {
      try {
        fullscreen = Promise.resolve(screen.requestFullscreen())
          .then(() => (ownedFullscreen = true))
          .catch(fallback);
      } catch {
        fallback();
      }
    } else $('playFullscreenHint').textContent = '此浏览器未提供系统全屏，将使用页面全屏。';
    let audioReady;
    try {
      audioReady = Promise.resolve(context.resume());
    } catch (e) {
      audioReady = Promise.reject(e);
    }
    (async () => {
      try {
        await Promise.all([fullscreen, audioReady]);
        if (cancelled) return;
        progress(18, '音频就绪，正在载入皮肤与判定贴图…');
        const all = Object.keys(skin.atlas?.frames || {}),
          gradeMatches = { perfect: /perfect/i, great: /great/i, good: /good/i, miss: /miss/i };
        for (const grade of Object.keys(gradeMatches))
          judgeFrames[grade] = all.filter((n) => gradeMatches[grade].test(n));
        for (const [i, grade] of ['perfect', 'great', 'good', 'miss'].entries())
          if (!judgeFrames[grade].length && skin.hasFrame('Judge-' + i + '.png'))
            judgeFrames[grade] = ['Judge-' + i + '.png'];
        const frames = [
          ...new Set([...root.DCPreview.skinFrames(skin), ...Object.values(judgeFrames).flat()]),
        ];
        let loaded = 0;
        await Promise.all(
          frames.map(async (name) => {
            await skin.frame(name);
            progress(
              18 + Math.round((++loaded / frames.length) * 48),
              `皮肤贴图 ${loaded} / ${frames.length}`,
            );
          }),
        );
        if (cancelled) return;
        progress(70, '正在读取歌曲曲绘…');
        if (data.background)
          try {
            background = await createImageBitmap(
              new Blob([data.background.data], { type: data.background.mime || 'image/jpeg' }),
            );
          } catch {
            background = null;
          }
        if (cancelled) {
          background?.close?.();
          return;
        }
        await prepareSounds();
        progress(83, '正在建立谱面索引与计分区间…');
        const visual = model.items.map((n) => ({
          ...n,
          scroll: C.scrollIntegral(nodes, 0, n.time),
          endScroll: n.end === null ? null : C.scrollIntegral(nodes, 0, n.end),
        }));
        visualById = new Map(visual.map((n) => [n.id, n]));
        visualIndex = new root.DCRhythm.PreviewIndex(visual, nodes, root.DCPreview.motionRate(config.speed));
        resize();
        await warmUp(frames);
        if (cancelled) return;
        progress(100, '资源加载完成');
        begin();
      } catch (e) {
        if (cancelled) return;
        state = 'error';
        screen.dataset.state = state;
        stopAudio();
        $('playCover').hidden = false;
        $('playCover').innerHTML =
          `<div class="play-card"><h2>暂时无法开始试玩</h2><p role="alert">${esc(e.message)}</p><button id="playQuit" data-play-action>返回编辑器</button></div>`;
        $('playQuit').onclick = close;
      }
    })();
  }
  /*
   * The result picture (6.7.0). Full-length plays and practice look different on purpose: a violet badge
   * and the local record for the one, a teal badge and the practised range on the song for the other.
   */
  function drawResultImage(canvas, data, result, cover = null) {
    const W = 1000,
      H = 1180;
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d'),
      practice = !!result.practice,
      tone = practice ? '#46d6c3' : '#b48cff',
      chart = data.model.chart,
      level = C.LEVELS[chart.tier] || C.LEVELS[0],
      award = root.DCPlayResults.assessment(result),
      R = root.DCPlayResults,
      pct = (v) => (v * 100 === 100 ? '100.00' : (v * 100).toFixed(2)) + '%',
      round = (x, y, w, h, r) => {
        c.beginPath();
        c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h);
      },
      card = (x, y, w, h) => {
        round(x, y, w, h, 22);
        c.fillStyle = 'rgba(255,255,255,0.065)';
        c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.12)';
        c.lineWidth = 1.5;
        c.stroke();
      },
      text = (value, x, y, font, color, align = 'left', max) => {
        c.font = font;
        c.fillStyle = color;
        c.textAlign = align;
        c.fillText(String(value), x, y, max);
        c.textAlign = 'left';
      };
    // Background: the cover, darkened, under a gradient in the mode's colour.
    c.fillStyle = '#080a14';
    c.fillRect(0, 0, W, H);
    if (cover?.width) {
      const scale = Math.max(W / cover.width, H / cover.height);
      c.save();
      c.globalAlpha = 0.32;
      c.filter = 'blur(18px)';
      c.drawImage(
        cover,
        (W - cover.width * scale) / 2,
        (H - cover.height * scale) / 2,
        cover.width * scale,
        cover.height * scale,
      );
      c.restore();
    }
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, practice ? 'rgba(16,58,62,0.82)' : 'rgba(46,28,86,0.82)');
    g.addColorStop(1, 'rgba(6,7,16,0.94)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.fillStyle = tone;
    c.fillRect(0, 0, W, 8);
    // Header: brand, mode badge, cover, title, difficulty.
    text('DANCECUBE STUDIO · PLAYTEST', 60, 62, '600 20px system-ui', 'rgba(255,255,255,0.6)');
    const badge = practice ? `局部练习  ${fmt(result.start)} — ${fmt(result.end)}` : '全时长游玩';
    c.font = '700 22px system-ui';
    const bw = c.measureText(badge).width + 36;
    round(W - 60 - bw, 36, bw, 38, 19);
    c.fillStyle = tone;
    c.fill();
    text(badge, W - 60 - bw / 2, 63, '700 22px system-ui', '#0b0c18', 'center');
    const art = 150;
    round(60, 100, art, art, 18);
    c.save();
    c.clip();
    if (cover?.width) {
      const scale = Math.max(art / cover.width, art / cover.height);
      c.drawImage(
        cover,
        60 + (art - cover.width * scale) / 2,
        100 + (art - cover.height * scale) / 2,
        cover.width * scale,
        cover.height * scale,
      );
    } else {
      c.fillStyle = 'rgba(255,255,255,0.08)';
      c.fillRect(60, 100, art, art);
      text('DC', 60 + art / 2, 100 + art / 2 + 14, '800 40px system-ui', 'rgba(255,255,255,0.4)', 'center');
    }
    c.restore();
    text(data.song.title, 240, 150, '750 42px system-ui', '#fff', 'left', W - 300);
    if (data.song.artist)
      text(data.song.artist, 240, 192, '24px system-ui', 'rgba(255,255,255,0.7)', 'left', W - 300);
    const chip = `${level.name} ${chart.level}`;
    c.font = '700 22px system-ui';
    const cw = c.measureText(chip).width + 30;
    round(240, 212, cw, 36, 10);
    c.fillStyle = level.color;
    c.fill();
    text(chip, 240 + cw / 2, 238, '700 22px system-ui', '#fff', 'center');
    text(
      chart.name || '',
      240 + cw + 14,
      238,
      '22px system-ui',
      'rgba(255,255,255,0.75)',
      'left',
      W - 320 - cw,
    );
    // Completion and rank.
    card(60, 282, W - 120, 210);
    text('完成度', 96, 330, '600 22px system-ui', 'rgba(255,255,255,0.65)');
    text(pct(result.completion), 92, 440, '800 108px system-ui', '#fff');
    text(
      `${result.score.toLocaleString()} / ${result.maxScore.toLocaleString()} 分`,
      96,
      476,
      '500 24px system-ui',
      'rgba(255,255,255,0.75)',
    );
    c.save();
    c.beginPath();
    c.arc(W - 170, 387, 78, 0, Math.PI * 2);
    c.strokeStyle = award.color;
    c.lineWidth = 6;
    c.shadowColor = award.color;
    c.shadowBlur = award.glow ? 26 : 0;
    c.stroke();
    c.restore();
    text(award.rank, W - 170, 412, '850 72px system-ui', award.color, 'center');
    if (award.clear) text(award.clear, W - 170, 492, '800 24px system-ui', award.color, 'center');
    // Judgements: one stacked bar, then the four counts.
    card(60, 516, W - 120, 250);
    text('判定分布', 96, 562, '600 22px system-ui', 'rgba(255,255,255,0.65)');
    text(
      `总物量 ${result.total.toLocaleString()} · 最大 Combo ${result.maxCombo.toLocaleString()}`,
      W - 96,
      562,
      '22px system-ui',
      'rgba(255,255,255,0.65)',
      'right',
    );
    const grades = ['perfect', 'great', 'good', 'miss'],
      units = grades.map((k) => result.stats[k].units),
      all = units.reduce((a, b) => a + b, 0) || 1,
      barX = 96,
      barW = W - 192;
    let x = barX;
    round(barX, 584, barW, 26, 13);
    c.save();
    c.clip();
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fillRect(barX, 584, barW, 26);
    grades.forEach((k, i) => {
      const width = (units[i] / all) * barW;
      c.fillStyle = colors[k];
      c.fillRect(x, 584, width, 26);
      x += width;
    });
    c.restore();
    grades.forEach((k, i) => {
      const cx = 96 + i * ((W - 192) / 4);
      text(labels[k], cx, 662, '700 26px system-ui', colors[k]);
      text(result.stats[k].notes.toLocaleString(), cx, 712, '750 40px system-ui', '#fff');
      text(
        `${result.stats[k].units.toLocaleString()} 物量`,
        cx,
        744,
        '20px system-ui',
        'rgba(255,255,255,0.6)',
      );
    });
    // Local record for full plays, the practised range for practice.
    card(60, 790, W - 120, 170);
    if (practice) {
      const total = data.buffer?.duration || result.end || 1,
        a = 96 + (Math.max(0, result.start) / total) * barW,
        b = 96 + (Math.min(total, result.end) / total) * barW;
      text('练习区间', 96, 836, '600 22px system-ui', 'rgba(255,255,255,0.65)');
      text(
        `${fmt(result.end - result.start)} / 全曲 ${fmt(total)}`,
        W - 96,
        836,
        '22px system-ui',
        'rgba(255,255,255,0.65)',
        'right',
      );
      round(96, 862, barW, 18, 9);
      c.fillStyle = 'rgba(255,255,255,0.1)';
      c.fill();
      round(a, 858, Math.max(6, b - a), 26, 8);
      c.fillStyle = tone;
      c.fill();
      const label = `${fmt(result.start)} — ${fmt(result.end)}`;
      c.font = '600 20px system-ui';
      const lw = c.measureText(label).width,
        lx = Math.max(96 + lw / 2, Math.min(96 + barW - lw / 2, (a + b) / 2));
      text(label, lx, 918, '600 20px system-ui', tone, 'center');
      text('局部练习不计入本地纪录', 96, 946, '20px system-ui', 'rgba(255,255,255,0.55)');
    } else {
      const r = result.record,
        mode = R.MODE_NAMES[data.config.mode] || data.config.mode;
      text(`本地最高纪录 · ${mode}`, 96, 836, '600 22px system-ui', 'rgba(255,255,255,0.65)');
      if (r?.isNew) {
        text(r.previous ? 'NEW RECORD' : 'FIRST RECORD', 96, 900, '850 46px system-ui', tone);
        if (r.previous) {
          const gain = (result.completion - r.previous.completion) * 100;
          text(
            `上次 ${pct(r.previous.completion)}  →  +${gain.toFixed(2)}%`,
            96,
            940,
            '24px system-ui',
            'rgba(255,255,255,0.75)',
          );
        } else
          text('这张谱面在此模式下的第一条本地纪录', 96, 940, '22px system-ui', 'rgba(255,255,255,0.65)');
      } else if (r?.best) {
        text(pct(r.best.completion), 96, 900, '800 46px system-ui', '#fff');
        text(
          `${r.best.score.toLocaleString()} 分 · ${r.best.rank} · ${new Date(r.best.at).toLocaleDateString('zh-CN')}`,
          96,
          940,
          '22px system-ui',
          'rgba(255,255,255,0.65)',
        );
        const gap = (r.best.completion - result.completion) * 100;
        text(
          `距纪录 −${gap.toFixed(2)}%`,
          W - 96,
          900,
          '700 28px system-ui',
          'rgba(255,255,255,0.8)',
          'right',
        );
      }
    }
    // Footer: how this was judged.
    text(
      `Perfect 内档 ${result.perfectTiers[0]} / 外档 ${result.perfectTiers[1]} · 判定边界 ±${result.bounds.join(' / ')} ms`,
      60,
      1010,
      '20px system-ui',
      'rgba(255,255,255,0.6)',
    );
    text(
      `输入校准 ${data.config.offset} ms · 音画 ${data.config.visualOffset || 0} ms · 长条按住时长 + 一次性 200 ms 补偿 · 满分 = 物量 × 100`,
      60,
      1044,
      '20px system-ui',
      'rgba(255,255,255,0.6)',
      'left',
      W - 120,
    );
    c.fillStyle = 'rgba(255,255,255,0.1)';
    c.fillRect(60, 1080, W - 120, 1);
    text('本机实验室成绩 · 非官方成绩', 60, 1124, '20px system-ui', 'rgba(255,255,255,0.5)');
    text(
      new Date().toLocaleString('zh-CN'),
      W - 60,
      1124,
      '20px system-ui',
      'rgba(255,255,255,0.5)',
      'right',
    );
    return canvas;
  }
  root.DCPlayLab = {
    open,
    /** The saved 试玩 setup over the defaults (玩法分析 reads the 键位状态提示区 from it). */
    prefs: () => ({ ...defaults(), ...C.clone(recall() || {}) }),
    startKeyTest,
    testNote,
    viewOf,
    tapZones: (config, w, h) => P.pads(w, h, config.pads, zoneFit(config)),
    fromScreen,
    toScreen,
    TEST_MULTI,
    upgradePrefs: (saved) => upgrade(saved, defaults()),
    active: () => !!active || !!$('playCalibration'),
    drawResultImage,
    keyToken,
    validConfig,
  };
})(typeof window === 'undefined' ? globalThis : window);
