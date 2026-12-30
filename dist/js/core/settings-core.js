/* Versioned, local-only website preferences; never includes account credentials. */
'use strict';
(function (root) {
  const clone = (x) => JSON.parse(JSON.stringify(x)),
    color = (v) => typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v),
    finite = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d),
    clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hex6 = (value) =>
    !color(value)
      ? '#000000'
      : value.length === 4
        ? '#' + [...value.slice(1)].map((x) => x + x).join('')
        : value.slice(0, 7);
  const COLORS = {
    bg: '#100e15',
    panel: '#19161f',
    panel2: '#211c2a',
    border: '#302938',
    text: '#ede9f4',
    muted: '#95899e',
    accent: '#c0a0ff',
    accent2: '#a67aef',
    'on-accent': '#1a102b',
    grid: '#18131f',
    laneA: '#1e1827',
    laneB: '#241d2e',
    gridline: '#393040',
    strongline: '#6d587e',
    danger: '#e8839e',
    note: '#c4a3ff',
  };
  /* [id, name, what it looks like: page, panel, accent, second accent]. The colours are in css/base.css. */
  const THEMES = [
    ['day', '日间 · 晴白', ['#eef1f7', '#ffffff', '#4456d6', '#7a5af0']],
    ['night', '夜间 · 深海', ['#0d1117', '#161c25', '#7cc4ff', '#5a8dff']],
    ['neon', '霓虹 · 紫夜', ['#0f0b1a', '#191329', '#c58bff', '#ff6bc8']],
    ['hacker', '黑客 · 终端', ['#060a08', '#0d1411', '#45e68c', '#1fb6a0']],
    ['sakura', '樱花 · 春粉', ['#fbf1f4', '#fffafb', '#d9487a', '#f08bb0']],
    ['mint', '薄荷 · 汽水', ['#eef8f5', '#fbfffd', '#139a7b', '#3bb8d6']],
    ['mono', '墨白 · 极简', ['#f2f2f0', '#ffffff', '#1f1f1f', '#5c5c58']],
    ['sunset', '落日 · 晚霞', ['#1b1020', '#26162b', '#ff8a5c', '#e45ca8']],
    ['forest', '森林 · 萤火', ['#0c1410', '#131d17', '#a8d672', '#e6cf5c']],
    ['gold', '黑金 · 鎏金', ['#0e0d0b', '#181612', '#e0b453', '#f2d58a']],
    ['arcade', '街机 · 霓彩', ['#07091c', '#0e122b', '#2fe0ff', '#ffe14d']],
    ['claude', '自定义 · Claude 纸页', ['#f3efe6', '#fbf9f4', '#b4532f', '#bb6a38']],
    ['ember', '自定义 · Claude 炉火', ['#1a1714', '#24201c', '#e68a63', '#d9a86c']],
    ['custom', '自定义色号', null],
  ];
  const LINES = [
    ['bar', '小节线'],
    ['beat', '1 / 1 拍线'],
    ...[2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].map((n) => ['sub' + n, '1 / ' + n + ' 拍线']),
    ['lane', '轨道边界线'],
    ['center', '区域分隔线'],
    ['preview', '编辑预览线'],
    ['bpm', 'BPM 节点线'],
    ['effect', 'Effect 节点线'],
    ['onset', '采音点标记线'],
  ];
  const SOUNDS = [
    ...['clear', 'electric', 'dull', 'moderate', 'wood', 'rim', 'clap', 'snap', 'hat', 'kick'],
    ...['cowbell', 'bell', 'drop', 'pixel', 'custom'],
  ];
  /* Before 6.8.0 every subdivision had the same colour. Kept to recognise settings nobody changed. */
  const lineDefaultsV1 = Object.fromEntries(
    LINES.map(([key]) => [
      key,
      {
        color:
          key === 'preview'
            ? '#c0a0ff'
            : key === 'bpm'
              ? '#86b7cf'
              : key === 'effect'
                ? '#d3ae70'
                : key === 'onset'
                  ? '#d0b874'
                  : key === 'lane'
                    ? '#4e435f'
                    : key === 'center'
                      ? '#87719d'
                      : '#8d83aa',
        width: key === 'preview' ? 1.3 : key === 'bar' ? 1.1 : key === 'lane' ? 0.5 : 0.7,
        opacity:
          key === 'preview' ? 100 : key === 'bar' ? 65 : key === 'beat' ? 45 : key === 'lane' ? 55 : 35,
        cap: 'butt',
        pattern: key === 'bpm' ? 'dashed' : 'solid',
      },
    ]),
  );
  /* 6.8.0: one colour per subdivision, as rhythm-game editors usually do (1/2 red, 1/4 blue, 1/8 yellow,
     1/16 green, thirds in violet), and thinner, fainter lines the finer they get. The colours are mid-tones
     that stay readable on the light and the dark themes. */
  const LINE_V2 = {
    bar: ['#cdbdf2', 1.6, 85],
    beat: ['#a99cc4', 1.0, 60],
    sub2: ['#e06c78', 0.9, 55],
    sub3: ['#b07ae8', 0.8, 50],
    sub4: ['#4fa3e3', 0.8, 50],
    sub6: ['#c58fe0', 0.7, 45],
    sub8: ['#e0b84c', 0.7, 45],
    sub12: ['#9a8ad6', 0.6, 40],
    sub16: ['#5cbf8a', 0.6, 40],
    sub24: ['#8f86b5', 0.5, 35],
    sub32: ['#6fb3a0', 0.5, 35],
    sub48: ['#857e9e', 0.4, 30],
    sub64: ['#7d918a', 0.4, 30],
    lane: ['#4e435f', 0.6, 60],
    center: ['#8a74a3', 1.0, 55],
    preview: ['#c0a0ff', 1.4, 100],
    bpm: ['#6fb7d6', 1.2, 80],
    effect: ['#d9a95c', 1.2, 80],
    onset: ['#d8bf6a', 0.8, 55],
  };
  const lineDefaults = Object.fromEntries(
    LINES.map(([key]) => {
      const [color, width, opacity] = LINE_V2[key];
      return [
        key,
        {
          color,
          width,
          opacity,
          cap: 'butt',
          pattern: key === 'bpm' || key === 'effect' ? 'dashed' : 'solid',
        },
      ];
    }),
  );
  const sameLine = (a, b) =>
    !!a &&
    String(a.color).toLowerCase() === b.color &&
    Number(a.width) === b.width &&
    Number(a.opacity) === b.opacity &&
    (a.cap || 'butt') === b.cap &&
    (a.pattern || 'solid') === b.pattern;
  const DEFAULTS = {
    customColors: COLORS,
    // 6.13.0: no default wallpaper. The address used until 6.12 no longer answers.
    background: {
      enabled: false,
      url: '',
      type: 'auto',
      source: 'url',
      mode: 'static',
      zoom: 1.15,
      opacity: 30,
    },
    lineStyles: lineDefaults,
    rulerColor: '#95899e',
    panelOpacity: { sidebar: 70, topbar: 70, editor: 70, preview: 70 },
    unitModel: 'duration',
    holdTickFrames: 12,
    // 6.21.1 声音: 节拍音 is the count-in (four beats before beat 0, optionally every beat); 正解音 the moment a
    // tap or hold head crosses the line (optionally hold tails); 打击音 a lane going from not pressed to
    // pressed in the playtest and key test; three interface sounds. Each has its own volume (0–100); the
    // music has `volume`. The delays and the uploaded sound (type 'custom') are kept in beatSound.
    beatSound: {
      enabled: true,
      type: 'clear',
      volume: 100,
      everyBeat: false,
      delay1Ms: 0,
      delay2Ms: 0,
      autoCalibrate: true,
      customName: '',
    },
    answerSound: { enabled: true, type: 'moderate', volume: 100, holdTails: false },
    hitSound: { enabled: false, type: 'clap', volume: 0 },
    uiConfirm: { enabled: true, type: 'pixel', volume: 50 },
    uiWarn: { enabled: true, type: 'cowbell', volume: 50 },
    uiScene: { enabled: true, type: 'drop', volume: 50 },
    soundRevision: 1,
    playfieldOpacity: 100,
    classicShowHolds: true,
    holdsRevision: 1,
    fpsRevision: 1,
    innerNoteOpacity: 100,
    innerNoteModel: 'opaque-v1',
    previewOffsets: { outer: 0, inner: 0, spawn: 0, holdFx: 0 },
    cursorOverride: false,
    cursorName: '',
    cursorSet: '',
    screenMode: 'free',
    landscape: false,
    landscapeFlip: false,
    portraitLock: false,
    innerApproachRing: true,
    handsOutline: true,
  };
  /* FNV-1a of the default wallpaper address used until 6.12, which no longer answers (6.13.0). */
  function retired(url) {
    let h = 0x811c9dc5;
    for (const ch of url) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    return url.length === 48 && h === RETIRED_WALLPAPER;
  }
  const RETIRED_WALLPAPER = 0x33ddd8b0;
  function normalize(input = {}) {
    const out = { ...input },
      colors = {};
    for (const [key, value] of Object.entries(COLORS))
      colors[key] = color(input.customColors?.[key]) ? input.customColors[key] : value;
    out.customColors = colors;
    out.theme = THEMES.some(([id]) => id === input.theme) ? input.theme : 'neon';
    const bg = Object.fromEntries(
      Object.entries(DEFAULTS.background).map(([key, value]) => [
        key,
        input.background && Object.hasOwn(input.background, key) ? input.background[key] : value,
      ]),
    );
    bg.enabled = bg.enabled !== false;
    bg.source = bg.source === 'local' ? 'local' : 'url';
    bg.type = ['auto', 'image', 'video', 'page'].includes(bg.type) ? bg.type : 'auto';
    bg.mode = ['center', 'static', 'follow'].includes(bg.mode) ? bg.mode : 'static';
    bg.url = String(bg.url || '').slice(0, 8192);
    // The old default wallpaper (offline) is known by its hash only; a setting still on it is cleared.
    if (bg.source === 'url' && retired(bg.url)) {
      bg.url = '';
      bg.enabled = false;
    }
    bg.opacity = clamp(finite(bg.opacity, 30), 0, 100);
    bg.zoom = clamp(finite(bg.zoom, 1.15), 0.1, 10);
    out.background = bg;
    out.lineStyles = {};
    for (const [key] of LINES) {
      const base = clone(lineDefaults[key]),
        // A line still at the old default takes the new default (6.8.0); changed lines are kept.
        old =
          input.lineStylesRevision !== 2 && sameLine(input.lineStyles?.[key], lineDefaultsV1[key])
            ? null
            : input.lineStyles?.[key];
      if (old && typeof old === 'object') {
        base.color = color(old.color) ? old.color : base.color;
        base.width = clamp(finite(old.width, base.width), 0, 30);
        base.opacity = clamp(finite(old.opacity, base.opacity), 0, 100);
        base.cap = ['butt', 'round', 'square'].includes(old.cap) ? old.cap : 'butt';
        base.pattern = ['solid', 'dashed', 'dotted'].includes(old.pattern) ? old.pattern : 'solid';
      } else if (
        !input.lineStyles &&
        ['bar', 'beat', ...LINES.filter(([k]) => k.startsWith('sub')).map(([k]) => k)].includes(key)
      ) {
        if (color(input.gridColor)) base.color = input.gridColor;
        if (Number.isFinite(Number(input.gridWidth)))
          base.width = Number(input.gridWidth) * (key === 'bar' ? 1.6 : 1);
        if (Number.isFinite(Number(input.gridOpacity)))
          base.opacity = Number(input.gridOpacity) * (key === 'bar' ? 1 : key === 'beat' ? 0.75 : 0.5);
      }
      out.lineStyles[key] = base;
    }
    out.lineStylesRevision = 2;
    out.rulerColor = color(input.rulerColor) ? input.rulerColor : DEFAULTS.rulerColor;
    out.previewOffsets = {};
    for (const key of Object.keys(DEFAULTS.previewOffsets))
      out.previewOffsets[key] = clamp(finite(input.previewOffsets?.[key], 0), -10000, 10000);
    for (const key of ['cursorOverride', 'landscape', 'landscapeFlip', 'portraitLock'])
      out[key] = input[key] === true;
    // 6.10.0: show-style holds are the default. Settings saved before held the old default (off), so they
    // move to on once; a choice made after that stays.
    out.classicShowHolds = input.holdsRevision === 1 ? input.classicShowHolds === true : true;
    out.holdsRevision = 1;
    // 6.8.0: one choice of three. Older settings had two check boxes (横屏显示, 不横屏时固定竖屏).
    out.screenMode = ['landscape', 'portrait', 'free'].includes(input.screenMode)
      ? input.screenMode
      : out.landscape
        ? 'landscape'
        : out.portraitLock
          ? 'portrait'
          : 'free';
    out.landscape = out.screenMode === 'landscape';
    out.portraitLock = out.screenMode === 'portrait';
    out.innerApproachRing = input.innerApproachRing !== false;
    // 6.17.12 3D 演出: the cursor of each note outlined in the colour of the limb that plays it (on by default).
    out.handsOutline = input.handsOutline !== false;
    out.innerNoteOpacity =
      input.innerNoteModel === 'opaque-v1' ? clamp(finite(input.innerNoteOpacity, 100), 0, 100) : 100;
    out.innerNoteModel = 'opaque-v1';
    out.panelOpacity = {};
    for (const key of ['sidebar', 'topbar', 'editor', 'preview'])
      out.panelOpacity[key] = clamp(finite(input.panelOpacity?.[key], 70), 0, 100);
    out.unitModel = 'duration';
    out.holdTickFrames = 12;
    delete out.unitGridFrames;
    delete out.unitGridPhaseFrames;
    const sound = input.beatSound || {},
      base = DEFAULTS.beatSound;
    // (before 6.21.1 the beat sound defaulted to 适中 at 65%, and played at every note: those defaults move
    // to the new ones once; a sound or volume the user chose stays)
    const fresh = input.soundRevision !== 1,
      oldDefault = fresh && (sound.type ?? 'moderate') === 'moderate' && finite(sound.volume, 65) === 65;
    out.beatSound = {
      enabled: sound.enabled !== false,
      type: oldDefault ? base.type : SOUNDS.includes(sound.type) ? sound.type : base.type,
      volume: oldDefault ? base.volume : clamp(finite(sound.volume, base.volume), 0, 100),
      everyBeat: sound.everyBeat === true,
      delay1Ms: clamp(finite(sound.delay1Ms, 0), 0, 10000),
      delay2Ms: clamp(finite(sound.delay2Ms, 0), -10000, 10000),
      autoCalibrate: sound.autoCalibrate !== false,
      customName: String(sound.customName || '').slice(0, 200),
    };
    out.metronome = out.beatSound.enabled;
    for (const key of ['answerSound', 'hitSound', 'uiConfirm', 'uiWarn', 'uiScene']) {
      const v = input[key] || {},
        d = DEFAULTS[key];
      out[key] = {
        enabled: typeof v.enabled === 'boolean' ? v.enabled : d.enabled,
        type: SOUNDS.includes(v.type) ? v.type : d.type,
        volume: clamp(finite(v.volume, d.volume), 0, 100),
      };
      if (key === 'answerSound') out[key].holdTails = v.holdTails === true;
    }
    out.soundRevision = 1;
    out.cursorName = String(input.cursorName || '').slice(0, 200);
    out.cursorSet = String(input.cursorSet || '').slice(0, 80);
    out.previewSpeedModel = 'flight-3';
    out.defaultsRevision = 1;
    for (const [key, options, fallback] of [
      ['deviceMode', ['auto', 'pc', 'phone', 'tablet'], 'auto'],
      ['rulerMode', ['bar', 'beat'], 'bar'],
      ['beatFormat', ['both', 'tuple', 'decimal'], 'both'],
      ['wheelDirection', ['natural', 'legacy'], 'natural'],
      ['comboPosition', ['center', 'left', 'right', 'top'], 'center'],
      ['preload', ['off', 'near', 'all'], 'off'],
      ['layout', ['dancecube', 'malody'], 'dancecube'],
      // 6.17.0 玩法分析 · 3D 演出: left blue / right gold (6.17.12 default, was cyan / orange — too like the
      // default cursor; a saved cyan-orange becomes it) or blue / red.
      ['armColors', ['blue-gold', 'blue-red'], 'blue-gold'],
    ])
      out[key] = options.includes(input[key]) ? input[key] : fallback;
    // 6.14.0: computers use the tablet layout (phone first, tablet second); a saved 电脑 becomes 平板.
    if (out.deviceMode === 'pc') out.deviceMode = 'tablet';
    for (const [key, min, max, fallback] of [
      ['rulerSize', 7, 30, 10],
      ['hitFx', 0, 100, 100],
      ['playfieldOpacity', 0, 100, 100],
      ['noteSpeed', 1, 12, 5.6],
      ['rate', 0.1, 4, 1],
      ['zoom', 1, 400, 100],
      ['volume', 0, 100, 65],
      ['brightness', 0, 100, 5],
      ['lineRatio', 0.05, 0.95, 0.72],
    ])
      out[key] = clamp(finite(input[key], fallback), min, max);
    // 6.10.0: 0 is "no limit", the default. Settings saved before held the old default (120, or 60 in the
    // Android app); that moves to no limit once, a choice made after that stays.
    out.targetFps = [0, 60, 120].includes(input.targetFps) ? input.targetFps : 0;
    if (input.fpsRevision !== 1 && input.targetFps === (root.DC_ANDROID ? 60 : 120)) out.targetFps = 0;
    out.fpsRevision = 1;
    if (![1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].includes(out.snap)) out.snap = 2;
    for (const key of ['showFps', 'mobileShortcuts'])
      out[key] = input[key] === undefined ? key === 'showFps' : input[key] === true;
    return out;
  }
  function keyForBeat(beat) {
    if (Math.abs(beat / 4 - Math.round(beat / 4)) < 1e-7) return 'bar';
    if (Math.abs(beat - Math.round(beat)) < 1e-7) return 'beat';
    const f = ((beat % 1) + 1) % 1;
    for (const d of [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64])
      if (Math.abs(f * d - Math.round(f * d)) < 1e-6) return 'sub' + d;
    return 'sub64';
  }
  function line(settings, key) {
    return settings.lineStyles?.[key] || lineDefaults[key] || lineDefaults.beat;
  }
  function stroke(c, settings, key, x1, y1, x2, y2, factor = 1) {
    const s = line(settings, key);
    if (s.width <= 0 || s.opacity <= 0) return false;
    c.save();
    c.strokeStyle = s.color;
    c.lineWidth = s.width;
    c.lineCap = s.cap;
    c.globalAlpha = (s.opacity / 100) * factor;
    c.setLineDash(s.pattern === 'dashed' ? [5, 3] : s.pattern === 'dotted' ? [1, 4] : []);
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.restore();
    return true;
  }
  function effectiveURL(url, origin = root.location?.href || 'https://local.invalid/') {
    const parsed = new URL(url, origin);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw Error('外部背景仅接受 HTTP / HTTPS URL');
    if (new URL(origin).protocol === 'https:' && parsed.protocol === 'http:') parsed.protocol = 'https:';
    return parsed.href;
  }
  function backgroundKind(bg) {
    if (bg.type !== 'auto') return bg.type;
    const path = String(bg.url).split(/[?#]/)[0];
    return /\.(mp4|webm|ogg|mov|m4v)$/i.test(path)
      ? 'video'
      : /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path)
        ? 'image'
        : 'page';
  }
  function pack(input) {
    const defaults = root.DCProject?.DEFAULT_SETTINGS || {},
      allowed = new Set([...Object.keys(defaults), ...Object.keys(DEFAULTS)]),
      settings = {};
    for (const key of allowed) if (Object.hasOwn(input, key)) settings[key] = clone(input[key]);
    return { format: 'dc-web-settings-1', version: 1, settings: normalize(settings) };
  }
  function unpack(value) {
    if (
      value?.format !== 'dc-web-settings-1' ||
      value.version !== 1 ||
      !value.settings ||
      typeof value.settings !== 'object' ||
      Array.isArray(value.settings)
    )
      throw Error('不是受支持的网站设置 JSON');
    return pack(value.settings).settings;
  }
  /** Lighter defaults inside the Android app. Settings the user has saved are not touched. */
  function forApp(settings) {
    if (!root.DC_ANDROID) return settings;
    return {
      ...settings,
      spectrum: false,
      background: { ...settings.background, enabled: false },
    };
  }
  root.DCSettings = {
    forApp,
    DEFAULTS,
    COLORS,
    THEMES,
    LINES,
    normalize,
    keyForBeat,
    line,
    stroke,
    effectiveURL,
    backgroundKind,
    pack,
    unpack,
    color,
    hex6,
  };
})(typeof window === 'undefined' ? globalThis : window);
