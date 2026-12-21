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
  const ZONES = { size: 3, distance: 1, slideSize: 1.6, slideDistance: 1.3, stretch: 50 },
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
    hitSoundVolume: 60,
    answerSound: false,
    answerSoundType: 'wood',
    answerSoundVolume: 60,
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
  });
  /* The last setup is kept in this browser, without the preview settings it was opened with. */
  function remember(config) {
    preferences = C.clone(config);
    delete preferences.previewPrefs;
    try {
      root.localStorage.setItem(STORE, JSON.stringify(preferences));
    } catch {}
  }
  function recall() {
    if (preferences) return preferences;
    try {
      const saved = JSON.parse(root.localStorage.getItem(STORE)),
        base = defaults(),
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
  const SOUND_FIELDS = [
      ['playHitSound', 'hitSound'],
      ['playAnswerSound', 'answerSound'],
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
  function sceneLayout(w, h, skin, config) {
    const l = root.DCPreview.layout(w, h, skin, config.previewPrefs || {}),
      target = Math.min(w, h) * 0.3 * zoneFit(config),
      factor = target / (l.radius * l.scale);
    l.scale *= factor;
    l.picture.scale *= factor;
    return l;
  }
  function drawSlideZones(c, w, h, config) {
    c.save();
    c.setLineDash([7, 6]);
    c.lineWidth = 1.5;
    c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#fff';
    c.globalAlpha = 0.6;
    for (const p of P.pads(w, h, slidePads(config), zoneFit(config))) {
      c.beginPath();
      P.outline(p).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.stroke();
    }
    c.restore();
  }
  function drawPads(c, w, h, config, held = []) {
    const list = P.pads(w, h, config.pads, zoneFit(config));
    if (config.showPads === false) return list;
    const style = getComputedStyle(document.documentElement),
      value = (key, fallback) => style.getPropertyValue('--' + key).trim() || fallback;
    const isOn = (p) => held[p.lane] && config.padFeedback > 0;
    // Zones may overlap, so no fill may cover the border or the label of another one.
    // They stay translucent, so the playfield and its frame remain visible underneath.
    c.save();
    for (const p of [...list].sort((a, b) => !!isOn(a) - !!isOn(b))) {
      hex(c, p.x, p.y, p.r);
      c.globalAlpha = isOn(p) ? 0.55 : 0.1;
      c.fillStyle = value('accent', '#c0a0ff');
      c.fill();
    }
    c.restore();
    for (const p of list) {
      const on = isOn(p);
      hex(c, p.x, p.y, p.r);
      c.strokeStyle = on ? value('text', '#ede9f4') : value('accent', '#c0a0ff');
      c.lineWidth = on ? 3 : 1.5;
      c.stroke();
      c.textAlign = 'center';
      c.fillStyle = on ? value('on-accent', '#1a102b') : value('text', '#ede9f4');
      c.font = `650 ${Math.max(12, p.r * 0.5)}px system-ui`;
      c.fillText(keyName(config.pads[p.lane].key), p.x, p.y + 3);
      c.font = `${Math.max(9, p.r * 0.24)}px system-ui`;
      c.fillStyle = on ? value('on-accent', '#1a102b') : value('muted', '#95899e');
      c.fillText('轨道 ' + (p.lane + 1), p.x, p.y + p.r * 0.46);
    }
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
    config.previewPrefs = h.previewPrefs?.() || {};
    if (!preferences) {
      config.speed = config.previewPrefs.noteSpeed || config.speed;
      config.hitFx = config.previewPrefs.hitFx ?? 100;
    }
    config.volume = h.volume?.() ?? config.volume;
    h.open(
      h.header('▷ 谱面试玩 <span class="tiny-tag">实验室 · CLASSIC 6K</span>') +
        `<form id="playSetup" class="play-setup"><div class="play-setup-main"><p class="modal-copy">用键盘或触屏试玩本机歌曲。全时长游玩 / 局部练习均独立计分，编辑中的谱面不会被改写。</p><div class="two-fields"><label class="field">歌曲<select id="playSong">${songs.map((s) => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('')}</select></label><label class="field">经典 6K 难度<select id="playChart"></select></label></div><div class="two-fields"><label class="field">游玩范围<select id="playRange"><option value="full">全时长游玩</option><option value="part">局部时长练习</option></select></label><label class="field">计分方式<select id="playMode"><option value="standard">默认模式</option><option value="professional">专业模式</option><option value="custom">自定义模式</option></select></label></div><div id="playRangeFields" class="two-fields" hidden><label class="field">开始 · 音频秒数<input id="playFrom" type="number" min="0" step="0.001" value="0"></label><label class="field">结束 · 音频秒数<input id="playTo" type="number" min="0.001" step="0.001"></label></div><p id="playSelection" class="field-hint" role="status">正在读取歌曲时长…</p><div id="playCustom" class="play-custom" hidden>${['Perfect 内档 ＜', 'Perfect 外档 ＜', 'Great ＜', 'Good ＜ / Miss ≥'].map((label, i) => `<label class="field">${label}<input data-window="${i}" type="number" min="1" max="99" step="1" value="${config.custom[i]}">ms</label>`).join('')}</div><p id="playRules" class="field-hint"></p><details><summary>界面与输入校准</summary><div class="two-fields"><label class="field">音符流速<input id="playSpeed" type="number" min="1" max="12" step="0.1" value="${config.speed}" required></label><label class="field">背景亮度 · %<input id="playBrightness" type="number" min="0" max="100" value="${config.brightness}" required></label><label class="field">音量 · %<input id="playVolume" type="number" min="0" max="100" value="${config.volume}" required></label><label class="field">音画偏移 · ms<input id="playVisualOffset" type="number" min="-500" max="500" value="${config.visualOffset || 0}" required></label><label class="field">输入校准 · ms<input id="playOffset" type="number" min="-500" max="500" value="${config.offset}" required></label></div><label class="range-field">打击特效强度 <output id="playHitFxValue">${config.hitFx}%</output><input id="playHitFx" type="range" min="0" max="100" step="1" value="${config.hitFx}"></label><label class="range-field">按键反馈不透明度 <output id="playPadFeedbackValue">${config.padFeedback}%</output><input id="playPadFeedback" type="range" min="0" max="100" step="1" value="${config.padFeedback}"></label><p class="field-hint">0% 关闭触控键位的按下高亮；此项不影响皮肤打击特效或实际判定。</p><div class="play-sounds">${[
          ['HitSound', '打击音', '按中音符的瞬间发声'],
          ['AnswerSound', '正解音', '在每个音符的正确时刻发声，与是否按中无关'],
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
              )}</select></label><label class="field">音量 · %<input id="play${id}Volume" type="number" min="0" max="100" value="${config[key + 'Volume']}" required></label></div><button type="button" data-audition="${id}">试听</button></fieldset>`;
          })
          .join(
            '',
          )}</div><p class="field-hint">音画正值让画面晚到、负值提前；输入正值把判定时间后移、负值前移。试玩始终使用原速音频；流速仅影响视觉。默认不设帧率上限，实际由浏览器和屏幕刷新率决定。</p><button id="playAutoCalibration" type="button">120 BPM · 四拍音画 / 自动输入校准</button><label class="check-line"><input id="playShowPads" type="checkbox" ${config.showPads !== false ? 'checked' : ''}>游玩时显示触控键位（关闭后右侧预览仍会显示，开始游戏才隐藏；判定不受影响）</label></details><h4>判定区与热键</h4><p class="field-hint">点选热键后按下新键。数字行 / 小键盘数字通用；Esc 暂停。距离相对于中心，大小为独立倍率；布局会自动适配屏幕。</p><p class="field-hint"><b>点击区</b>（实心六边形）只在手指按下的瞬间判断轨道；<b>滑动区</b>（虚线六边形）只在手指滑动时判断是否换轨。点击区可以重叠，按在重叠处时算几何中心离手指最近的轨道；滑动区不能重叠，但可以从轨道判定点向中心拉长。</p><div class="two-fields play-pad-masters"><div><label class="check-line"><input id="playSyncSize" type="checkbox" ${config.syncSize ? 'checked' : ''}>六轨统一大小</label><label class="field">点击区大小 ×<input id="playAllSize" type="number" min="0" step="any" value="${config.allSize}"></label><label class="field">滑动区大小 ×<input id="playSlideSize" type="number" min="0" step="any" value="${config.slideSize}"></label></div><div><label class="check-line"><input id="playSyncDistance" type="checkbox" ${config.syncDistance ? 'checked' : ''}>六轨统一距离</label><label class="field">点击区距离 ×<input id="playAllDistance" type="number" min="0" step="any" value="${config.allDistance}"></label><label class="field">滑动区距离 ×<input id="playSlideDistance" type="number" min="0" step="any" value="${config.slideDistance}"></label></div></div><label class="range-field">滑动区向中心拉长 <output id="playSlideStretchValue">${config.slideStretch}%</output><input id="playSlideStretch" type="range" min="0" max="80" step="5" value="${config.slideStretch}"></label><p class="field-hint">勾选后锁定对应的逐轨输入并同步全局数值；取消勾选可独立调整。大小、距离均接受正数；滑动区重叠时无法开始试玩。默认点击区大小 3 倍、距离 1 倍；滑动区大小 1.6 倍、距离 1.3 倍，向中心拉长 50%。</p><div class="play-pad-table"><table><thead><tr><th>轨道</th><th>热键</th><th>点击距离</th><th>点击大小</th><th>滑动距离</th><th>滑动大小</th></tr></thead><tbody>${config.pads.map((p, i) => `<tr><th scope="row">${i + 1}</th><td><button type="button" class="play-bind" data-bind="${i}" aria-label="设置轨道 ${i + 1} 热键">${esc(keyName(p.key))}</button></td><td><input aria-label="轨道 ${i + 1} 距离" data-pad="${i}" data-property="distance" type="number" min="0" step="any" value="${p.distance}" required></td><td><input aria-label="轨道 ${i + 1} 大小" data-pad="${i}" data-property="size" type="number" min="0" step="any" value="${p.size}" required></td>${['distance', 'size'].map((key) => `<td><input aria-label="轨道 ${i + 1} 滑动区${key === 'size' ? '大小' : '距离'}" data-slide-pad="${i}" data-slide-property="${key}" type="number" min="0" step="any" value="${config.slidePads[i][key]}" required></td>`).join('')}</tr>`).join('')}</tbody></table></div></div><aside class="play-setup-aside"><div class="eyebrow">TOUCH & KEYBOARD</div><h4>六边形键位预览</h4><canvas id="playLayout" aria-label="六轨键位布局预览"></canvas><p class="field-hint">按下点击区，或手指滑入另一轨的滑动区，都会触发一次单点操作。假键自动显示 Perfect，不计物量，也不会占用你的点击。每次按下优先作用于本轨最早可判定的一根音符；长条可松手再接回，持续按住不会激活下一根。</p><p class="field-hint">长条：超过 80% 为 Perfect，60%～80% 为 Great，5%～60% 为 Good，其余 Miss。所有模式相同；须在头部前 100ms 至尾部后 100ms 之间重新按下；（累计有效按住时长＋一次性 200ms）÷ 原长条时长。补偿只对已激活的长条生效，多次接回不重复添加。松手时超过 80% 将立即完成 Perfect。</p><p class="field-hint">这是本地实验室成绩，不写入官方账号。触控、音响与屏幕延迟会影响实际手感，可通过输入校准调整。</p><button id="playResetLayout" type="button" class="wide">恢复默认键位</button></aside><div class="play-setup-footer"><p id="playError" role="alert"></p><button type="button" data-close>取消</button><button id="playStart" type="submit" class="primary" disabled>开始试玩 ↗ 全屏</button></div></form>`,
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
      root.DCPreview.drawFrame(c, h.skin(), l);
      // The preview always shows the zones; hiding them starts with the game itself.
      drawPads(c, w, hg, { ...config, showPads: true });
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
    async function changeChart() {
      const token = ++selectionToken;
      selected = null;
      $('playStart').disabled = true;
      $('playSelection').textContent = '正在读取本地音频与时长…';
      $('playError').textContent = '';
      try {
        const song = songs.find((s) => s.id === $('playSong').value),
          chart = song.charts.find((c) => c.id === $('playChart').value),
          media = h.media(song.id, chart);
        if (!media?.audio) throw Error('这份难度缺少音乐，请返回歌曲库导入 / 补充音频');
        const key = song.id + ':' + chart.id;
        let buffer = cache.get(key);
        if (!buffer) {
          buffer = media.buffer || (await h.audio().decodeAudioData(media.audio.data.slice().buffer));
          cache.set(key, buffer);
        }
        if (token !== selectionToken || !form.isConnected) return;
        const snapshot = C.validateChart(chart),
          model = P.prepare(snapshot, { duration: buffer.duration });
        selected = { song, chart: snapshot, buffer, background: media.background };
        $('playFrom').value = 0;
        $('playTo').value = (Math.floor(model.end * 1000) / 1000).toFixed(3);
        selectionInfo();
      } catch (e) {
        if (token !== selectionToken || !form.isConnected) return;
        $('playSelection').textContent = '暂时无法开始';
        $('playError').textContent = e.message;
      }
    }
    function changeSong() {
      const song = songs.find((s) => s.id === $('playSong').value);
      $('playChart').innerHTML = song.charts
        .map(
          (c) =>
            `<option value="${esc(c.id)}">${esc(C.LEVELS[c.tier].name + ' ' + c.level + ' · ' + c.name)}</option>`,
        )
        .join('');
      if (song.charts.some((c) => c.id === h.currentChart())) $('playChart').value = h.currentChart();
      changeChart();
    }
    if (songs.some((s) => s.id === h.currentSong())) $('playSong').value = h.currentSong();
    $('playMode').value = config.mode;
    ruleText();
    $('playSong').onchange = changeSong;
    $('playChart').onchange = changeChart;
    $('playMode').onchange = ruleText;
    $('playRange').onchange = () => {
      const part = $('playRange').value === 'part';
      $('playRangeFields').hidden = !part;
      $('playFrom').disabled = $('playTo').disabled = !part;
      selectionInfo();
    };
    $('playFrom').oninput = $('playTo').oninput = selectionInfo;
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
    changeSong();
    drawLayout();
  }
  function startGame(h, data) {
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
    const hitVoice = new root.DCBeatSound.Player({ audio: () => context, output: () => gain }),
      answerVoice = new root.DCBeatSound.Player({ audio: () => context, output: () => gain }),
      sounds = {},
      // One click per moment, however many notes start there. Fake notes stay silent.
      answers = [
        ...new Set(model.items.filter((n) => n.units && !n.clipped).map((n) => +n.time.toFixed(4))),
      ].map((time) => ({ time }));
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
      frozen = model.start - 2,
      lastHud = 0,
      fpsTimes = [],
      lastJudge = null,
      ownedFullscreen = false,
      resumeAt = 0,
      backdrop = null,
      disposeChart = null;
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
      const offset = Math.max(0, time);
      if (offset >= data.buffer.duration) return;
      source = context.createBufferSource();
      source.buffer = data.buffer;
      source.connect(gain);
      source.start(when + Math.max(0, -time), offset);
    }
    function close() {
      if (cancelled) return;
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
      screen.querySelectorAll('[data-lane]').forEach((button, i) => {
        const p = padList[i];
        Object.assign(button.style, {
          left: p.x + 'px',
          top: p.y + 'px',
          width: p.r * Math.sqrt(3) + 'px',
          height: p.r * 2 + 'px',
          fontSize: Math.max(12, p.r * 0.5) + 'px',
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
      root.DCPreview.drawFrame(bc, skin, layout);
      if (config.showPads !== false) {
        bc.save();
        bc.globalAlpha = 0.75;
        bc.lineWidth = 1.5;
        bc.strokeStyle = getComputedStyle(screen).getPropertyValue('--accent').trim() || '#c0a0ff';
        for (const p of padList) {
          hex(bc, p.x, p.y, p.r);
          bc.stroke();
        }
        bc.restore();
        drawSlideZones(bc, w, hg, config);
      }
      placeJudgements();
      if (engine) draw(now());
    }
    function placeJudgements() {
      const panel = $('playJudgements'),
        pw = w < 900 ? 94 : 130,
        ph = 126,
        right = layout.cx + Math.max(...layout.boundary.map((p) => p[0])) * layout.scale,
        top = layout.cy + Math.min(...layout.boundary.map((p) => p[1])) * layout.scale,
        padRight = Math.max(...padList.map((p) => p.x + p.r));
      let x, y;
      if (padRight + 12 + pw <= w - 10) {
        x = padRight + 12;
        y = Math.max(105, top);
      } else if (right + 10 + pw <= w - 10) {
        x = right + 10;
        y = Math.max(100, Math.min(top, layout.cy - padList[4].r - ph - 12));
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
      engine.onStrike = strike;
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
      frozen = model.start - 2;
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
        award = root.DCPlayResults.assessment(result);
      state = 'finished';
      screen.dataset.state = state;
      draw(frozen);
      updateHud(frozen);
      $('playCover').hidden = false;
      $('playCover').setAttribute('aria-label', '试玩结束');
      $('playCover').innerHTML =
        `<div class="play-card"><div class="eyebrow">${result.practice ? 'PRACTICE COMPLETE' : 'PLAYTEST COMPLETE'}</div><h2>试玩完成</h2><div id="playRank" class="play-rank ${award.glow ? 'glow' : ''}" style="--rank-color:${award.color}">${award.rank}</div>${award.clear ? `<div id="playClearBanner" class="play-clear-banner" role="status">${award.clearName}</div>` : ''}<strong class="play-finish-score">${result.completion * 100 === 100 ? '100.00' : (result.completion * 100).toFixed(2)}%</strong><p>${result.score.toLocaleString()} / ${result.maxScore.toLocaleString()} 分 · 最大 Combo ${result.maxCombo.toLocaleString()}</p><div class="modal-actions"><button id="playOpenResult" data-play-action class="primary">打开成绩图</button><button id="playRetry" data-play-action>再玩一次</button><button id="playQuit" data-play-action>返回编辑器</button></div></div>`;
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
      drawResultImage(image, data, result);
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
      const rect = screen.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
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
        const p = point(e);
        pointers.set(e.pointerId, p);
        inputs.move('pointer:' + e.pointerId, P.hitPad(p.x, p.y, padList), context.currentTime >= resumeAt);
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
          for (const event of P.traceInput(
            old.x,
            old.y,
            p.x,
            p.y,
            inputs.owners.get(owner),
            padList,
            slideList,
          ))
            inputs.move(owner, event.lane, context.currentTime >= resumeAt);
          pointers.set(e.pointerId, p);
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
        progress(100, '资源加载完成');
        resize();
        if (cancelled) return;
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
  function drawResultImage(canvas, data, result) {
    canvas.width = 1000;
    canvas.height = 1080;
    const c = canvas.getContext('2d'),
      g = c.createLinearGradient(0, 0, 1000, 1080);
    g.addColorStop(0, '#241b3c');
    g.addColorStop(1, '#080a15');
    c.fillStyle = g;
    c.fillRect(0, 0, 1000, 1080);
    c.fillStyle = '#bca0f2';
    c.font = '600 21px system-ui';
    c.fillText('DANCECUBE STUDIO  /  PLAYTEST LAB', 65, 75);
    c.fillStyle = '#fff';
    c.font = '700 40px system-ui';
    c.fillText(data.song.title, 65, 151, 870);
    c.fillStyle = '#c4b8d7';
    c.font = '24px system-ui';
    c.fillText(
      C.LEVELS[data.model.chart.tier].name + ' ' + data.model.chart.level + ' · ' + data.model.chart.name,
      65,
      198,
      870,
    );
    c.fillText(
      `${result.practice ? '局部练习' : '全时长游玩'}  ${fmt(result.start)} — ${fmt(result.end)}`,
      65,
      244,
    );
    c.fillStyle = '#edd6ff';
    c.font = '750 103px system-ui';
    c.fillText((result.completion * 100).toFixed(2) + '%', 65, 387);
    const award = root.DCPlayResults.assessment(result);
    c.save();
    c.textAlign = 'center';
    c.fillStyle = award.color;
    c.shadowColor = award.color;
    c.shadowBlur = award.glow ? 25 : 0;
    c.font = '800 78px system-ui';
    c.fillText(award.rank, 810, 372);
    c.shadowBlur = 0;
    if (award.clear) {
      c.font = '700 28px system-ui';
      c.fillText(award.clear, 810, 420);
    }
    c.restore();
    c.fillStyle = '#fff';
    c.font = '650 37px system-ui';
    c.fillText(result.score.toLocaleString() + ' / ' + result.maxScore.toLocaleString(), 65, 455);
    c.fillStyle = '#c4b8d7';
    c.font = '23px system-ui';
    c.fillText(
      `总物量 ${result.total.toLocaleString()}   最大 Combo ${result.maxCombo.toLocaleString()}`,
      65,
      505,
    );
    let y = 582;
    for (const grade of ['perfect', 'great', 'good', 'miss']) {
      c.fillStyle = colors[grade];
      c.font = '650 29px system-ui';
      c.fillText(labels[grade], 65, y);
      c.fillStyle = '#eee9f4';
      c.textAlign = 'right';
      c.font = '26px system-ui';
      c.fillText(`${result.stats[grade].notes} 个音符  /  ${result.stats[grade].units} 物量`, 930, y);
      c.textAlign = 'left';
      y += 57;
    }
    c.fillStyle = '#c4b8d7';
    c.font = '21px system-ui';
    c.fillText(
      `Perfect 单点内档 ${result.perfectTiers[0]} / 外档 ${result.perfectTiers[1]}（均 100 分 / 物量）`,
      65,
      846,
    );
    c.fillText(
      `判定边界 ±${result.bounds.join(' / ')} ms · 输入校准 ${data.config.offset} ms / 音画 ${data.config.visualOffset || 0} ms`,
      65,
      889,
    );
    c.fillText('长条有效累计时长 + 一次性 200ms 补偿；满分 = 物量 × 100', 65, 930);
    c.font = '19px system-ui';
    c.fillStyle = '#8e839f';
    c.fillText('本机实验室成绩 · 非官方成绩 · ' + new Date().toLocaleString('zh-CN'), 65, 1010);
    return canvas;
  }
  root.DCPlayLab = {
    open,
    active: () => !!active || !!$('playCalibration'),
    drawResultImage,
    keyToken,
    validConfig,
  };
})(typeof window === 'undefined' ? globalThis : window);
