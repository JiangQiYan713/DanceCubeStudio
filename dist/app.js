'use strict';
const C = window.DCCore,
  $ = (id) => document.getElementById(id),
  $$ = (s) => [...document.querySelectorAll(s)];
const DEFAULT_SETTINGS = DCProject.DEFAULT_SETTINGS;
let session = null,
  assets = new Map(),
  skin = null,
  referenceProfiles = [],
  audioContext,
  masterGain,
  analyser,
  source,
  audioBuffer = null,
  loadedAudioName = '',
  backgroundImage = null,
  analysis = null,
  analysisCacheId = '',
  analysisPromise = null,
  worker = null;
let position = 0,
  playing = false,
  startPosition = 0,
  startClock = 0,
  tool = 'tap',
  selection = new Set(),
  clipboard = [],
  drag = null,
  history = [],
  future = [],
  palette = {},
  noteCache = [],
  scrollCache = [],
  ready = false,
  task = null,
  saveTimer,
  toastTimer,
  frameTime = 0,
  lastSave = 0,
  writeChain = Promise.resolve(),
  databasePromise,
  drawDirty = true;
let chordIds = new Set(),
  pendingTiming = null,
  timingOrigin = null,
  deletionBusy = false,
  libraryRevision = 0,
  coverObjectURL = null;
let previewChartId = null,
  showEngine = null,
  previewIndex = null,
  unitIndex = null,
  preloadGeneration = 0,
  preloadPromise = null,
  gridSignature = '',
  nativeCacheTimer,
  nativeCacheRunning = false,
  nativeDirty = new Set(),
  panMode = false,
  librarySignature = '',
  detectedRefresh = 0,
  renderTimes = [],
  lastDraw = 0,
  lastFpsUpdate = 0,
  measuredFps = 0,
  frequencyAudioKey = '',
  preloadedWindow = null;
const chart = () => session.charts.find((c) => c.id === session.activeChartId) || session.charts[0];
const settings = () => session.settings;
const beatPlayer = new DCBeatSound.Player({ audio: getAudio, output: () => masterGain });
let beatSoundWarning = false,
  playPreparing = false,
  playGeneration = 0;
function minTime() {
  return C.beatToTime(chart(), -16);
}
function signedTime(t, ms = false) {
  return (t < 0 ? '−' : '') + fmt(Math.abs(t), ms);
}
const isShow = () => chart()?.mode === 'show';
const allEntries = () => (isShow() ? DCShowEdit.entries(chart()) : chart().notes);
const showHooks = {
  chart,
  settings,
  skin: () => skin,
  base: geometry,
  separate: () => !!settings().separateSlides,
  bottom: viewBottom,
  snap: () => settings().snap,
  tool: () => tool,
  selection: () => selection,
  select: (ids) => {
    selection = ids;
    updateSelectionUI();
  },
  before: beforeChange,
  changed,
  dirty: () => (drawDirty = true),
  toast,
  hover: (lane, beat) =>
    ($('hoverPos').textContent =
      `轨 ${lane} · ${beatLabel(beat)} 拍 · ${signedTime(C.beatToTime(chart(), beat), true)}`),
  palette: () => palette,
  analysis: drawAnalysis,
  preroll: drawPreroll,
  beatLabel,
  currentBeat: () => C.timeToBeat(chart(), position),
  esc,
  open: openModal,
  header,
};
function editableChart() {
  return true;
}
const unitCache = new WeakMap();
function chartUnitIndex(ch) {
  const p = settings(),
    signature = [ch.bpm, ch.offset, ch.audioBeat].join('|'),
    previous = unitCache.get(ch);
  if (
    previous &&
    previous.notes === ch.notes &&
    previous.shownotes === ch.shownotes &&
    previous.timings === ch.timings &&
    previous.signature === signature &&
    previous.length === ch.notes.length
  )
    return previous.index;
  const index = DCUnits.index(ch, p);
  unitCache.set(ch, {
    notes: ch.notes,
    shownotes: ch.shownotes,
    timings: ch.timings,
    length: ch.notes.length,
    signature,
    index,
  });
  return index;
}
function chartUnits(ch) {
  return chartUnitIndex(ch).total;
}
function toast(s) {
  $('toast').textContent = s;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4200);
}
function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function header(title) {
  return `<div class="modal-heading"><h3>${title}</h3><button data-close aria-label="关闭">×</button></div>`;
}
function openModal(html, large = false) {
  $('modal').classList.remove('account-modal');
  $('modal').classList.toggle('skin-modal', large);
  $('modalBody').innerHTML = html;
  $$('[data-close]').forEach((b) => (b.onclick = () => $('modal').close()));
  if (!$('modal').open) $('modal').showModal();
}
$('modal').addEventListener('click', (e) => {
  if (!deletionBusy && e.target === $('modal')) {
    const r = $('modal').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('modal').close();
  }
});
function download(data, name, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.className = 'download-ready';
  a.textContent = '↧ ' + name + ' · 点击下载';
  const previous = $('downloadReady');
  if (previous) previous.remove();
  const box = document.createElement('div');
  box.id = 'downloadReady';
  box.className = 'download-ready-box';
  box.append(a);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.title = '收起下载入口';
  close.onclick = () => box.remove();
  box.append(close);
  ($('modal').open ? $('modalBody') : document.body).append(box);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    box.remove();
  }, 300000);
  return a;
}
function db() {
  if (!databasePromise)
    databasePromise = new Promise((resolve, reject) => {
      const r = indexedDB.open('dancecube-studio-v2', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('store');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  return databasePromise;
}
async function dbGet(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction('store').objectStore('store').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function dbPut(entries) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('store', 'readwrite'),
      s = tx.objectStore('store');
    for (const [k, v] of entries) s.put(v, k);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('缓存写入被中断'));
  });
}
function sessionText() {
  DCProject.sync(session);
  session.view.tool = tool;
  session.view.selection = [...selection];
  session.clipboard = clipboard;
  session.view.position = position;
  session.savedAt = Date.now();
  return JSON.stringify(session);
}
function flushSave() {
  if (!ready || deletionBusy) return;
  scheduleNativeCache();
  clearTimeout(saveTimer);
  const text = sessionText();
  let localOK = true;
  try {
    localStorage.setItem('dc-studio-session-v2', text);
  } catch (e) {
    localOK = false;
  }
  const captured = JSON.parse(text);
  writeChain = writeChain
    .catch(() => {})
    .then(() => dbPut([['session', captured]]))
    .then(() => {
      $('saveState').textContent = localOK ? '已自动保存' : '已保存到本机数据库';
    })
    .catch(() => {
      $('saveState').textContent = localOK ? '谱面已保存 · 资源缓存异常' : '保存失败 · 请导出备份';
      toast('本机存储写入失败，请导出完整 MCZ 备份');
    });
  lastSave = performance.now();
}
function save() {
  if (!ready || deletionBusy) return;
  $('saveState').textContent = '正在保存…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 160);
}
async function persistAssets(next = assets) {
  await dbPut([['assets', [...next.entries()]]]);
}
function validateSession(value) {
  return DCProject.normalize(value);
}
async function defaultSession() {
  const r = await fetch('assets/default-charts.json');
  if (!r.ok) throw Error('默认谱面读取失败');
  const sourceCharts = await r.json(),
    charts = sourceCharts.map((f) => C.fromMC(f.mc, f.filename));
  charts.sort((a, b) => b.level - a.level);
  referenceProfiles = C.learn(charts);
  return DCProject.normalize({
    format: 'dc-studio-3',
    song: { title: sourceCharts[0].mc.meta.song.title, artist: sourceCharts[0].mc.meta.song.artist },
    charts,
    activeChartId: charts[0].id,
    settings: { ...DEFAULT_SETTINGS },
    view: { bottomBeat: null, position: 0 },
    savedAt: 0,
  });
}
async function defaultAssets() {
  const names = ['1738076956.ogg', 'Crush BETA(VIP).jpg'];
  const pairs = await Promise.all(
    names.map(async (name) => {
      const r = await fetch('assets/' + encodeURIComponent(name));
      if (!r.ok) throw Error('默认资源读取失败：' + name);
      return [
        name,
        {
          data: new Uint8Array(await r.arrayBuffer()),
          mime: name.endsWith('ogg') ? 'audio/ogg' : 'image/jpeg',
        },
      ];
    }),
  );
  return new Map(pairs);
}
function migrateLegacy(old) {
  if (
    old.title === 'Neon Horizon' &&
    old.demo &&
    old.notes?.length === 96 &&
    old.bpm === 150 &&
    old.offset === 0
  )
    return null;
  const notes = (old.notes || []).map((n) => ({ ...n, lane: [0, 1, 2, 5, 4, 3][n.lane] }));
  const c = C.validateChart({
    id: C.uid(),
    filename: 'legacy.mc',
    name: old.difficulty + ' Lv.' + old.level,
    creator: old.creator,
    level: old.level,
    bpm: old.bpm,
    timings: old.timings || [],
    effects: [],
    offset: -(old.offset || 0),
    audioBeat: 0,
    audioName: old.audioName || '',
    backgroundName: '',
    beats: old.beats,
    notes,
  });
  return {
    format: 'dc-studio-2',
    song: { title: old.title === 'Neon Horizon' ? 'DanceCube Studio' : old.title, artist: old.artist || '' },
    charts: [c],
    activeChartId: c.id,
    settings: { ...DEFAULT_SETTINGS },
    view: { bottomBeat: null, position: 0 },
    savedAt: Date.now(),
  };
}
function snapshot() {
  DCProject.sync(session);
  const value = DCProject.normalize(session);
  value.view.position = position;
  value.view.tool = tool;
  value.view.selection = [...selection];
  return { project: value, assets: new Map(assets) };
}
function beforeChange() {
  history.push(snapshot());
  if (history.length > 45) history.shift();
  future = [];
}
function rebuildCaches() {
  const ch = chart();
  previewChartId = ch.id;
  unitIndex = chartUnitIndex(ch);
  showEngine = isShow()
    ? DCShowPreview.create(DCShow.previewSource(ch), settings().noteSpeed || 8, settings(), unitIndex)
    : null;
  preloadGeneration++;
  preloadedWindow = null;
  chordIds = ch.txtMerge === false ? new Set() : C.chordHighlights(ch.notes);
  scrollCache = C.scrollNodes(ch);
  noteCache = ch.notes.map((n) => ({
    n,
    time: C.beatToTime(ch, n.beat),
    end: n.end === null ? null : C.beatToTime(ch, n.end),
  }));
  for (const n of noteCache) {
    n.scroll = C.scrollIntegral(scrollCache, 0, n.time);
    n.endScroll = n.end === null ? null : C.scrollIntegral(scrollCache, 0, n.end);
  }
  if (showEngine) {
    noteCache = showEngine.events;
    scrollCache = showEngine.nodes;
    previewIndex = showEngine.index;
  } else
    previewIndex = new DCRhythm.PreviewIndex(
      noteCache,
      scrollCache,
      DCPreview.motionRate(settings().noteSpeed),
    );
  refreshGridOnsets();
  updatePreloadStatus();
  drawDirty = true;
}
function changed() {
  Object.assign(chart(), C.validateChart(chart()));
  selection = new Set([...selection].filter((id) => allEntries().some((n) => n.id === id)));
  DCProject.sync(session);
  nativeDirty.add(session.activeSongId);
  rebuildCaches();
  syncUI();
  save();
}
async function restoreSnapshot(value) {
  DCShowEdit.cancel();
  drag = null;
  pause();
  cancelAnalysis();
  const previousRecord = assetRecord(chart().audioName),
    assetChanged =
      assets.size !== value.assets.size || [...assets].some(([k, v]) => value.assets.get(k) !== v);
  session = validateSession(value.project);
  for (const song of session.songs) nativeDirty.add(song.id);
  librarySignature = '';
  assets = value.assets;
  selection = new Set(session.view.selection || []);
  if (assetChanged) {
    await persistAssets();
    if (assetRecord(chart().audioName) !== previousRecord) {
      audioBuffer = null;
      loadedAudioName = '';
      analysis = null;
    }
  }
  position = +session.view.position || 0;
  setTool(session.view.tool || 'tap');
  applyTheme();
  rebuildCaches();
  syncUI();
  await loadChartAssets();
  save();
}
function undo() {
  if (task?.type === 'generation') {
    toast('请先暂停并取消生成，再撤销');
    return;
  }
  if (!history.length) return;
  future.push(snapshot());
  restoreSnapshot(history.pop());
}
function redo() {
  if (task?.type === 'generation') return;
  if (!future.length) return;
  history.push(snapshot());
  restoreSnapshot(future.pop());
}
function fmt(t, ms = false) {
  t = Math.max(0, t);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}${ms ? '.' + String(Math.floor((t % 1) * 1000)).padStart(3, '0') : ''}`;
}
function totalSeconds() {
  if (!session) return 1;
  const last = noteCache.reduce((m, n) => Math.max(m, n.end ?? n.time), 0);
  return Math.max(1, audioBuffer?.duration || 0, last + 0.7);
}
function bpmAt(b) {
  let bpm = chart().bpm;
  for (const t of chart().timings)
    if (t.beat <= b) bpm = t.bpm;
    else break;
  return bpm;
}
function applyTheme() {
  DCWebSettings.theme(settings());
  DCWebSettings.apply();
  $$('.theme-group button').forEach((b) =>
    b.classList.toggle('active', b.dataset.theme === settings().theme),
  );
  const css = getComputedStyle(document.documentElement);
  palette = {};
  for (const n of [
    'grid',
    'laneA',
    'laneB',
    'gridline',
    'strongline',
    'text',
    'muted',
    'accent',
    'note',
    'danger',
  ])
    palette[n] = css.getPropertyValue('--' + n).trim();
  drawDirty = true;
}
function setField(id, value) {
  if (document.activeElement !== $(id)) $(id).value = value;
}
function syncUI() {
  const ch = chart(),
    p = settings();
  $('recReviewBar').hidden = !ch.rec;
  $('recReviewSummary').textContent = ch.rec
    ? 'REC ' +
      (ch.rec.status === 'verified' ? '已校准' : '待审核') +
      ' · ' +
      DCRecCore.unresolved(ch).length +
      ' 个红框待确认'
    : '';
  renderLibrary();
  applyDeviceLayout();
  $('songHeading').textContent = session.song.title;
  $('artistHeading').textContent = session.song.artist;
  setField('title', session.song.title);
  setField('artist', session.song.artist);
  setField('creator', ch.creator);
  setField('chartName', ch.name);
  for (const id of ['level', 'tier', 'bpm', 'offset', 'audioBeat']) setField(id, ch[id]);
  $('chartTotal').textContent = String(session.charts.length).padStart(2, '0');
  $('stageTitle').textContent = session.song.title;
  $('stageLevel').textContent = `${C.LEVELS[ch.tier].name} Lv.${ch.level}`;
  $('stageLevel').style.color = C.LEVELS[ch.tier].color;
  $('waveTitle').textContent = session.song.title;
  $('audioName').textContent = ch.audioName || '导入 / 替换音乐';
  $('effectCount').textContent = `${ch.timings.length} / ${ch.effects.filter((e) => 'scroll' in e).length}`;
  renderBPMList();
  $('noteCount').textContent = ch.notes.filter((n) => !C.isFake(n)).length.toLocaleString();
  $('holdCount').textContent = ch.notes.filter((n) => n.end !== null && !C.isFake(n)).length;
  $('fakeCount').textContent = ch.notes.filter(C.isFake).length;
  $('undoBtn').disabled = !history.length;
  $('redoBtn').disabled = !future.length;
  for (const id of [
    'snap',
    'layout',
    'zoom',
    'rate',
    'noteSpeed',
    'brightness',
    'volume',
    'freqLow',
    'freqHigh',
    'waveGain',
    'sensitivity',
  ])
    setField(id, p[id]);
  for (const id of [
    'follow',
    'useBackground',
    'auto',
    'waveform',
    'frequency',
    'sections',
    'repeats',
    'spectrum',
    'onsets',
  ])
    $(id).checked = !!p[id];
  $('lineHeight').value = p.lineRatio * 100;
  $('lineValue').textContent = Math.round(p.lineRatio * 100) + '%';
  $('zoomValue').textContent = p.zoom + '%';
  $('brightnessValue').textContent = p.brightness + '%';
  $('gainValue').textContent = p.waveGain + ' dB';
  $('sensitivityValue').textContent = p.sensitivity + '%';
  $('metronomeBtn').classList.toggle('active', p.beatSound.enabled);
  $('duration').textContent = fmt(totalSeconds());
  $('totalTime').textContent = '/ ' + fmt(totalSeconds());
  $('stageSkin').textContent = skin?.title || '默认皮肤';
  syncExtraUI();
  const show = isShow();
  $('stageStatus').textContent = show ? 'SHOW · OUTER / INNER / SLIDE' : 'CLASSIC 6K';
  $('noteSpeedValue').textContent = Number(p.noteSpeed).toFixed(1);
  $('showBackgroundLabel').hidden = !show;
  $('showBackground').checked = !!p.showUseBackground;
  $('useBackground').closest('label').hidden = show;
  document.body.classList.toggle('show-editing', show);
  document.querySelector('.workspace-heading .pill').textContent = show ? '秀谱编辑' : '经典六键';
  document.querySelector('#songControls .tiny-tag').textContent = show
    ? 'DANCECUBE · SHOW'
    : 'MALODY · 6 KEY';
  for (const id of ['generateBtn', 'recipesBtn']) $(id).disabled = show;
  $('layout').disabled = show;
  $('showEditorControls').hidden = !show;
  $('slideTool').hidden = !show;
  $('noteProperties').hidden = !show;
  $('separateSlides').checked = !!p.separateSlides;
  $('convertChartBtn').textContent = show ? '降级为经典谱…' : '升级为秀谱…';
  if (!show && tool === 'slide') setTool('tap');
  if (show) {
    const st = ch.showStats;
    $('stageLevel').textContent =
      DCAccountCore.difficulties({
        LevelList: [{ MusicLevNew: ch.showSlot, MusicLevel: ch.showLevelUnknown ? null : ch.level }],
      })[0]?.text || ch.name;
    $('noteCount').textContent = (st.outer + st.inner - st.fake).toLocaleString();
    $('holdCount').textContent = DCShowEdit.entries(ch).filter(
      (n) => n.type !== 'slide' && n.end !== null && n.end > n.beat,
    ).length;
    $('fakeCount').textContent = st.fake;
    $('stageSkin').textContent = (skin?.title || '当前皮肤') + ' · 秀谱 / 官方内圈';
    if (ch.showLevelUnknown) {
      $('level').value = '';
      $('level').placeholder = '官方未提供等级';
    }
  } else $('level').placeholder = '';
  $('totalUnits').textContent = Number(chartUnits(ch)).toLocaleString('zh-CN', {
    useGrouping: true,
    maximumFractionDigits: 0,
  });
  if (String(chartUnits(ch)).length > 15) $('totalUnits').textContent = String(chartUnits(ch));
  $('totalUnits').title =
    '单点 1；假键 0；长条、内圈长条与整根滑条 1 + floor(持续秒数 ÷ 0.2)，滑条再乘堆叠次数';
  $('slideCount').textContent = show
    ? (ch.shownotes || [])
        .filter((n) => n.kind === 'slide')
        .reduce((v, n) => v + DCShow.stackBig(n.stack), 0n)
        .toString()
    : '0';
  const tracks = show
      ? DCShowEdit.columns(p.separateSlides)
      : C.LAYOUTS[p.layout].map((l) => ({ position: String(l + 1), type: 'outer' })),
    left = show ? DCShowEdit.geometry(geometry(), p.separateSlides).left : geometry().left;
  $('laneHead').style.gridTemplateColumns =
    `${left}px repeat(${tracks.length},minmax(0,1fr)) ${geometry().right}px`;
  $('laneHead').innerHTML =
    '<span class="ruler-heading">采音 / 拍数</span>' +
    tracks
      .map(
        (t) =>
          `<span class="${t.type}">${t.position}<small>${show ? (t.type === 'inner' ? '内圈' : t.type === 'slide' ? '滑条' : '外圈') : ['左上', '左中', '左下', '右上', '右中', '右下'][+t.position - 1]}</small></span>`,
      )
      .join('') +
    '<span></span>';
  $('editorCanvas').setAttribute(
    'aria-label',
    show ? '秀谱编辑器，外圈123654，内圈ABCDEF，滑条仅可位于外圈' : '经典六轨编辑器',
  );
  updateSelectionUI();
  updateTransport();
}
function updateSelectionUI() {
  if (ready) save();
  $('selectionCount').textContent = selection.size ? `已选 ${selection.size} 组` : '未选中音符';
  $('copyBtn').disabled = !selection.size;
  $('deleteBtn').disabled = !selection.size;
  $('pasteBtn').disabled = !clipboard.length;
  $('noteProperties').disabled = !isShow() || selection.size !== 1;
}

function updateTransport() {
  if (!session) return;
  const ch = chart(),
    beat = C.timeToBeat(ch, position),
    s = settings(),
    mult = C.scrollAt(ch, position),
    duration = DCPreview.flight(s.noteSpeed);
  $('currentTime').textContent = signedTime(position, true);
  $('beatPos').textContent = beatLabel(beat, true);
  $('currentBpm').textContent = bpmAt(beat) + ' BPM';
  $('effectiveSpeed').textContent =
    `网页流速 ${Number(s.noteSpeed).toFixed(1)} · Effect × ${+mult.toFixed(3)}`;
  $('speedHint').textContent =
    `基准到线 ${duration.toFixed(4)} 秒（2.5 ÷ 流速）；内外圈同时出现、反向等距运动。${s.rate !== 1 ? '当前 ' + s.rate + '× 播放时约 ' + (duration / s.rate).toFixed(4) + ' 秒。' : ''}变速按 Effect 分段积分。`;
}

function geometry() {
  const r = $('editorCanvas').getBoundingClientRect(),
    left = isShow()
      ? Math.min(80, r.width * 0.18)
      : r.width < 360
        ? 78
        : deviceKind() === 'phone'
          ? 76
          : r.width < 300
            ? 55
            : 100,
    right = isShow() ? 12 : deviceKind() === 'phone' ? 12 : r.width < 300 ? 12 : 15;
  return {
    w: r.width,
    h: r.height,
    left,
    right,
    lw: (r.width - left - right) / 6,
    px: (112 * settings().zoom) / 100,
  };
}
function fitLiveStage() {
  const surface = $('liveSurface');
  if (!surface || document.fullscreenElement === $('stage')) return;
  const r = surface.getBoundingClientRect(),
    width = Math.max(1, Math.min(r.width, (Math.max(1, (r.height || r.width) - 56) * 828) / 808)),
    height = (width * 808) / 828 + 56;
  if (r.width > 0) {
    $('stage').style.setProperty('--live-width', width + 'px');
    $('stage').style.setProperty('--live-height', height + 'px');
  }
}
if (typeof ResizeObserver !== 'undefined')
  new ResizeObserver(() => {
    fitLiveStage();
    drawDirty = true;
  }).observe($('liveSurface'));
function setupCanvas(el) {
  const r = el.getBoundingClientRect(),
    dpr = Math.min(2, devicePixelRatio || 1),
    w = Math.max(1, r.width),
    h = Math.max(1, r.height);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const c = el.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, w, h };
}
function viewBottom() {
  if (session.view.bottomBeat == null) {
    const g = geometry();
    session.view.bottomBeat = C.timeToBeat(chart(), position) - (g.h - g.h * settings().lineRatio) / g.px;
  }
  return session.view.bottomBeat;
}
function noteY(beat, g) {
  return g.h - (beat - viewBottom()) * g.px;
}
function screenBeat(y, g) {
  return viewBottom() + (g.h - y) / g.px;
}
function minBottom() {
  const g = geometry();
  return -16 - (g.h - g.h * settings().lineRatio) / g.px;
}
function scrollValue() {
  return C.clamp(((viewBottom() - minBottom()) / (maxBottom() - minBottom())) * 1000, 0, 1000);
}
function maxBottom() {
  return Math.max(4, chart().beats, C.timeToBeat(chart(), totalSeconds()) + 8);
}
function bandAmplitude(f) {
  if (!f || !analysis) return 0;
  const s = settings(),
    lo = Math.min(s.freqLow, s.freqHigh),
    hi = Math.max(s.freqLow, s.freqHigh);
  let total = 0;
  for (let i = 0; i < f.bands.length; i++)
    if (analysis.bandCenters[i] >= lo && analysis.bandCenters[i] <= hi) total += f.bands[i] ** 2;
  return Math.sqrt(total);
}
function drawAnalysis(c, g) {
  const p = settings(),
    ch = chart(),
    bottom = viewBottom(),
    h = g.h,
    last = screenBeat(0, g);
  c.save();
  if (analysis && (p.waveform || p.frequency)) {
    const width = g.left > 60 ? 48 : 23,
      center = width / 2 + 3,
      gain = 10 ** (p.waveGain / 20);
    for (let y = 1; y < h; y += 2) {
      const t = C.beatToTime(ch, screenBeat(y, g));
      if (t < 0 || t > analysis.duration) continue;
      const f = analysis.frames[Math.floor(t / analysis.hop)];
      if (!f) continue;
      let amp = p.frequency ? bandAmplitude(f) * 4 : f.rms * 2.8;
      amp = C.clamp(amp * gain, 0, 1);
      const a = (amp * width) / 2;
      c.fillStyle = p.frequency ? '#a181c5' : '#84b8c9';
      c.globalAlpha = 0.75;
      c.fillRect(center - a, y, Math.max(0.6, a * 2), 1.4);
      if (p.waveform && p.frequency) {
        c.fillStyle = '#8cc6bf';
        c.globalAlpha = 0.6;
        const b = (C.clamp(f.rms * gain * 2.8, 0, 1) * width) / 2;
        c.fillRect(center - b, y + 1, Math.max(0.5, b * 2), 0.6);
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = palette.muted;
    c.font = '6px sans-serif';
    c.textAlign = 'center';
    c.fillText('dB / Hz', center, h - 7);
  }
  if (analysis) {
    const visibleStart = C.beatToTime(ch, Math.max(-16, bottom)),
      visibleEnd = C.beatToTime(ch, last);
    if (p.sections || p.repeats)
      for (const s of analysis.sections) {
        if (s.end < visibleStart || s.start > visibleEnd) continue;
        const sy = noteY(C.timeToBeat(ch, s.start), g),
          ey = noteY(C.timeToBeat(ch, s.end), g);
        c.globalAlpha = 0.2;
        c.fillStyle = s.color;
        c.fillRect(g.left - 3, ey, 3, sy - ey);
        c.globalAlpha = 1;
        if (p.repeats && s.repeat) {
          c.fillStyle = '#d2b671';
          c.font = '8px sans-serif';
          c.textAlign = 'left';
          c.fillText(s.repeat, 3, sy - 3);
        }
      }
    if (p.onsets) {
      const threshold = 0.88 - p.sensitivity * 0.007;
      for (const o of analysis.gridOnsets || []) {
        if (o.time < visibleStart || o.time > visibleEnd || o.strength < threshold) continue;
        const y = noteY(C.timeToBeat(ch, o.time), g);
        DCSettings.stroke(c, p, 'onset', 2, y, g.left - 30, y, 0.4 + o.strength * 0.6);
        if (o.strength > 0.5) {
          c.font = '7px monospace';
          c.fillStyle = '#e3c689';
          c.textAlign = 'left';
          c.fillText(o.label, 2, y - 2);
        }
      }
      c.globalAlpha = 1;
    }
  }
  c.restore();
}
function drawPreroll(c, g) {
  const top = C.clamp(noteY(0, g), 0, g.h),
    end = C.clamp(noteY(-16, g), 0, g.h);
  if (end <= top) return;
  c.save();
  c.fillStyle = 'rgba(128,128,128,.2)';
  c.fillRect(0, top, g.w, end - top);
  c.fillStyle = palette.muted;
  c.font = '9px sans-serif';
  c.textAlign = 'center';
  if (end - top > 28) c.fillText('预卷 · 禁止写入音符', g.left + (g.w - g.left - g.right) / 2, top + 18);
  c.restore();
}
function drawEditor() {
  if (!ready) return;
  if (isShow()) {
    drawShowEditor();
    return;
  }
  const { c, w, h } = setupCanvas($('editorCanvas')),
    g = geometry(),
    p = settings(),
    ch = chart(),
    order = C.LAYOUTS[p.layout],
    bottom = viewBottom();
  c.clearRect(0, 0, w, h);
  c.fillStyle = palette.grid;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) {
    c.fillStyle = i % 2 ? palette.laneB : palette.laneA;
    c.fillRect(g.left + i * g.lw, 0, g.lw, h);
    DCSettings.stroke(c, p, 'lane', g.left + i * g.lw, 0, g.left + i * g.lw, h);
  }
  DCSettings.stroke(c, p, 'lane', w - g.right, 0, w - g.right, h);
  DCSettings.stroke(c, p, 'center', g.left + g.lw * 3, 0, g.left + g.lw * 3, h);
  let step = 1 / p.snap;
  while (g.px * step < 6) step *= 2;
  const first = Math.ceil(Math.max(-16, bottom) / step) * step,
    last = screenBeat(0, g);
  c.font = p.rulerSize + 'px ui-monospace,monospace';
  c.textAlign = 'right';
  for (let beat = first; beat <= last + 0.00001; beat += step) {
    const y = noteY(beat, g),
      bar = Math.abs(beat / 4 - Math.round(beat / 4)) < 1e-5,
      whole = Math.abs(beat - Math.round(beat)) < 1e-5;
    DCSettings.stroke(c, p, DCSettings.keyForBeat(beat), g.left, y, w - g.right, y);
    if (p.rulerMode === 'bar' ? bar : whole) {
      c.fillStyle = p.rulerColor;
      c.fillText(
        p.rulerMode === 'bar'
          ? String(Math.floor(beat / 4) + 1).padStart(3, '0')
          : p.beatFormat === 'decimal'
            ? beat.toFixed(0)
            : '[' + C.beatParts(beat).join(',') + ']',
        g.left - 6,
        y - 4,
      );
    }
  }
  drawAnalysis(c, g);
  for (const t of ch.timings) {
    const y = noteY(t.beat, g);
    if (y < 0 || y > h) continue;
    DCSettings.stroke(c, p, 'bpm', g.left, y, w - g.right, y);
    c.fillStyle = DCSettings.line(p, 'bpm').color;
    c.textAlign = 'left';
    c.font = '8px sans-serif';
    c.fillText(t.bpm + ' BPM', g.left + 3, y - 3);
  }
  for (const e of ch.effects) {
    if (!('scroll' in e)) continue;
    const y = noteY(C.beatValue(e.beat), g);
    if (y < 0 || y > h) continue;
    DCSettings.stroke(c, p, 'effect', g.left, y, w - g.right, y);
    c.fillStyle = DCSettings.line(p, 'effect').color;
    c.textAlign = 'right';
    c.font = '8px sans-serif';
    c.fillText('×' + e.scroll, w - g.right - 4, y - 3);
  }
  function drawNote(n, ghost = false) {
    const col = order.indexOf(n.lane),
      x = g.left + (col + 0.5) * g.lw,
      y = noteY(n.beat, g),
      ey = n.end === null ? y : noteY(n.end, g),
      sz = Math.min(36, g.lw * 0.72);
    if ((y < -sz && ey < -sz) || (y > h + sz && ey > h + sz)) return;
    c.save();
    if (ghost) c.globalAlpha = 0.5;
    if (n.end !== null && !C.isFake(n)) {
      skin?.drawHold(c, skin.config('note-' + (n.lane + 1)).tex2 || 'changtiao.png', x, y, x, ey, sz * 0.82);
      skin?.draw(c, skin.config('note-' + (n.lane + 1)).tex3 || 'guangbiaoc.png', x, ey, sz * 0.8, sz * 0.8);
    }
    const cfg = skin?.config('note-' + (n.lane + 1)) || {},
      tex = chordIds.has(n.id) ? cfg.tex4 || 'guangbiaob.png' : cfg.tex || 'guangbiaoa.png';
    if (!skin?.draw(c, tex, x, y, sz, sz)) {
      c.fillStyle = palette.note;
      c.beginPath();
      c.arc(x, y, sz * 0.35, 0, Math.PI * 2);
      c.fill();
    }
    if (n.rec && n.rec.confidence < 60 && !n.rec.reviewed) {
      c.strokeStyle = '#ff4c66';
      c.lineWidth = 2;
      c.strokeRect(x - sz / 2 - 4, Math.min(y, ey) - sz / 2 - 4, sz + 8, Math.abs(y - ey) + sz + 8);
      c.fillStyle = '#ff8e9f';
      c.font = 'bold 9px monospace';
      c.fillText(Math.round(n.rec.confidence), x + sz / 2 + 4, y - 5);
    }
    if (C.isFake(n)) {
      c.fillStyle = '#f5c98c';
      c.font = 'bold 8px monospace';
      c.textAlign = 'center';
      c.fillText('F', x, y + sz * 0.65);
    }
    if (selection.has(n.id)) {
      c.strokeStyle = palette.accent;
      c.lineWidth = 1.5;
      c.setLineDash([3, 2]);
      c.strokeRect(x - sz / 2 - 3, Math.min(y, ey) - sz / 2 - 3, sz + 6, Math.abs(y - ey) + sz + 6);
      c.setLineDash([]);
    }
    c.restore();
  }
  for (const n of ch.notes) drawNote(n);
  if (drag?.type === 'move' && drag.result?.ok)
    for (const n of drag.result.notes) if (drag.result.ids.includes(n.id)) drawNote(n, true);
  if (drag?.type === 'hold') {
    const a = drag.start,
      b = drag.current || a,
      x = g.left + (a.column + 0.5) * g.lw,
      y1 = noteY(a.beat, g),
      y2 = noteY(b.beat, g);
    c.strokeStyle = palette.accent;
    c.setLineDash([4, 3]);
    c.strokeRect(x - g.lw * 0.25, Math.min(y1, y2), g.lw * 0.5, Math.max(4, Math.abs(y2 - y1)));
    c.setLineDash([]);
  }
  if (drag?.type === 'box') {
    const a = drag.start,
      b = drag.current;
    c.fillStyle = '#a98be72a';
    c.strokeStyle = palette.accent;
    c.lineWidth = 1;
    c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  drawPreroll(c, g);
  const py = noteY(C.timeToBeat(ch, position), g);
  if (py >= 0 && py <= h) {
    DCSettings.stroke(c, p, 'preview', g.left - 21, py, w - g.right, py);
    c.fillStyle = DCSettings.line(p, 'preview').color;
    c.beginPath();
    c.moveTo(g.left - 19, py - 6);
    c.lineTo(g.left - 7, py);
    c.lineTo(g.left - 19, py + 6);
    c.closePath();
    c.fill();
    c.font = '7px ui-monospace,monospace';
    c.textAlign = 'right';
    c.fillText('预览', g.left - 23, py - 5);
  }
  $('viewScroll').value = scrollValue();
  drawDirty = false;
}
function drawShowEditor() {
  const { c } = setupCanvas($('editorCanvas'));
  DCShowEdit.draw(c, geometry(), showHooks);
  $('viewScroll').value = scrollValue();
  drawDirty = false;
}
function drawPreview() {
  if (!ready) return;
  const { c, w, h } = setupCanvas($('previewCanvas')),
    s = settings(),
    p = DCPreview.scene(w, h);
  c.clearRect(0, 0, w, h);
  c.save();
  c.beginPath();
  c.rect(p.x, p.y, p.w, p.h);
  c.clip();
  c.fillStyle = '#050308';
  c.fillRect(p.x, p.y, p.w, p.h);
  if (backgroundImage && (showEngine ? s.showUseBackground : s.useBackground)) {
    const scale = Math.max(p.w / backgroundImage.width, p.h / backgroundImage.height);
    c.drawImage(
      backgroundImage,
      p.x + (p.w - backgroundImage.width * scale) / 2,
      p.y + (p.h - backgroundImage.height * scale) / 2,
      backgroundImage.width * scale,
      backgroundImage.height * scale,
    );
    c.fillStyle = `rgba(0,0,0,${1 - s.brightness / 100})`;
    c.fillRect(p.x, p.y, p.w, p.h);
  }
  if (showEngine)
    DCShowPreview.draw(c, w, h, showEngine, position, {
      skin,
      playing,
      hitFx: s.hitFx,
      auto: s.auto,
      prefs: s,
      labels: false,
    });
  else drawClassicPreview(c, w, h, s);
  c.restore();
  drawSpectrum();
}
function drawClassicPreview(c, w, h, s) {
  const visual = DCPreview.layout(w, h, skin, s),
    { scale, cx, cy, points, starts } = visual;
  DCPreview.drawFrame(c, skin, visual);
  const scrollNow = C.scrollIntegral(scrollCache, 0, position),
    summary = previewIndex.summary(position),
    recent = summary.recent;
  let combo = unitIndex.at(position);
  for (const item of previewIndex.query(position)) {
    const hold = item.end !== null && !C.isFake(item.n);
    if (position >= (hold ? item.end : item.time) - 1e-9) continue;
    DCPreview.drawClassicNote(c, skin, visual, item, {
      time: position,
      scrollNow,
      speed: s.noteSpeed,
      multi: chordIds.has(item.n.id),
      prefs: s,
    });
  }
  for (let lane = 0; lane < 6; lane++)
    DCPreview.drawEffects(
      c,
      skin,
      visual,
      DCPreview.effectDescriptor(skin, visual, String(lane + 1)),
      recent[lane],
      position,
      { auto: s.auto, hitFx: s.hitFx, playing },
    );
  DCPreview.drawCombo(c, skin, visual, combo, { auto: s.auto, comboPosition: s.comboPosition });
}
function drawSpectrum() {
  const { c, w, h } = setupCanvas($('spectrumCanvas'));
  c.clearRect(0, 0, w, h);
  if (!settings().spectrum || !analyser || !audioBuffer) return;
  const bins = new Uint8Array(analyser.frequencyBinCount);
  if (playing) analyser.getByteFrequencyData(bins);
  else if (analysis && position >= 0) {
    const f =
      analysis.frames[Math.max(0, Math.min(analysis.frames.length - 1, Math.floor(position / analysis.hop)))];
    if (f)
      for (let i = 0; i < bins.length; i++)
        bins[i] =
          C.clamp(
            ((20 * Math.log10(f.bands[Math.floor((i / bins.length) * f.bands.length)] + 1e-6) + 75) / 75) *
              255,
            0,
            255,
          ) * 0.32;
  }
  c.save();
  c.globalAlpha = 0.65;
  for (const [i, b] of DCPreview.spectrumBars(w, h, bins).entries()) {
    c.fillStyle = i % 2 ? '#aa86e8' : '#8dd6e5';
    c.fillRect(b.left, b.y, b.width, b.height);
    c.fillRect(b.right, b.y, b.width, b.height);
  }
  c.restore();
}
function getAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioContext.createGain();
    masterGain.gain.value = (session?.settings.volume ?? 65) / 100;
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    analyser.connect(masterGain);
    masterGain.connect(audioContext.destination);
  }
  return audioContext;
}
function stopSource() {
  if (source) {
    try {
      source.stop();
    } catch (e) {}
    source.disconnect();
    source = null;
  }
}
function pause() {
  playGeneration++;
  playPreparing = false;
  if (playing)
    position = Math.min(
      totalSeconds(),
      startPosition + Math.max(0, audioContext.currentTime - startClock) * settings().rate,
    );
  playing = false;
  stopSource();
  beatPlayer.stop();
  $('playBtn').textContent = '▶';
  $('playBtn').setAttribute('aria-label', '播放');
  drawDirty = true;
  if (ready) {
    updateTransport();
    save();
  }
}
async function play() {
  if (!ready) return;
  if (task?.type === 'generation') {
    toast('生成期间可直接观察音符，完成或暂停取消后试听');
    return;
  }
  if (playing || playPreparing) {
    pause();
    return;
  }
  const request = ++playGeneration;
  playPreparing = true;
  try {
    const ctx = getAudio();
    await ctx.resume();
    if (request !== playGeneration) return;
    if (isShow()) await DCHoldEffects.prepare(skin?.webConfig);
    if (request !== playGeneration) return;
    await preparePreview();
    if (request !== playGeneration) return;
    if (position >= totalSeconds() - 0.03) position = minTime();
    stopSource();
    const p = settings().beatSound;
    let click = null;
    if (p.enabled)
      try {
        click = await beatPlayer.prepare(p);
      } catch (error) {
        if (request === playGeneration && !beatSoundWarning) {
          toast('节拍音暂不可用：' + error.message);
          beatSoundWarning = true;
        }
      }
    if (request !== playGeneration) return;
    const epoch = ctx.currentTime + Math.max(0.04, click ? DCBeatSound.delay(p) / 1000 + 0.04 : 0);
    if (audioBuffer && position < audioBuffer.duration) {
      source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = settings().rate;
      source.connect(analyser);
      source.start(epoch + Math.max(0, -position) / settings().rate, Math.max(0, position));
    } else if (!audioBuffer) toast('当前没有音乐，正在无声预览');
    startClock = epoch;
    startPosition = position;
    playing = true;
    if (click) beatPlayer.start(chart(), p, { epoch, position, rate: settings().rate, buffer: click });
    $('playBtn').textContent = 'Ⅱ';
    $('playBtn').setAttribute('aria-label', '暂停');
  } catch (e) {
    if (request === playGeneration) {
      stopSource();
      beatPlayer.stop();
      playing = false;
      toast('音频播放失败：' + e.message);
    }
  } finally {
    if (request === playGeneration) playPreparing = false;
  }
}

function seek(time, scroll = false) {
  const was = playing;
  pause();
  position = C.clamp(time, minTime(), totalSeconds());
  if (scroll) {
    const g = geometry();
    session.view.bottomBeat = C.timeToBeat(chart(), position) - (g.h - g.h * settings().lineRatio) / g.px;
  }
  updateTransport();
  drawDirty = true;
  save();
  if (was) play();
}
async function restart() {
  pause();
  seek(minTime(), true);
  await play();
}

async function loadChartAssets() {
  if (isShow())
    DCShowPreview.loadSprites().then((result) => {
      drawDirty = true;
      if (isShow())
        $('stageSkin').textContent =
          result.loaded === result.total
            ? (skin?.title || '当前皮肤') + ' · 秀谱 / 官方内圈'
            : (skin?.title || '当前皮肤') +
              ' · 官方内圈素材 ' +
              result.loaded +
              '/' +
              result.total +
              '，请检查本地资源是否完整';
    });
  const ch = chart(),
    version = ch.id,
    record = assetRecord(ch.audioName, ch),
    audioKey = activeSong().assetPrefix + ch.audioName;
  if (loadedAudioName !== audioKey || !audioBuffer) {
    audioBuffer = null;
    loadedAudioName = audioKey;
    analysis = null;
    if (record) {
      try {
        const buffer = await getAudio().decodeAudioData(record.data.slice().buffer);
        if (chart().id !== version) return;
        audioBuffer = buffer;
      } catch (e) {
        toast('音乐无法解码，可重新导入 MP3 / WAV / OGG');
      }
    }
  }
  const bg = assetRecord(ch.backgroundName, ch);
  backgroundImage = null;
  if (bg)
    try {
      backgroundImage = await createImageBitmap(new Blob([bg.data]));
    } catch (e) {}
  if (chart().id !== version) return;
  if (coverObjectURL) {
    URL.revokeObjectURL(coverObjectURL);
    coverObjectURL = null;
  }
  if (backgroundImage) {
    const url = URL.createObjectURL(new Blob([bg.data], { type: bg.mime || 'image/jpeg' }));
    coverObjectURL = url;
    $('songCover').style.backgroundImage = `url("${url}")`;
    $('songCover').textContent = '';
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } else {
    $('songCover').style.backgroundImage = '';
    $('songCover').textContent = 'DC';
  }
  position = C.clamp(position, minTime(), totalSeconds());
  syncUI();
  if (audioBuffer) {
    const id = ch.audioName + ':' + C.crc32(record.data) + ':' + ch.bpm;
    analysisCacheId = id;
    try {
      const cached = await dbGet('analysis:' + id);
      if (cached?.version === 3) {
        if (chart().id !== version) return;
        analysis = cached;
        refreshGridOnsets();
        showAnalysisState();
        drawDirty = true;
        drawTimeline();
        return;
      }
    } catch (e) {}
    if (!analysisPromise) runAnalysis(false).catch(() => {});
  } else showAnalysisState();
}
async function switchChart(id) {
  DCShowEdit.cancel();
  if (id === session.activeChartId) return;
  if (deletionBusy) return;
  if (task?.type === 'generation' || task?.type === 'timing') {
    toast('请先完成或取消当前任务');
    return;
  }
  pause();
  cancelAnalysis();
  session.activeChartId = id;
  selection.clear();
  rebuildCaches();
  await loadChartAssets();
  syncUI();
  save();
  drawDirty = true;
}
function showAnalysisState() {
  if (analysis) {
    $('analysisBadge').textContent = '分析完成';
    $('analysisStatus').innerHTML =
      `<i></i><span>${analysis.gridOnsets?.length || 0} 个网格采音候选 · ${analysis.sections.length} 段 · 频谱上限 ${Math.round(analysis.sampleRate / 2)} Hz</span>`;
  } else {
    $('analysisBadge').textContent = audioBuffer ? '待分析' : '无音频';
    $('analysisStatus').innerHTML =
      '<i></i><span>' + (audioBuffer ? '正在准备音频分析' : '导入音乐以启用采音辅助') + '</span>';
  }
}
function gridPoint(e) {
  const r = $('editorCanvas').getBoundingClientRect(),
    g = geometry(),
    x = e.clientX - r.left,
    y = e.clientY - r.top,
    column = Math.floor((x - g.left) / g.lw);
  const rawBeat = screenBeat(y, g);
  return {
    x,
    y,
    column,
    rawBeat,
    lane: C.LAYOUTS[settings().layout][column],
    beat: Math.max(-16, Math.round(rawBeat * settings().snap) / settings().snap),
    g,
  };
}
function hitNote(p) {
  if (p.lane == null) return null;
  const tolerance = Math.max(6 / p.g.px, 0.035);
  return chart()
    .notes.slice()
    .reverse()
    .find(
      (n) =>
        n.lane === p.lane &&
        (Math.abs(n.beat - screenBeat(p.y, p.g)) < tolerance ||
          (n.end !== null && screenBeat(p.y, p.g) >= n.beat && screenBeat(p.y, p.g) <= n.end)),
    );
}
function setTool(t) {
  tool = t;
  $$('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $('editorCanvas').style.cursor = t === 'select' ? 'crosshair' : t === 'erase' ? 'cell' : 'default';
}
function addNote(lane, beat, end = null) {
  if (!editableChart()) return;
  if (lane == null) return;
  if (beat < 0 || (end !== null && end < beat)) {
    toast('预卷区域不能插入音符');
    return;
  }
  const next = { id: C.uid(), lane, beat, end };
  if (chart().notes.some((n) => C.overlaps(n, next))) {
    toast('此位置与已有音符或长按重叠');
    return;
  }
  beforeChange();
  chart().notes.push(next);
  chart().notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
  chart().beats = Math.max(chart().beats, (end ?? beat) + 8);
  changed();
}
function deleteNotes(ids = selection) {
  if (!editableChart()) return;
  if (!ids.size) return;
  if (isShow()) {
    DCShowEdit.commit(showHooks, DCShowEdit.remove(chart(), ids), []);
    return;
  }
  beforeChange();
  chart().notes = chart().notes.filter((n) => !ids.has(n.id));
  selection.clear();
  changed();
}
function applyTransform(options) {
  if (!editableChart()) return false;
  if (isShow()) {
    try {
      DCShowEdit.commit(showHooks, DCShowEdit.transform(chart(), selection, options));
      return true;
    } catch (err) {
      toast(err.message);
      return false;
    }
  }
  const result = C.transformNotes(chart().notes, selection, {
    layout: C.LAYOUTS[settings().layout],
    ...options,
  });
  if (!result.ok) {
    toast(result.reason);
    return false;
  }
  beforeChange();
  chart().notes = result.notes;
  selection = new Set(result.ids);
  changed();
  return true;
}
$('editorCanvas').addEventListener('pointerdown', (e) => {
  if (!ready || e.button !== 0) return;
  if (task?.type === 'generation') {
    toast('生成进行中，请先暂停并取消后修改');
    return;
  }
  pause();
  const p = gridPoint(e);
  if (panMode) {
    drag = { type: 'pan', start: p, bottom: viewBottom() };
    $('editorCanvas').setPointerCapture(e.pointerId);
    return;
  }
  const lineY = noteY(C.timeToBeat(chart(), position), p.g);
  $('editorCanvas').setPointerCapture(e.pointerId);
  if (p.x < p.g.left) {
    if (Math.abs(p.y - lineY) < 13) {
      drag = { type: 'line', start: p };
    } else {
      seek(C.beatToTime(chart(), p.beat), false);
      settings().lineRatio = C.clamp(p.y / p.g.h, 0.05, 0.95);
      syncUI();
    }
    return;
  }
  if (isShow()) {
    DCShowEdit.down(e, showHooks);
    return;
  }
  if (p.lane == null) return;
  if (p.rawBeat < 0 && tool !== 'select') {
    toast('预卷区域不能插入音符');
    return;
  }
  const hit = hitNote(p);
  if (tool === 'select') {
    if (hit) {
      if (e.shiftKey) {
        selection.has(hit.id) ? selection.delete(hit.id) : selection.add(hit.id);
      } else if (!selection.has(hit.id)) selection = new Set([hit.id]);
      drag = { type: 'move', start: p, deltaBeat: 0, deltaColumn: 0, result: null };
    } else {
      drag = { type: 'box', start: p, current: p, base: e.shiftKey ? new Set(selection) : new Set() };
      if (!e.shiftKey) selection.clear();
    }
    updateSelectionUI();
    drawDirty = true;
  } else if (tool === 'fake') {
    addNote(p.lane, p.beat, p.beat);
  } else if (tool === 'hold') {
    drag = { type: 'hold', start: p, current: p };
    drawDirty = true;
  } else if (tool === 'erase') {
    drag = { type: 'erase', hasChanged: false };
    if (hit) {
      beforeChange();
      drag.hasChanged = true;
      chart().notes = chart().notes.filter((n) => n !== hit);
      changed();
    }
  } else if (hit) deleteNotes(new Set([hit.id]));
  else addNote(p.lane, p.beat);
});
$('editorCanvas').addEventListener('pointermove', (e) => {
  if (!ready) return;
  const p = gridPoint(e);
  if (p.lane != null)
    $('hoverPos').textContent =
      `键 ${p.lane + 1} · ${beatLabel(p.beat)} 拍 · ${signedTime(C.beatToTime(chart(), p.beat), true)}`;
  if (isShow() && !drag) {
    DCShowEdit.move(e, showHooks);
    return;
  }
  if (!drag) return;
  if (drag.type === 'pan') {
    session.view.bottomBeat = C.clamp(drag.bottom + (p.y - drag.start.y) / p.g.px, minBottom(), maxBottom());
    drawDirty = true;
    return;
  }
  if (drag.type === 'line') {
    const time = C.beatToTime(chart(), Math.max(-16, screenBeat(p.y, p.g)));
    position = C.clamp(time, minTime(), totalSeconds());
    settings().lineRatio = C.clamp(p.y / p.g.h, 0.05, 0.95);
    $('lineHeight').value = settings().lineRatio * 100;
    $('lineValue').textContent = Math.round(settings().lineRatio * 100) + '%';
    updateTransport();
  } else if (drag.type === 'box' || drag.type === 'hold') drag.current = p;
  else if (drag.type === 'move') {
    drag.deltaBeat = Math.round(((drag.start.y - p.y) / p.g.px) * settings().snap) / settings().snap;
    drag.deltaColumn = Math.round((p.x - drag.start.x) / p.g.lw);
    drag.result = C.transformNotes(chart().notes, selection, {
      deltaBeat: drag.deltaBeat,
      deltaColumn: drag.deltaColumn,
      layout: C.LAYOUTS[settings().layout],
    });
  } else if (drag.type === 'erase' && p.rawBeat >= 0) {
    const hit = hitNote(p);
    if (hit) {
      if (!drag.hasChanged) {
        beforeChange();
        drag.hasChanged = true;
      }
      chart().notes = chart().notes.filter((n) => n !== hit);
      changed();
    }
  }
  drawDirty = true;
});
function finishDrag(e) {
  if (isShow() && !drag) {
    DCShowEdit.up(e, showHooks);
    return;
  }
  if (!drag) return;
  const d = drag;
  drag = null;
  const p = e ? gridPoint(e) : null;
  if (d.type === 'line') save();
  else if (d.type === 'hold' && p) {
    if (d.start.rawBeat < 0 || p.rawBeat < 0) {
      toast('预卷区域不能插入音符');
      drawDirty = true;
      return;
    }
    const start = Math.min(d.start.beat, p.beat),
      end = Math.max(d.start.beat, p.beat);
    addNote(d.start.lane, start, end > start ? end : start + 1 / settings().snap);
  } else if (d.type === 'move' && d.result && (d.deltaBeat || d.deltaColumn)) {
    if (d.result.ok) {
      beforeChange();
      chart().notes = d.result.notes;
      selection = new Set(d.result.ids);
      changed();
    } else toast(d.result.reason);
  } else if (d.type === 'box') {
    const a = d.start,
      b = d.current,
      x1 = Math.min(a.x, b.x),
      x2 = Math.max(a.x, b.x),
      y1 = Math.min(a.y, b.y),
      y2 = Math.max(a.y, b.y),
      order = C.LAYOUTS[settings().layout];
    selection = new Set(d.base);
    for (const n of chart().notes) {
      const x = a.g.left + (order.indexOf(n.lane) + 0.5) * a.g.lw,
        y = noteY(n.beat, a.g),
        ey = n.end === null ? y : noteY(n.end, a.g);
      if (x >= x1 && x <= x2 && Math.max(y, ey) >= y1 && Math.min(y, ey) <= y2) selection.add(n.id);
    }
    updateSelectionUI();
  }
  drawDirty = true;
}
$('editorCanvas').addEventListener('pointerup', finishDrag);
$('editorCanvas').addEventListener('pointercancel', () => {
  DCShowEdit.cancel();
  drag = null;
  drawDirty = true;
});
$('editorCanvas').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (task?.type === 'generation') return;
  if (gridPoint(e).rawBeat < 0) return;
  if (isShow()) {
    const n = DCShowEdit.hit(DCShowEdit.point(e, showHooks), showHooks);
    if (n) DCShowEdit.commit(showHooks, DCShowEdit.remove(chart(), new Set([n.id]), { one: true }));
    return;
  }
  const n = hitNote(gridPoint(e));
  if (n) deleteNotes(new Set([n.id]));
});
$('gridWrap').addEventListener(
  'wheel',
  (e) => {
    if (!ready) return;
    e.preventDefault();
    session.view.bottomBeat = C.clamp(
      viewBottom() + (e.deltaY / geometry().px) * 0.65 * (settings().wheelDirection === 'natural' ? 1 : -1),
      minBottom(),
      maxBottom(),
    );
    drawDirty = true;
    save();
  },
  { passive: false },
);
$('viewScroll').oninput = (e) => {
  session.view.bottomBeat = minBottom() + (+e.target.value / 1000) * (maxBottom() - minBottom());
  drawDirty = true;
  save();
};
function copySelection() {
  if (!editableChart()) return;
  clipboard = isShow()
    ? DCShowEdit.copy(chart(), selection)
    : C.clone(chart().notes.filter((n) => selection.has(n.id)));
  updateSelectionUI();
  if (clipboard.length) toast(`已复制 ${clipboard.length} 个音符，在目标拍定位后粘贴`);
}
function pasteSelection() {
  if (!editableChart()) return;
  if (!clipboard.length) return;
  if (C.timeToBeat(chart(), position) < 0) {
    toast('预卷区域不能粘贴音符');
    return;
  }
  if (isShow()) {
    try {
      const result = DCShowEdit.paste(
        chart(),
        clipboard,
        Math.max(0, Math.round(C.timeToBeat(chart(), position) * settings().snap) / settings().snap),
      );
      DCShowEdit.commit(showHooks, result.chart, result.ids);
    } catch (err) {
      toast(err.message);
    }
    return;
  }
  if (clipboard.some((n) => n.showKind && n.showKind !== 'outer')) {
    toast('请先升级为秀谱，再粘贴内圈或滑条');
    return;
  }
  clipboard = clipboard.map((n) => (n.showKind ? n.data : n));
  const beat = Math.max(0, Math.round(C.timeToBeat(chart(), position) * settings().snap) / settings().snap),
    first = Math.min(...clipboard.map((n) => n.beat)),
    items = clipboard.map((n) => ({
      ...C.clone(n),
      id: C.uid(),
      beat: beat + n.beat - first,
      end: n.end === null ? null : beat + n.end - first,
    }));
  if (items.some((n) => chart().notes.some((b) => C.overlaps(n, b)))) {
    toast('粘贴目标有重叠，请调整预览线后重试');
    return;
  }
  beforeChange();
  chart().notes.push(...items);
  chart().notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
  chart().beats = Math.max(chart().beats, ...items.map((n) => (n.end ?? n.beat) + 8));
  selection = new Set(items.map((n) => n.id));
  changed();
  toast('局部谱面已粘贴');
}
function beginTask(type, title) {
  task = { type, paused: false, cancelled: false };
  $('taskPanel').hidden = false;
  $('taskTitle').textContent = title;
  $('taskPause').hidden = false;
  $('taskCancel').hidden = false;
  $('taskDismiss').hidden = true;
  $('taskPause').textContent = '暂停';
  setProgress(0, '准备中…');
  return task;
}
function setProgress(value, detail) {
  $('taskProgress').value = value;
  $('taskPercent').textContent = Math.round(value) + '%';
  if (detail) $('taskDetail').textContent = detail;
}
function completeTask(detail, percent = 100) {
  setProgress(percent, detail);
  $('taskPause').hidden = true;
  $('taskCancel').hidden = true;
  $('taskDismiss').hidden = false;
  task = null;
}
let rejectAnalysis = null;
function cancelAnalysis() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (rejectAnalysis) {
    rejectAnalysis(Error('已取消音频分析'));
    rejectAnalysis = null;
  }
  analysisPromise = null;
  if (task?.type === 'analysis' || task?.type === 'timing') {
    completeTask('分析已取消；可点击“重新分析音频”继续', 0);
    $('analysisBadge').textContent = '已取消';
  }
}
async function runAnalysis(force = false) {
  if (!audioBuffer) throw Error('请先导入可播放的音频');
  if (analysis && !force) return analysis;
  if (analysisPromise && !force) return analysisPromise;
  if (task?.type === 'generation' || task?.type === 'timing') throw Error('请先完成或取消当前任务');
  if (force) cancelAnalysis();
  const ch = chart(),
    record = assetRecord(ch.audioName, ch),
    key = ch.audioName + ':' + C.crc32(record.data) + ':' + ch.bpm;
  analysisCacheId = key;
  const capturedName = ch.audioName,
    capturedRevision = libraryRevision;
  beginTask('analysis', '⌁ 音频频谱与段落分析');
  $('analysisBadge').textContent = '正在分析';
  const buffer = audioBuffer,
    sr = Math.min(44100, buffer.sampleRate),
    length = Math.ceil(buffer.duration * sr),
    mono = new Float32Array(length),
    ratio = buffer.sampleRate / sr;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++)
      mono[i] += (data[Math.min(data.length - 1, Math.floor(i * ratio))] || 0) / buffer.numberOfChannels;
  }
  worker = new Worker('analysis-worker.js?v=5.0.0');
  const currentWorker = worker;
  analysisPromise = new Promise((resolve, reject) => {
    rejectAnalysis = reject;
    currentWorker.onmessage = async (e) => {
      if (currentWorker !== worker) return;
      const m = e.data;
      if (m.type === 'progress') setProgress(m.value, m.detail);
      if (m.type === 'error') {
        worker.terminate();
        worker = null;
        rejectAnalysis = null;
        analysisPromise = null;
        completeTask('分析失败：' + m.message, 0);
        $('analysisBadge').textContent = '分析失败';
        reject(Error(m.message));
      }
      if (m.type === 'done') {
        worker.terminate();
        worker = null;
        rejectAnalysis = null;
        analysisPromise = null;
        if (chart().audioName !== capturedName) {
          reject(Error('音乐已更换'));
          return;
        }
        analysis = m.analysis;
        refreshGridOnsets();
        try {
          await dbPut([['analysis:' + key, analysis]]);
        } catch (e) {
          toast('分析已完成；缓存写入失败，下次需重新分析');
        }
        if (capturedRevision !== libraryRevision) {
          resolve(null);
          return;
        }
        showAnalysisState();
        drawDirty = true;
        drawTimeline();
        completeTask(
          `完成 · ${analysis.gridOnsets?.length || 0} 个网格采音候选，${analysis.sections.length} 个段落（主副歌为推测）`,
        );
        resolve(analysis);
      }
    };
    currentWorker.onerror = (e) => {
      currentWorker.terminate();
      if (worker === currentWorker) worker = null;
      rejectAnalysis = null;
      analysisPromise = null;
      completeTask('分析中断：' + (e.message || 'Worker 无法启动'), 0);
      $('analysisBadge').textContent = '分析失败';
      reject(Error(e.message || '音频分析失败'));
    };
    currentWorker.postMessage({ type: 'analyze', samples: mono.buffer, sampleRate: sr, bpm: ch.bpm }, [
      mono.buffer,
    ]);
  });
  return analysisPromise;
}
$('taskPause').onclick = () => {
  if (!task) return;
  task.paused = !task.paused;
  $('taskPause').textContent = task.paused ? '继续' : '暂停';
  if (task.type === 'analysis' || task.type === 'timing')
    worker?.postMessage({ type: 'pause', value: task.paused });
  $('taskDetail').textContent = task.paused
    ? '已暂停，可继续或取消'
    : task.type === 'analysis'
      ? '继续分析音频…'
      : '继续逐批写入音符…';
};
$('taskCancel').onclick = () => {
  if (!task) return;
  const origin = task.type === 'timing' ? timingOrigin : null;
  if (task.type === 'analysis' || task.type === 'timing') cancelAnalysis();
  else task.cancelled = true;
  if (origin?.kind === 'create') creationWizard(origin.newAudio, true);
};
$('taskDismiss').onclick = () => ($('taskPanel').hidden = true);
$('analyzeBtn').onclick = () =>
  runAnalysis(true).catch((e) => {
    if (!e.message.includes('取消')) toast(e.message);
  });
function segmentsModal() {
  if (!analysis) {
    toast('请先完成音频分析');
    return;
  }
  let draft = C.clone(analysis.sections);
  function paint() {
    openModal(
      header('段落标记与双轨修正') +
        `<div class="modal-content"><p class="modal-copy">能量、频谱相似度与节奏规律只能给出主副歌候选。可在此更改时间、轨道与颜色；重复字母表示相似片段，均可作为采音参考。</p><div class="segment-row"><span>开始 / 秒</span><span>结束 / 秒</span><span>标记轨道</span><span>颜色</span><span></span></div><div id="segmentRows">${draft.map((s, i) => `<div class="segment-row" data-segment="${i}"><input data-prop="start" type="number" min="0" step="0.01" value="${s.start.toFixed(2)}" aria-label="段落开始"><input data-prop="end" type="number" min="0" step="0.01" value="${s.end.toFixed(2)}" aria-label="段落结束"><select data-prop="kind" aria-label="主副歌分类"><option value="verse" ${s.kind === 'verse' ? 'selected' : ''}>主歌候选 ${s.repeat ? '· ' + s.repeat : ''}</option><option value="chorus" ${s.kind === 'chorus' ? 'selected' : ''}>副歌候选 ${s.repeat ? '· ' + s.repeat : ''}</option></select><input data-prop="color" type="color" value="${s.color}" aria-label="段落颜色"><button data-remove="${i}" title="删除段落">×</button></div>`).join('')}</div><div class="modal-actions"><button id="addSegment">当前位置加标记</button><button id="saveSegments" class="primary">保存修正</button></div><p class="modal-footnote">保存的手动标记会随浏览器项目保留；“重新分析”会重新生成自动结果。</p></div>`,
    );
    $$('[data-segment]').forEach((row) =>
      row.querySelectorAll('input,select').forEach(
        (el) =>
          (el.onchange = () => {
            const s = draft[+row.dataset.segment],
              prop = el.dataset.prop;
            s[prop] = ['start', 'end'].includes(prop) ? +el.value : el.value;
            s.manual = true;
          }),
      ),
    );
    $$('[data-remove]').forEach(
      (b) =>
        (b.onclick = () => {
          draft.splice(+b.dataset.remove, 1);
          paint();
        }),
    );
    $('addSegment').onclick = () => {
      draft.push({
        start: position,
        end: Math.min(analysis.duration, position + 8),
        kind: 'verse',
        repeat: '',
        color: '#77b7d9',
        manual: true,
      });
      paint();
    };
    $('saveSegments').onclick = async () => {
      if (
        draft.some(
          (s) =>
            !Number.isFinite(s.start) ||
            !Number.isFinite(s.end) ||
            s.start < 0 ||
            s.end <= s.start ||
            s.end > analysis.duration + 0.05,
        )
      ) {
        toast('请检查段落时间范围');
        return;
      }
      draft.sort((a, b) => a.start - b.start);
      analysis.sections = draft;
      await dbPut([['analysis:' + analysisCacheId, analysis]]).catch(() => toast('标记缓存失败'));
      showAnalysisState();
      drawDirty = true;
      drawTimeline();
      $('modal').close();
      toast('段落修正已保存');
    };
  }
  paint();
}
$('segmentsBtn').onclick = segmentsModal;
function creationWizard(newAudio = false, manualOnly = false) {
  pause();
  const current = chart();
  openModal(
    header(newAudio ? '新音乐：先建立节拍网格' : '创建空白谱面 · 节拍设置') +
      `<div class="modal-content"><p class="modal-copy">先校准节拍，再开始写谱。自动测量会分析变 BPM 和首拍；你也可以手动输入。取消整个窗口将不创建谱面。</p><form id="createTimingForm"><div class="two-fields"><label class="field">难度等级<input id="createLevel" type="number" min="0" max="100" step="1" value="12" required></label><label class="field">节拍来源<select id="createMode"><option value="measure">本地自动测量 BPM / Offset</option><option value="manual">不自动测量 · 手动输入第一段 BPM</option>${!newAudio ? '<option value="reuse">沿用当前已校准的 BPMList / Offset</option>' : ''}</select></label></div><div id="manualTimingFields" hidden><label class="field">第一段 BPM · 必填，覆盖整曲<input id="createBpm" type="number" min="0.01" max="2000" step="any" placeholder="请输入 BPM，例如 120"></label><p class="field-hint">手动模式初始 Offset = 0、音轨起拍 = 0；后续可在左侧 BPMList 添加分段。</p></div><div class="modal-actions"><button id="createSubmit" type="submit" class="primary">下一步</button></div></form></div>`,
  );
  $('createMode').value = manualOnly ? 'manual' : 'measure';
  const update = () => {
    const manual = $('createMode').value === 'manual';
    $('manualTimingFields').hidden = !manual;
    $('createBpm').required = manual;
    $('createSubmit').textContent = $('createMode').value === 'measure' ? '测量节拍 →' : '创建空白谱面';
  };
  $('createMode').onchange = update;
  update();
  $('createTimingForm').onsubmit = async (e) => {
    e.preventDefault();
    const mode = $('createMode').value,
      level = +$('createLevel').value,
      bpm = +$('createBpm').value;
    if (level < 0 || level > 100) return;
    if (mode === 'manual' && (!(bpm > 0) || bpm > 2000)) {
      toast('请先输入有效的第一段 BPM');
      return;
    }
    const origin = { kind: 'create', chartId: current.id, level, newAudio };
    if (mode === 'measure') {
      if (!audioBuffer) {
        toast('请先导入音乐，或切换到手动填写 BPM');
        return;
      }
      $('modal').close();
      measureTiming(origin).catch((err) => {
        if (!err.message.includes('取消')) toast(err.message);
      });
    } else {
      const timing =
        mode === 'manual' ? { bpm, offset: 0, timings: [], method: 'manual', confidence: 1 } : null;
      createBlankChart(origin, timing);
      $('modal').close();
    }
  };
}
function createBlankChart(origin, timing) {
  if (origin.chartId !== chart().id) {
    toast('当前谱面已切换，请重新创建');
    return;
  }
  pause();
  const original = timing ? C.applyTiming(chart(), timing) : chart();
  beforeChange();
  const next = C.validateChart({
    ...C.clone(original),
    id: C.uid(),
    filename: 'chart-' + Date.now() + '.mc',
    name: 'Dance Cube Lv.' + origin.level,
    level: origin.level,
    tier: C.inferTier(origin.level),
    mode: 'classic',
    readOnly: false,
    shownotes: undefined,
    showDataVersion: undefined,
    showSource: undefined,
    showStats: undefined,
    notes: [],
    effects: [],
    generated: null,
  });
  if (next.rawMC?.meta) next.rawMC.meta.id = 0;
  session.charts.push(next);
  session.activeChartId = next.id;
  selection.clear();
  position = 0;
  session.view.bottomBeat = null;
  changed();
  flushSave();
  toast('空白谱面已创建，BPMList 已覆盖整曲');
}
async function measureTiming(origin = { kind: 'calibrate', chartId: chart().id }) {
  if (!audioBuffer) throw Error('请先导入音乐');
  if (task?.type === 'generation' || task?.type === 'timing') throw Error('请先完成当前任务');
  pause();
  cancelAnalysis();
  timingOrigin = origin;
  const captured = chart().id,
    record = assetRecord(chart().audioName),
    signature = C.crc32(record.data),
    buffer = audioBuffer,
    sr = Math.min(44100, buffer.sampleRate),
    length = Math.ceil(buffer.duration * sr),
    mono = new Float32Array(length);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++)
      mono[i] +=
        (data[Math.min(data.length - 1, Math.floor((i * buffer.sampleRate) / sr))] || 0) /
        buffer.numberOfChannels;
  }
  beginTask('timing', '⌁ 本地 BPM / 变 BPM 与 Offset 校准');
  $('analysisBadge').textContent = '测量节拍';
  worker = new Worker('analysis-worker.js?v=5.0.0');
  const currentWorker = worker;
  return new Promise((resolve, reject) => {
    rejectAnalysis = reject;
    const fail = (message) => {
      currentWorker.terminate();
      if (worker === currentWorker) worker = null;
      rejectAnalysis = null;
      completeTask(message, 0);
      showAnalysisState();
      if (origin.kind === 'create') creationWizard(origin.newAudio, true);
      reject(Error(message));
    };
    currentWorker.onerror = (e) => fail(e.message || '本地测量未完成');
    currentWorker.onmessage = (e) => {
      if (worker !== currentWorker) return;
      const m = e.data;
      if (m.type === 'progress') setProgress(m.value, m.detail);
      else if (m.type === 'error') fail(m.message);
      else if (m.type === 'timingDone') {
        currentWorker.terminate();
        worker = null;
        rejectAnalysis = null;
        if (chart().id !== captured || C.crc32(assetRecord(chart().audioName).data) !== signature) {
          fail('音乐或当前谱面已改变，测量结果未应用');
          return;
        }
        pendingTiming = m.timing;
        session.timingDraft = { result: pendingTiming, origin, chartId: captured };
        save();
        completeTask('BPM 与 Offset 候选已计算，请审核并试听');
        showAnalysisState();
        renderBPMList();
        timingReview();
        resolve(pendingTiming);
      }
    };
    currentWorker.postMessage(
      {
        type: 'timing',
        samples: mono.buffer,
        sampleRate: sr,
        options: {
          min: session.settings.tempoMin || 70,
          max: session.settings.tempoMax || 300,
          hint: chart().bpm,
          variable: true,
        },
      },
      [mono.buffer],
    );
  });
}
function timingSettings() {
  if (!mutationAllowed()) return;
  openModal(
    header('本地节拍测量') +
      `<div class="modal-content"><div class="local-engine">● 浏览器本地 · 不调用 API · 不上传音频</div><p class="modal-copy">逐窗估计 BPM、分割速度变化、拟合首拍相位。BPM 与首拍是候选，请用节拍器核对。限制范围可减少半速 / 倍速歧义。</p><form id="timingMeasureForm"><div class="two-fields"><label class="field">最低 BPM<input id="tempoMin" type="number" min="20" max="599" value="${settings().tempoMin || 70}" required></label><label class="field">最高 BPM<input id="tempoMax" type="number" min="21" max="600" value="${settings().tempoMax || 300}" required></label></div><div class="modal-actions"><button type="submit" class="primary">重新测量全曲 BPM / Offset</button></div></form></div>`,
  );
  $('timingMeasureForm').onsubmit = (e) => {
    e.preventDefault();
    const min = +$('tempoMin').value,
      max = +$('tempoMax').value;
    if (!(min > 0 && max > min && max <= 600)) {
      toast('BPM 范围需递增且不超过 600');
      return;
    }
    settings().tempoMin = min;
    settings().tempoMax = max;
    save();
    $('modal').close();
    measureTiming().catch((err) => {
      if (!err.message.includes('取消')) toast(err.message);
    });
  };
}
function timingReview() {
  const draft = session.timingDraft;
  if (!draft) {
    toast('没有待审核的测量结果');
    return;
  }
  if (draft.chartId !== chart().id) {
    toast('请切换回测量时的谱面后审核候选');
    return;
  }
  pendingTiming = draft.result;
  timingOrigin = draft.origin;
  const result = pendingTiming;
  openModal(
    header('审核 BPM / Offset 候选') +
      `<div class="modal-content"><div class="local-engine">本地计算完成 · ${result.segments.length} 个 BPM 段 · 可信度 ${(result.confidence * 100).toFixed(0)}%</div><p class="modal-copy">${esc(result.warnings.join(' '))}</p><div class="two-fields"><label class="field">初始 BPM<input id="reviewBpm" type="number" min="0.01" max="2000" step="any" value="${result.bpm}"></label><label class="field">Offset · Malody ms<input id="reviewOffset" type="number" step="0.01" value="${result.offset}"></label></div><p class="field-hint">首拍候选：音频 ${result.firstBeat.toFixed(4)} 秒。音轨起拍归零，Offset = −首拍秒数 × 1000。应用时保留已有音符拍数，可整次撤销。</p><div class="timing-review-rows"><div class="timing-review-row"><span>生效拍 / 连续可编辑</span><span>BPM</span><span>音频位置</span><span></span></div><div id="reviewRows">${result.timings.map((n, i) => `<div class="timing-review-row" data-review-row><input data-beat type="text" value="[${C.beatParts(n.beat).join(',')}]" aria-label="BPM 节点生效拍"><input data-bpm type="number" min="0.01" max="2000" step="any" value="${n.bpm}" aria-label="BPM 节点数值"><span>${fmt(n.time, true)}<small>候选 ${(n.confidence * 100).toFixed(0)}%</small></span><button data-delete-row>×</button></div>`).join('')}</div></div><details class="timing-windows"><summary>逐窗 BPM / 分段诊断（${result.windows?.length || 0} 个窗口）</summary><p class="field-hint">窗口会重叠；低匹配度可能来自切分、静音或变 BPM，不能直接当作生效节点。可在上表添加并微调边界。</p><table><thead><tr><th>音频范围</th><th>BPM 候选</th><th>匹配度</th></tr></thead><tbody>${(result.windows || []).map((w) => `<tr><td>${fmt(w.start)}—${fmt(w.end)}</td><td>${w.bpm.toFixed(3)}</td><td>${(w.confidence * 100).toFixed(0)}%</td></tr>`).join('')}</tbody></table></details><div class="button-row"><button id="reviewAdd">＋ BPM 分段</button><button id="reviewHalf">初始 BPM ÷ 2</button><button id="reviewDouble">初始 BPM × 2</button></div><label class="field">应用候选后试听<select id="reviewAudition"><option value="yes">开启节拍器，并从首拍附近播放</option><option value="no">暂不播放</option></select></label><div class="modal-actions"><button id="reviewManual">取消测量 / 手动设置</button><button id="reviewApply" class="primary">${timingOrigin.kind === 'generate' ? '使用候选并生成新难度' : timingOrigin.kind === 'create' ? '使用候选创建空白谱面' : '应用到当前 BPMList / Offset'}</button></div></div>`,
  );
  const bind = () =>
    $$('[data-delete-row]').forEach((b) => (b.onclick = () => b.closest('[data-review-row]').remove()));
  bind();
  $('reviewAdd').onclick = () => {
    $('reviewRows').insertAdjacentHTML(
      'beforeend',
      `<div class="timing-review-row" data-review-row><input data-beat type="text" value="${Math.max(1, Math.round(C.timeToBeat(chart(), position)))}" aria-label="BPM 节点生效拍"><input data-bpm type="number" min="0.01" max="2000" step="any" value="${result.bpm}" aria-label="BPM 节点数值"><span>手动</span><button data-delete-row>×</button></div>`,
    );
    bind();
  };
  $('reviewHalf').onclick = () => ($('reviewBpm').value = +$('reviewBpm').value / 2);
  $('reviewDouble').onclick = () => ($('reviewBpm').value = +$('reviewBpm').value * 2);
  $('reviewManual').onclick = () => {
    const origin = timingOrigin;
    delete session.timingDraft;
    pendingTiming = null;
    save();
    renderBPMList();
    if (origin.kind === 'create') creationWizard(origin.newAudio, true);
    else timingModal();
  };
  $('reviewApply').onclick = async () => {
    try {
      const r = {
        ...result,
        bpm: +$('reviewBpm').value,
        offset: +$('reviewOffset').value,
        timings: $$('[data-review-row]').map((row) => ({
          beat: C.parseBeat(row.querySelector('[data-beat]').value),
          bpm: +row.querySelector('[data-bpm]').value,
        })),
      };
      if (
        !Number.isFinite(r.offset) ||
        !$('reviewBpm').value ||
        !$('reviewOffset').value ||
        $$('[data-review-row] input').some((el) => !el.value)
      )
        throw Error('请填写完整 BPM / Offset 数值');
      C.applyTiming(chart(), r);
      const audition = $('reviewAudition').value === 'yes',
        origin = timingOrigin;
      $('modal').close();
      if (origin.kind === 'generate') {
        await generate(origin.options, r);
      } else if (origin.kind === 'create') createBlankChart(origin, r);
      else {
        pause();
        beforeChange();
        const next = C.applyTiming(chart(), r);
        Object.assign(chart(), next);
        changed();
        toast('BPMList / Offset 已更新，可撤销恢复');
      }
      delete session.timingDraft;
      pendingTiming = null;
      renderBPMList();
      save();
      if (audition && origin.kind !== 'generate') {
        settings().metronome = true;
        seek(Math.max(0, -r.offset / 1000 - 0.5), true);
        syncUI();
        await play();
      }
    } catch (e) {
      toast('未应用：' + e.message);
    }
  };
}
let tapTimes = [];
$('tapBpmBtn').onclick = () => {
  if (!mutationAllowed()) return;
  const now = performance.now() / 1000;
  if (tapTimes.length && now - tapTimes.at(-1) > 2.5) tapTimes = [];
  tapTimes.push(now);
  if (tapTimes.length > 17) tapTimes.shift();
  if (tapTimes.length < 4) {
    toast(`TAP ${tapTimes.length} / 4 · 按节拍继续点击`);
    return;
  }
  const gaps = tapTimes
      .slice(1)
      .map((t, i) => t - tapTimes[i])
      .sort((a, b) => a - b),
    median = gaps[Math.floor(gaps.length / 2)],
    valid = gaps.filter((g) => Math.abs(g / median - 1) < 0.22),
    bpm = +(60 / (valid.reduce((a, b) => a + b, 0) / valid.length)).toFixed(3);
  if (bpm <= 0 || bpm > 2000) return;
  pause();
  beforeChange();
  chart().bpm = bpm;
  chart().timingCalibration = { method: 'manual-tap', at: Date.now() };
  changed();
  toast(`初始 BPM 已设为 ${bpm} · TAP ${tapTimes.length} 次，可撤销`);
};
$('setFirstBeatBtn').onclick = () => {
  if (!mutationAllowed()) return;
  pause();
  beforeChange();
  chart().offset = +(-position * 1000).toFixed(2);
  chart().audioBeat = 0;
  chart().timingCalibration = { method: 'manual-first-beat', at: Date.now() };
  changed();
  toast('当前音频位置已设为第 0 拍，Offset = ' + chart().offset + ' ms');
};

$('measureTimingBtn').onclick = timingSettings;
$('timingDraftBtn').onclick = timingReview;

const PATTERNS = ['双押海', '交互', '纵连', '滑键', '散点', '锁手', '跳拍', '复合', '协调'];
function generatorModal() {
  if (!editableChart()) return;
  if (!audioBuffer) {
    toast('请先导入或恢复音乐');
    return;
  }
  if (task?.type === 'generation') {
    toast('自动写谱正在进行，使用右下角进度面板控制');
    return;
  }
  const saved = session.generator || {
    level: chart().level,
    useEffects: true,
    notesPerSecond: 40,
    seed: 20261030,
    weights: Object.fromEntries(PATTERNS.map((k, i) => [k, [40, 45, 25, 35, 50, 20, 25, 35, 30][i]])),
  };
  const refs = referenceProfiles
    .map(
      (p) =>
        `<b>Lv.${p.level}</b> ${p.notes} 音符 · ${p.density.toFixed(2)} 音符/拍 · 双押组 ${(p.chordRate * 100).toFixed(1)}% · 长按 ${(p.holdRate * 100).toFixed(1)}%`,
    )
    .join('<br>');
  openModal(
    header('✦ 自动写谱实验室') +
      `<div class="modal-content"><div class="local-engine">● 本地计算引擎 · 无外部 API · 无音频上传</div><p class="modal-copy">根据当前音乐的鼓点、能量和重复片段，结合 Crush BETA(VIP) 的配置统计生成一张新难度。原有难度保留，生成后可以继续编辑。</p><div class="model-card">参考谱面学习结果<br>${refs}<br>提取节奏间隔、键位转移与 8 拍配置块，再按权重重组。目标等级为密度估计，仍需人工试听与定级。</div><div class="two-fields"><label class="field">期望等级<input id="genLevel" type="number" min="1" max="100" step="1" value="${saved.level}"></label><label class="field">生成显示速度<select id="genSpeed"><option value="20">慢 · 20 音符 / 秒</option><option value="40">标准 · 40 音符 / 秒</option><option value="80">快 · 80 音符 / 秒</option></select></label></div><div class="two-fields"><label class="field">随机种子<input id="genSeed" type="number" step="1" value="${saved.seed || 20261030}"></label><label class="field">变速演出<select id="genEffects"><option value="yes">融入变速</option><option value="no">不使用变速</option></select></label></div><p class="modal-footnote">融入变速时优先沿用当前谱的 scroll 节点；无节点则按候选段落配置温和倍率。BPM 与音符时刻保持音乐同步。</p><div class="section-caption"><span>配置权重 · 0 为关闭</span><span>按 8 拍片段分配</span></div><div class="weight-grid">${PATTERNS.map((name, i) => `<label class="range-field">${name}<output id="weightOut${i}">${saved.weights?.[name] ?? 30}</output><input id="weight${i}" type="range" min="0" max="100" value="${saved.weights?.[name] ?? 30}" data-pattern="${i}"></label>`).join('')}</div><label class="check-line"><input id="genMulti" type="checkbox"> 允许多押（超过双手限制，默认关闭）</label><label class="field">生成前的节拍校准<select id="genTiming"><option value="measure">重新分析 BPM / 变 BPM 与 Offset（推荐）</option><option value="current">使用已人工校准的 BPMList / Offset</option></select></label><p class="field-hint">测量后先审核候选表，再生成新难度；当前原谱保留。</p><div class="modal-actions"><button id="genStart" class="primary">分析音频并开始生成 →</button></div><p class="modal-footnote">过程显示真实进度，可暂停或取消。取消会保留已写入的新难度草稿；撤销可移除本次生成。所有分析在浏览器本机执行，不调用远程 AI。</p></div>`,
  );
  $('genSpeed').value = saved.notesPerSecond || 40;
  $('genEffects').value = saved.useEffects ? 'yes' : 'no';
  function collect() {
    return {
      allowMulti: $('genMulti').checked,
      maxChord: 3,
      timingMode: $('genTiming').value,
      level: C.clamp(+$('genLevel').value || 1, 1, 100),
      useEffects: $('genEffects').value === 'yes',
      notesPerSecond: +$('genSpeed').value,
      seed: +$('genSeed').value || 20261030,
      sensitivity: settings().sensitivity,
      weights: Object.fromEntries(PATTERNS.map((k, i) => [k, +$('weight' + i).value])),
    };
  }
  for (const el of [
    ...$$('[data-pattern]'),
    $('genLevel'),
    $('genSpeed'),
    $('genSeed'),
    $('genEffects'),
    $('genMulti'),
  ])
    el.oninput = () => {
      PATTERNS.forEach((k, i) => ($('weightOut' + i).textContent = $('weight' + i).value));
      session.generator = collect();
      save();
    };
  $('genStart').onclick = async () => {
    const options = collect();
    if (!Object.values(options.weights).some((n) => n > 0)) {
      toast('至少设置一种非零配置权重');
      return;
    }
    session.generator = options;
    save();
    $('modal').close();
    try {
      if (options.timingMode !== 'current')
        await measureTiming({ kind: 'generate', options, chartId: chart().id });
      else await generate(options);
    } catch (e) {
      if (!e.message.includes('取消')) toast('生成未完成：' + e.message);
    }
  };
}
$('generateBtn').onclick = generatorModal;
async function generate(options, timing = null) {
  pause();
  if (!analysis) await runAnalysis(false);
  const original = timing ? C.applyTiming(chart(), timing) : chart(),
    plan = C.generatePlan(
      original,
      { ...analysis, gridOnsets: DCRhythm.gridOnsets(original, analysis, settings()) },
      referenceProfiles,
      { ...options, freqLow: settings().freqLow, freqHigh: settings().freqHigh },
    );
  if (!plan.notes.length) throw Error('未检测到足够鼓点，请提高灵敏度或检查音频');
  const job = beginTask('generation', '✦ 自动写谱 · 逐批写入');
  beforeChange();
  const next = C.validateChart({
    ...C.clone(original),
    id: C.uid(),
    filename: 'generated-' + Date.now() + '.mc',
    name: `Dance Cube Lv.${options.level} · AUTO`,
    level: options.level,
    tier: C.inferTier(options.level),
    notes: [],
    effects: plan.effects,
    generated: { referenceLevel: plan.referenceLevel, options, patterns: plan.patterns },
  });
  if (next.rawMC?.meta) next.rawMC.meta.id = 0;
  session.charts.push(next);
  session.activeChartId = next.id;
  selection.clear();
  syncUI();
  rebuildCaches();
  const count = plan.notes.length,
    batch = Math.max(1, Math.round(options.notesPerSecond / 20));
  let i = 0,
    lastPersist = 0;
  while (i < count && !job.cancelled) {
    while (job.paused && !job.cancelled) await new Promise((r) => setTimeout(r, 60));
    if (job.cancelled) break;
    const added = plan.notes.slice(i, i + batch);
    next.notes.push(...added);
    i += added.length;
    rebuildCaches();
    const last = added.at(-1);
    position = Math.max(0, C.beatToTime(next, last.beat) - 0.08);
    const g = geometry();
    session.view.bottomBeat = last.beat - (g.h - g.h * 0.55) / g.px;
    $('noteCount').textContent = next.notes.length.toLocaleString();
    $('holdCount').textContent = next.notes.filter((n) => n.end !== null).length;
    updateTransport();
    setProgress(
      (i / count) * 100,
      `已写入 ${i} / ${count} 音符 · ${options.notesPerSecond} 音符/秒 · 参考 Lv.${plan.referenceLevel}`,
    );
    if (performance.now() - lastPersist > 800) {
      flushSave();
      lastPersist = performance.now();
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  const cancelled = job.cancelled;
  completeTask(
    cancelled
      ? `已取消 · 保留 ${next.notes.length} 个音符的草稿，可继续编辑或撤销`
      : `生成完成 · ${next.notes.length} 音符 · 已创建新难度，可继续编辑`,
    cancelled ? (i / count) * 100 : 100,
  );
  position = Math.max(0, C.beatToTime(next, next.notes[0]?.beat || 0) - 0.4);
  session.view.bottomBeat = null;
  changed();
  flushSave();
  setTool('select');
  toast(cancelled ? '生成已取消，已保留当前草稿' : '新难度已生成，可以试听、框选和继续修改');
}
$('timingBtn').onclick = () => {
  if (!editableChart()) return;
  if (task?.type === 'generation') {
    toast('生成完成后可以编辑变速');
    return;
  }
  timingModal();
};
function mutationAllowed() {
  if (deletionBusy) {
    toast('正在清理本机缓存，请稍候');
    return false;
  }
  if (task?.type === 'generation' || task?.type === 'timing') {
    toast('请先完成或取消自动写谱');
    return false;
  }
  return true;
}
for (const id of ['title', 'artist'])
  $(id).oninput = (e) => {
    if (!ready) return;
    session.song[id] = e.target.value;
    activeSong().song = session.song;
    updateSongTitles();
    for (const key of ['songHeading', 'stageTitle', 'waveTitle'])
      if (id === 'title') $(key).textContent = e.target.value;
    if (id === 'artist') $('artistHeading').textContent = e.target.value;
    save();
  };
for (const [id, key] of [
  ['creator', 'creator'],
  ['chartName', 'name'],
])
  $(id).onchange = (e) => {
    if (!mutationAllowed() || !editableChart()) {
      syncUI();
      return;
    }
    beforeChange();
    chart()[key] = e.target.value;
    changed();
  };
for (const id of ['level', 'tier', 'bpm', 'offset', 'audioBeat'])
  $(id).onchange = (e) => {
    if (!mutationAllowed() || !editableChart()) {
      syncUI();
      return;
    }
    let value;
    try {
      value = id === 'audioBeat' ? C.parseBeat(e.target.value) : +e.target.value;
    } catch (err) {
      toast(err.message);
      syncUI();
      return;
    }
    if (
      (id === 'level' && C.levelValue(e.target.value) === null) ||
      !Number.isFinite(value) ||
      (id === 'bpm' && (value <= 0 || value > 2000)) ||
      (id === 'level' && (value < 0 || value > 100)) ||
      (id === 'audioBeat' && value < 0)
    ) {
      toast('请输入有效数值');
      syncUI();
      return;
    }
    pause();
    beforeChange();
    const ch = chart();
    if (id === 'level' && /^Dance Cube Lv\.[\d.]+(?: · AUTO)?$/.test(ch.name))
      ch.name = ch.name.replace(/Lv\.[\d.]+/, 'Lv.' + value);
    ch[id] = value;
    if (id === 'level') ch.showLevelUnknown = false;
    if (id === 'tier' && isShow()) ch.showSlot = 101 + value;
    changed();
  };
$$('.theme-group button').forEach(
  (b) =>
    (b.onclick = () => {
      settings().theme = b.dataset.theme;
      applyTheme();
      save();
      drawTimeline();
    }),
);
for (const id of [
  'snap',
  'layout',
  'noteSpeed',
  'brightness',
  'freqLow',
  'freqHigh',
  'waveGain',
  'sensitivity',
])
  $(id).oninput = (e) => {
    settings()[id] = id === 'layout' ? e.target.value : +e.target.value;
    if (id === 'brightness') $('brightnessValue').textContent = e.target.value + '%';
    if (id === 'waveGain') $('gainValue').textContent = e.target.value + ' dB';
    if (id === 'sensitivity') $('sensitivityValue').textContent = e.target.value + '%';
    if (['freqLow', 'freqHigh', 'sensitivity'].includes(id)) {
      normalizeFrequencyRange(id);
      refreshGridOnsets();
    }
    if (id === 'noteSpeed') {
      $('noteSpeedValue').textContent = Number(e.target.value).toFixed(1);
      rebuildCaches();
      updateTransport();
    }
    drawDirty = true;
    drawTimeline();
    save();
  };
$('zoom').oninput = (e) => {
  const g = geometry(),
    lineY = noteY(C.timeToBeat(chart(), position), g),
    at = screenBeat(C.clamp(lineY, 0, g.h), g);
  settings().zoom = +e.target.value;
  const ng = geometry();
  session.view.bottomBeat = at - (ng.h - C.clamp(lineY, 0, g.h)) / ng.px;
  $('zoomValue').textContent = e.target.value + '%';
  drawDirty = true;
  save();
};
$('lineHeight').oninput = (e) => {
  if (playing) pause();
  const ratio = +e.target.value / 100,
    g = geometry();
  settings().lineRatio = ratio;
  position = C.clamp(
    C.beatToTime(chart(), Math.max(-16, screenBeat(g.h * ratio, g))),
    minTime(),
    totalSeconds(),
  );
  $('lineValue').textContent = e.target.value + '%';
  drawDirty = true;
  updateTransport();
  save();
};
for (const id of [
  'follow',
  'auto',
  'useBackground',
  'waveform',
  'frequency',
  'sections',
  'repeats',
  'spectrum',
  'onsets',
])
  $(id).onchange = (e) => {
    settings()[id] = e.target.checked;
    drawDirty = true;
    drawTimeline();
    save();
  };
$('rate').onchange = (e) => {
  const was = playing;
  pause();
  settings().rate = +e.target.value;
  save();
  if (was) play();
};
$('volume').oninput = (e) => {
  settings().volume = +e.target.value;
  if (masterGain) masterGain.gain.value = +e.target.value / 100;
  save();
};
$('metronomeBtn').onclick = () => {
  const was = playing;
  pause();
  settings().beatSound.enabled = !settings().beatSound.enabled;
  settings().metronome = settings().beatSound.enabled;
  syncUI();
  save();
  if (was) play();
};
$('playBtn').onclick = play;
$('stopBtn').onclick = () => {
  pause();
  seek(minTime(), true);
};
$('restartBtn').onclick = restart;
$('timelineCanvas').onclick = (e) => {
  if (task?.type === 'generation') return;
  const r = e.target.getBoundingClientRect(),
    v = timelineView();
  seek(v.start + ((e.clientX - r.left) / r.width) * v.span, true);
};
$('fullscreenBtn').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('stage').requestFullscreen();
  } catch (e) {
    toast('当前浏览器不支持全屏');
  }
};
$$('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('undoBtn').onclick = undo;
$('redoBtn').onclick = redo;
$('copyBtn').onclick = copySelection;
$('pasteBtn').onclick = () => mutationAllowed() && pasteSelection();
$('deleteBtn').onclick = () => mutationAllowed() && deleteNotes();
$$('[data-mirror]').forEach(
  (b) =>
    (b.onclick = () => {
      if (!mutationAllowed()) return;
      const was = new Set(selection);
      if ($('mirrorScope').value === 'all') selection = new Set(allEntries().map((n) => n.id));
      if (!selection.size) {
        toast('请先框选音符，或将范围改为全谱镜像');
        return;
      }
      const ok = applyTransform({ mirror: b.dataset.mirror });
      if ($('mirrorScope').value === 'all') selection = was;
      updateSelectionUI();
      if (ok) toast('已应用' + b.textContent + '镜像 · Ctrl+Z 可撤销');
    }),
);

$('skinBtn').onclick = () =>
  window.DCSkin.openTool(skin, {
    openModal,
    toast,
    download,
    saveSkin: (files) => dbPut([['skin', files]]),
    onApplied: async (next) => {
      skin = await DCSkin.create(next.files.map((f) => ({ name: f.name, data: f.data.slice() })));
      session.settings.customSkin = true;
      syncUI();
      drawDirty = true;
      save();
    },
  }).catch((e) => toast('皮肤工具无法打开：' + e.message));
$('newChartBtn').onclick = () => {
  if (mutationAllowed() && editableChart()) creationWizard();
};
$('separateSlides').onchange = (e) => {
  DCShowEdit.cancel();
  settings().separateSlides = e.target.checked;
  syncUI();
  drawDirty = true;
  save();
};
$('noteProperties').onclick = () => {
  if (mutationAllowed() && selection.size === 1) DCShowEdit.properties(showHooks, [...selection][0]);
};
$('editorCanvas').addEventListener('dblclick', (e) => {
  if (!isShow() || tool !== 'select' || !mutationAllowed()) return;
  const found = DCShowEdit.hit(DCShowEdit.point(e, showHooks), showHooks);
  if (found) {
    selection = new Set([found.id]);
    updateSelectionUI();
    DCShowEdit.properties(showHooks, found.id);
  }
});
$('newShowChartBtn').onclick = () => {
  if (!mutationAllowed()) return;
  openModal(
    header('添加秀谱难度') +
      `<div class="modal-content"><form id="newShowForm"><div class="two-fields"><label class="field">等级（娱乐谱可用 0）<input id="newShowLevel" type="number" min="0" max="100" step="1" value="${chart().level}" required></label><label class="field">档位<select id="newShowTier">${C.LEVELS.map((l, i) => `<option value="${i}">${l.name}秀</option>`).join('')}</select></label></div><p class="field-hint">沿用当前 BPMList / Offset 与音乐，新建空白的外圈、内圈和滑条区域。</p><div class="modal-actions"><button class="primary" type="submit">确认创建秀谱</button></div></form></div>`,
  );
  $('newShowTier').value = chart().tier;
  $('newShowForm').onsubmit = (e) => {
    e.preventDefault();
    const level = +$('newShowLevel').value,
      tier = +$('newShowTier').value;
    if (C.levelValue(level) === null) return;
    pause();
    beforeChange();
    const next = DCShow.upgrade(
      C.validateChart({
        ...C.clone(chart()),
        id: C.uid(),
        mode: 'classic',
        shownotes: undefined,
        showBackup: undefined,
        notes: [],
        level,
        tier,
        name: C.LEVELS[tier].name + '秀 ' + level,
      }),
    );
    next.filename = 'show-' + next.showSlot + '-' + Date.now() + '.json';
    next.unknown = [];
    next.originalTXT = '';
    session.charts.push(next);
    session.activeChartId = next.id;
    selection.clear();
    position = 0;
    session.view.bottomBeat = null;
    $('modal').close();
    changed();
    toast('空白秀谱已创建');
  };
};
$('convertChartBtn').onclick = () => {
  if (!mutationAllowed()) return;
  const show = isShow(),
    captured = chart().id,
    st = show ? chart().showStats : null;
  openModal(
    header(show ? '确认降级为经典谱' : '确认升级为秀谱') +
      `<div class="modal-content"><p class="modal-copy">${show ? `保留全部外圈普通音符、BPMList 与 effect。${st.inner} 个内圈音符及 ${st.slideChains} 根滑条将移入 ZIP 备份字段，不参与经典预览；升级时可以恢复。` : '保留现有经典六键，增加 A–F 内圈和外圈滑条编辑。此前降级时保留的秀谱元素会恢复。'}</p><p class="field-hint">类型变更可以撤销。建议先保存 ZIP 备份；MCZ 经 Malody 重存可能丢失扩展字段。</p><div class="modal-actions"><button data-close>取消</button><button id="confirmChartType" class="primary">确认${show ? '降级' : '升级'}</button></div></div>`,
  );
  $('confirmChartType').onclick = () => {
    if (chart().id !== captured) return;
    try {
      const next = show ? DCShow.downgrade(chart()) : DCShow.upgrade(chart());
      pause();
      beforeChange();
      const index = session.charts.findIndex((c) => c.id === captured);
      session.charts[index] = next;
      selection.clear();
      DCShowEdit.cancel();
      $('modal').close();
      changed();
      toast('谱面类型已变更，可撤销恢复');
    } catch (err) {
      toast(err.message);
    }
  };
};
function mime(name) {
  return /\.ogg$/i.test(name)
    ? 'audio/ogg'
    : /\.mp3$/i.test(name)
      ? 'audio/mpeg'
      : /\.wav$/i.test(name)
        ? 'audio/wav'
        : /\.png$/i.test(name)
          ? 'image/png'
          : /\.webp$/i.test(name)
            ? 'image/webp'
            : /\.jpe?g$/i.test(name)
              ? 'image/jpeg'
              : 'application/octet-stream';
}

$('audioBtn').onclick = () => mutationAllowed() && $('audioFile').click();
$('backgroundBtn').onclick = () => mutationAllowed() && $('backgroundFile').click();
$('audioFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !mutationAllowed()) return;
  try {
    if (f.size > 100 * 1024 * 1024) throw Error('音乐不能超过 100 MB');
    const data = new Uint8Array(await f.arrayBuffer());
    await getAudio().decodeAudioData(data.slice().buffer);
    const name = f.name.replace(/[\\/]/g, '_'),
      next = new Map(assets);
    next.set(activeSong().assetPrefix + name, { data, mime: f.type || mime(name) });
    await persistAssets(next);
    pause();
    cancelAnalysis();
    beforeChange();
    assets = next;
    delete activeSong().frequencyRange;
    frequencyAudioKey = '';
    for (const ch of session.charts) ch.audioName = name;
    activeSong().song.audioName = name;
    loadedAudioName = '';
    audioBuffer = null;
    position = 0;
    analysis = null;
    session.view.bottomBeat = null;
    await loadChartAssets();
    changed();
    toast('音乐已导入并缓存');
    if (!isShow()) creationWizard(true);
  } catch (err) {
    toast('导入音乐失败：' + err.message);
  }
};
$('backgroundFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !mutationAllowed()) return;
  try {
    if (f.size > 20 * 1024 * 1024) throw Error('背景图片不能超过 20 MB');
    const bitmap = await createImageBitmap(f),
      data = new Uint8Array(await f.arrayBuffer()),
      name = f.name.replace(/[\\/]/g, '_'),
      next = new Map(assets);
    next.set(activeSong().assetPrefix + name, { data, mime: f.type });
    await persistAssets(next);
    beforeChange();
    assets = next;
    for (const ch of session.charts) ch.backgroundName = name;
    activeSong().song.backgroundName = name;
    backgroundImage = bitmap;
    await loadChartAssets();
    changed();
    toast('背景已替换并缓存');
  } catch (err) {
    toast('背景导入失败：' + err.message);
  }
};
/* V3 import/export handlers are defined below. */
async function resetEverything() {
  pause();
  cancelAnalysis();
  if (task?.type === 'generation') task.cancelled = true;
  const fresh = await defaultSession(),
    freshAssets = await defaultAssets(),
    d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction('store', 'readwrite'),
      store = tx.objectStore('store');
    store.clear();
    store.put(fresh, 'session');
    store.put([...freshAssets], 'assets');
    store.put(null, 'skin');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  DCRecipeUI.clear();
  DCAccount.clear();
  session = validateSession(fresh);
  await DCWebSettings.clearMedia();
  librarySignature = '';
  assets = freshAssets;
  history = [];
  future = [];
  selection.clear();
  clipboard = [];
  position = 0;
  audioBuffer = null;
  loadedAudioName = '';
  analysis = null;
  skin = await DCSkin.create(await DCSkin.defaultFiles());
  try {
    localStorage.removeItem('dc-studio-project-v1');
  } catch (e) {}
  applyTheme();
  rebuildCaches();
  await loadChartAssets();
  changed();
  flushSave();
  $('modal').close();
  toast('已恢复初始 Crush BETA(VIP) 双难度与默认皮肤');
}
$('resetBtn').onclick = () => {
  if (!mutationAllowed()) return;
  openModal(
    header('全部重置') +
      `<div class="modal-content"><p class="modal-copy">这会清除歌曲、编辑状态、分析缓存、网页设置、自定义皮肤和全部配方模板，并退出本机舞立方登录，恢复默认双难度项目。请先导出 ZIP、皮肤和配方模板库备份。</p><div class="modal-actions"><button id="resetBackup">导出备份</button><button id="confirmReset" class="primary">全部重置为默认</button></div></div>`,
  );
  $('resetBackup').onclick = exportModal;
  $('confirmReset').onclick = () => resetEverything().catch((e) => toast('重置失败：' + e.message));
};
function keyboardHandler(e) {
  if (
    window.DCPlayLab?.active() ||
    !ready ||
    (deviceKind() !== 'pc' && !settings().mobileShortcuts) ||
    e.target.matches?.('input,textarea,select') ||
    $('modal').open
  )
    return;
  const ctrl = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if (e.code === 'Space') {
    e.preventDefault();
    play();
    return;
  }
  if (ctrl && k === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (ctrl && k === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (isShow() && e.key === 'Enter') {
    e.preventDefault();
    if (selection.size === 1) DCShowEdit.properties(showHooks, [...selection][0]);
    return;
  }
  if (ctrl && k === 'a') {
    e.preventDefault();
    selection = new Set(allEntries().map((n) => n.id));
    setTool('select');
    updateSelectionUI();
    drawDirty = true;
    return;
  }
  if (ctrl && k === 'c') {
    e.preventDefault();
    copySelection();
    return;
  }
  if (ctrl && k === 'v') {
    e.preventDefault();
    if (mutationAllowed()) pasteSelection();
    return;
  }
  if (['1', '2', '3', '4', '5'].includes(e.key) && !ctrl) {
    setTool({ 1: 'tap', 2: 'hold', 3: 'select', 4: 'erase', 5: isShow() ? 'slide' : 'fake' }[e.key]);
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (mutationAllowed()) deleteNotes();
    return;
  }
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    if (selection.size && mutationAllowed()) {
      const deltaBeat =
          e.key === 'ArrowUp' ? 1 / settings().snap : e.key === 'ArrowDown' ? -1 / settings().snap : 0,
        deltaColumn = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      applyTransform({ deltaBeat, deltaColumn });
    } else {
      session.view.bottomBeat = C.clamp(
        viewBottom() + (e.key === 'ArrowUp' ? 1 : -1),
        minBottom(),
        maxBottom(),
      );
      drawDirty = true;
      save();
    }
  }
  if (e.key === 'Home') {
    e.preventDefault();
    seek(minTime(), true);
  }
}
function frame(now) {
  if (window.DCPlayLab?.active()) {
    requestAnimationFrame(frame);
    return;
  }
  if (!ready) {
    requestAnimationFrame(frame);
    return;
  }
  if (previewChartId !== chart().id) {
    rebuildCaches();
    syncUI();
  }
  if (playing) {
    position = Math.min(
      totalSeconds(),
      startPosition + Math.max(0, audioContext.currentTime - startClock) * settings().rate,
    );
    const beat = C.timeToBeat(chart(), position);
    if (settings().follow) {
      const g = geometry();
      session.view.bottomBeat = beat - (g.h - g.h * settings().lineRatio) / g.px;
    }
    drawDirty = true;
    if (position >= totalSeconds()) pause();
    if (now - lastSave > 2000) flushSave();
  }
  const target = Math.min(settings().targetFps, detectedRefresh || settings().targetFps);
  if (now - lastDraw >= 1000 / target - 0.75) {
    lastDraw = now;
    renderTimes.push(now);
    while (renderTimes.length && renderTimes[0] < now - 1000) renderTimes.shift();
    measuredFps = renderTimes.length;
    if (drawDirty && $('editorCanvas').getClientRects().length) drawEditor();
    if ($('previewCanvas').getClientRects().length) drawPreview();
  }
  if (
    playing &&
    settings().preload === 'near' &&
    preloadedWindow &&
    position > preloadedWindow.end - 3 &&
    preloadedWindow.end < totalSeconds() &&
    !preloadPromise
  )
    preparePreview().catch((e) => console.warn('Preview refresh', e));
  if (now - lastFpsUpdate > 500) {
    $('fpsCounter').textContent = playing
      ? `${measuredFps} FPS / ${settings().targetFps}`
      : `目标 ${settings().targetFps} FPS · 待播放`;
    lastFpsUpdate = now;
  }
  if (now - frameTime > 70) {
    updateTransport();
    drawTimeline();
    frameTime = now;
  }
  requestAnimationFrame(frame);
}
window.addEventListener('resize', () => {
  fitLiveStage();
  if (ready) applyDeviceLayout();
  drawDirty = true;
  drawTimeline();
});
document.addEventListener('fullscreenchange', () => {
  fitLiveStage();
  drawPreview();
});
window.addEventListener('beforeunload', () => {
  if (!ready) return;
  try {
    localStorage.setItem('dc-studio-session-v2', sessionText());
  } catch (e) {}
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushSave();
});
async function legacyAudio() {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open('dc-studio-audio');
      request.onupgradeneeded = () => {
        request.transaction.abort();
        resolve(null);
      };
      request.onerror = () => resolve(null);
      request.onsuccess = () => {
        const old = request.result;
        if (!old.objectStoreNames.contains('assets')) {
          old.close();
          resolve(null);
          return;
        }
        const r = old.transaction('assets').objectStore('assets').get('current');
        r.onsuccess = () => {
          old.close();
          resolve(r.result);
        };
        r.onerror = () => {
          old.close();
          resolve(null);
        };
      };
    } catch (e) {
      resolve(null);
    }
  });
}
let bootRunning = false;
async function boot() {
  if (bootRunning) return;
  bootRunning = true;
  $('bootRetry').hidden = true;
  $('bootMessage').textContent = '正在恢复项目与原始谱包…';
  try {
    await DCWebSettings.loadDefaults();
    const original = await defaultSession();
    let savedLS = null,
      badLocal = null;
    try {
      const raw = localStorage.getItem('dc-studio-session-v2');
      if (raw)
        try {
          savedLS = validateSession(JSON.parse(raw));
        } catch (e) {
          badLocal = raw;
        }
    } catch (e) {}
    let savedDB = null,
      savedAssets = null,
      savedSkin = null;
    const results = await Promise.allSettled([dbGet('session'), dbGet('assets'), dbGet('skin')]);
    if (results[0].status === 'fulfilled' && results[0].value)
      try {
        savedDB = validateSession(results[0].value);
      } catch (e) {
        badLocal = badLocal || JSON.stringify(results[0].value);
      }
    if (results[1].status === 'fulfilled') savedAssets = results[1].value;
    if (results[2].status === 'fulfilled') savedSkin = results[2].value;
    session =
      [savedLS, savedDB].filter(Boolean).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0] || null;
    let migrated = false;
    if (!session) {
      let legacy = null;
      try {
        const raw = localStorage.getItem('dc-studio-project-v1');
        if (raw) legacy = JSON.parse(raw);
      } catch (e) {}
      if (legacy) {
        session = migrateLegacy(legacy);
        migrated = !!session;
      }
    }
    if (!session && badLocal) {
      $('bootMessage').textContent = '现有项目缓存损坏，已保留原数据。可下载恢复文件后，点击全部重置。';
      $('bootRetry').hidden = false;
      $('bootRetry').textContent = '下载缓存恢复文件';
      $('bootRetry').onclick = () => download(badLocal, 'DanceCube_Recovery.json', 'application/json');
      let reset = $('bootRecoveryReset');
      if (!reset) {
        reset = document.createElement('button');
        reset.id = 'bootRecoveryReset';
        reset.textContent = '全部重置并打开默认谱包';
        $('boot').append(reset);
      }
      reset.onclick = async () => {
        await dbPut([
          ['session', null],
          ['assets', null],
          ['skin', null],
        ]);
        localStorage.removeItem('dc-studio-session-v2');
        localStorage.removeItem('dc-studio-project-v1');
        reset.remove();
        bootRunning = false;
        boot();
      };
      bootRunning = false;
      return;
    }
    const fresh = !session;
    session = validateSession(session || original);
    position = +session.view.position || 0;
    assets = savedAssets ? new Map(savedAssets) : fresh ? await defaultAssets() : new Map();
    if (migrated && chart().audioName) {
      const blob = await legacyAudio();
      if (blob)
        assets.set(chart().audioName, { data: new Uint8Array(await blob.arrayBuffer()), mime: blob.type });
    }
    // Recover bundled resources by exact filename only; never replace the user's chart or settings.
    if (!fresh && !assets.size && session.charts.some((c) => c.audioName === '1738076956.ogg'))
      assets = await defaultAssets();
    $('bootMessage').textContent = '正在载入光标图集与音乐…';
    try {
      skin = await DCSkin.create(savedSkin || (await DCSkin.defaultFiles()));
    } catch (e) {
      toast('保存的皮肤无法读取，临时显示默认皮肤；原缓存仍保留');
      skin = await DCSkin.create(await DCSkin.defaultFiles());
    }
    DCPreviewAssets.load().then(() => (drawDirty = true));
    await DCWebSettings.init({
      beatAudio: beatPlayer,
      fresh,
      settings,
      esc,
      header,
      open: openModal,
      get: dbGet,
      put: dbPut,
      download,
      toast,
      refresh: () => detectedRefresh,
      changed: () => {
        drawDirty = true;
        save();
      },
      commit: async (value) => {
        pause();
        session.settings = validateSession({ ...session, settings: value }).settings;
        applyTheme();
        applyDeviceLayout();
        rebuildCaches();
        syncUI();
        drawTimeline();
        save();
      },
    });
    $('snap').innerHTML = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64]
      .map((n) => `<option value="${n}">1 / ${n}</option>`)
      .join('');
    applyTheme();
    rebuildCaches();
    ready = true;
    selection = new Set((session.view.selection || []).filter((id) => allEntries().some((n) => n.id === id)));
    clipboard = Array.isArray(session.clipboard) ? session.clipboard : [];
    setTool(
      ['tap', 'hold', 'select', 'erase', 'fake', 'slide'].includes(session.view.tool)
        ? session.view.tool
        : 'tap',
    );
    syncUI();
    await loadChartAssets();
    if (fresh || migrated) await persistAssets().catch(() => toast('音乐缓存暂不可用，本次仍可编辑与导出'));
    flushSave();
    $('boot').hidden = true;
    viewBottom();
    drawEditor();
    drawTimeline();
    if (migrated) toast('已恢复旧版编辑数据，并迁移键位与偏移规则');
    if (!audioBuffer && chart().audioName) toast('对应音乐未在缓存中找到，请重新导入音乐');
    nativeDirty.add(session.activeSongId);
    probeRefreshRate();
    requestAnimationFrame(frame);
  } catch (e) {
    console.error('Studio startup', e);
    $('bootMessage').textContent = '启动未完成：' + e.message + '。现有缓存未清除。';
    $('bootRetry').hidden = false;
    $('bootRetry').textContent = '重试';
    $('bootRetry').onclick = boot;
  } finally {
    bootRunning = false;
  }
}
/* V3 workspace, settings, rational beat UI, and local packaging. */
const activeSong = () => session.songs.find((s) => s.id === session.activeSongId);
function beatLabel(value, continuous = false) {
  if (!Number.isFinite(value)) return '—';
  const n = continuous ? Math.round(value * 64) / 64 : value,
    tuple = '[' + C.beatParts(n).join(',') + ']';
  return settings().beatFormat === 'tuple'
    ? tuple
    : settings().beatFormat === 'decimal'
      ? value.toFixed(continuous ? 3 : 4)
      : tuple + ' · ' + value.toFixed(continuous ? 2 : 4);
}
function inputBeat(id) {
  return C.parseBeat($(id).value);
}
function beatInput(value, id, label = '拍数') {
  return `<label class="field">${label}<input id="${id}" type="text" inputmode="text" value="[${C.beatParts(value).join(',')}]" required placeholder="[110,0,4]"></label>`;
}
function updateSongTitles() {
  $$('[data-song-title]').forEach((el) => {
    const s = session.songs.find((s) => s.id === el.dataset.songTitle);
    if (s) el.textContent = s.song.title;
  });
}
function renderLibrary() {
  DCProject.sync(session);
  const signature =
    JSON.stringify(
      session.songs.map((s) => [
        s.id,
        s.song.title,
        s.expanded,
        s.activeChartId,
        s.chartExpanded,
        s.charts.map((c) => [
          c.id,
          c.name,
          c.level,
          c.tier,
          c.mode,
          c.rec?.status,
          c.rec ? DCRecCore.unresolved(c).length : 0,
          c.notes.length,
          c.shownotes?.length,
          chartUnits(c),
          c.notes.filter(C.isFake).length,
        ]),
      ]),
    ) + session.activeSongId;
  if (signature === librarySignature) return;
  librarySignature = signature;
  const songControls = $('songControls'),
    chartControls = $('chartControls');
  $('formStaging').append(songControls, chartControls);
  $('songTotal').textContent = session.songs.length;
  $('songLibrary').innerHTML = session.songs
    .map(
      (s) =>
        `<section class="song-card ${s.id === session.activeSongId ? 'selected' : ''}" role="option" aria-selected="${s.id === session.activeSongId}"><div class="song-card-header"><button data-song-select="${esc(s.id)}" class="song-select"><i class="radio-dot"></i><span data-song-title="${esc(s.id)}">${esc(s.song.title)}</span><small>${s.charts.length} 谱</small></button><button data-song-toggle="${esc(s.id)}" aria-label="展开或收起 ${esc(s.song.title)}" aria-expanded="${s.expanded}">${s.expanded ? '⌄' : '›'}</button><button class="library-delete" data-song-delete="${esc(s.id)}" title="删除本地歌曲与缓存" aria-label="删除歌曲 ${esc(s.song.title)}">×</button></div><div class="song-card-body" data-song-body="${esc(s.id)}" ${s.expanded ? '' : 'hidden'}>${s.id === session.activeSongId ? '<div id="activeSongDock"></div>' : `<div class="inactive-charts">${s.charts.map((c) => `<button data-other-chart="${esc(c.id)}" data-parent-song="${esc(s.id)}">${C.LEVELS[c.tier].name} · Lv.${c.level}${c.mode === 'show' ? ' <em class="show-plus">SHOW+</em>' : ''}</button>`).join('')}</div>`}</div></section>`,
    )
    .join('');
  $('activeSongDock').append(songControls);
  const current = chart();
  $('chartList').innerHTML = session.charts
    .map(
      (c) =>
        `<div class="difficulty-row ${c.id === current.id ? 'selected' : ''}" style="--tier:${C.LEVELS[c.tier].color}"><div class="difficulty-heading"><button data-chart="${esc(c.id)}" class="difficulty-select" role="radio" aria-checked="${c.id === current.id}"><i class="radio-dot"></i><span>${esc(c.name)}<small>${c.mode === 'show' ? '秀谱 · ' : ''}${C.LEVELS[c.tier].name} · ${esc(String(chartUnits(c)))} 物量 / ${c.mode === 'show' ? c.showStats.fake : c.notes.filter(C.isFake).length} 假键</small></span>${c.rec?.status === 'pending' ? '<em class="rec-badge">REC</em>' : ''}${c.mode === 'show' ? '<em class="show-plus">SHOW+</em>' : ''}<b>${c.level}</b></button><button data-chart-expand="${esc(c.id)}" aria-label="展开或隐藏难度设置" aria-expanded="${c.id === current.id && activeSong().chartExpanded[c.id] !== false}">${c.id === current.id && activeSong().chartExpanded[c.id] !== false ? '⌄' : '›'}</button><button class="library-delete" data-chart-delete="${esc(c.id)}" title="删除本地难度" aria-label="删除难度 ${esc(c.name)}">×</button></div>${c.id === current.id ? '<div id="activeChartDock"></div>' : ''}</div>`,
    )
    .join('');
  $('activeChartDock').append(chartControls);
  chartControls.hidden = activeSong().chartExpanded[current.id] === false;
  $$('[data-song-delete]').forEach((b) => (b.onclick = () => deleteLocalModal(b.dataset.songDelete)));
  $$('[data-chart-delete]').forEach(
    (b) => (b.onclick = () => deleteLocalModal(session.activeSongId, b.dataset.chartDelete)),
  );
  $$('[data-song-select]').forEach((b) => (b.onclick = () => switchSong(b.dataset.songSelect)));
  $$('[data-song-toggle]').forEach(
    (b) =>
      (b.onclick = () => {
        const s = session.songs.find((s) => s.id === b.dataset.songToggle);
        s.expanded = !s.expanded;
        renderLibrary();
        save();
      }),
  );
  $$('[data-chart]').forEach((b) => (b.onclick = () => switchChart(b.dataset.chart)));
  $$('[data-chart-expand]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!mutationAllowed()) return;
        const id = b.dataset.chartExpand,
          alreadyActive = chart().id === id;
        if (!alreadyActive) await switchChart(id);
        activeSong().chartExpanded[id] = alreadyActive ? activeSong().chartExpanded[id] === false : true;
        renderLibrary();
        save();
      }),
  );
  $$('[data-other-chart]').forEach(
    (b) =>
      (b.onclick = async () => {
        await switchSong(b.dataset.parentSong);
        await switchChart(b.dataset.otherChart);
      }),
  );
}
function mergeSongsModal() {
  if (!mutationAllowed()) return;
  if (session.songs.length < 2) {
    toast('先加载两组本地歌曲，再合并其经典 / 秀谱难度');
    return;
  }
  const target = activeSong(),
    options = session.songs.filter((s) => s.id !== target.id);
  openModal(
    header('合并本地谱面分组') +
      `<div class="modal-content"><p class="modal-copy">保留“${esc(target.song.title)}”作为大类，将另一组全部经典 / 秀谱难度及媒体移入。操作可撤销；建议先导出 ZIP。</p><label class="field">要移入的本地歌曲<select id="mergeSourceSong">${options.map((s) => `<option value="${esc(s.id)}">${esc(s.song.title)} · ${s.charts.length} 谱</option>`).join('')}</select></label><div class="modal-actions"><button data-close>取消</button><button id="confirmMergeSongs" class="primary">确认合并</button></div></div>`,
  );
  $('confirmMergeSongs').onclick = async () => {
    if (!mutationAllowed()) return;
    const sourceId = $('mergeSourceSong').value;
    try {
      pause();
      cancelAnalysis();
      const result = DCProject.mergeSongs(session, assets, target.id, sourceId);
      deletionBusy = true;
      await writeChain.catch(() => {});
      await dbPut([
        ['assets', [...result.assets]],
        ['session', result.project],
        ['package:' + sourceId, null],
        ['package:' + target.id, null],
      ]);
      beforeChange();
      session = result.project;
      assets = result.assets;
      libraryRevision++;
      nativeDirty.add(target.id);
      nativeDirty.delete(sourceId);
      deletionBusy = false;
      librarySignature = '';
      selection.clear();
      audioBuffer = null;
      loadedAudioName = '';
      analysis = null;
      position = session.view.position || 0;
      rebuildCaches();
      await loadChartAssets();
      changed();
      $('modal').close();
      toast('经典与秀谱已合为同一歌曲分组，可撤销');
    } catch (error) {
      deletionBusy = false;
      toast('合并失败：' + error.message);
    }
  };
}
async function switchSong(id) {
  DCShowEdit.cancel();
  drag = null;
  if (id === session.activeSongId) return;
  if (!mutationAllowed()) return;
  pause();
  cancelAnalysis();
  DCProject.sync(session);
  DCProject.activate(session, id);
  position = session.view.position || 0;
  selection.clear();
  clipboard = [];
  audioBuffer = null;
  loadedAudioName = '';
  analysis = null;
  gridSignature = '';
  librarySignature = '';
  activeSong().expanded = true;
  rebuildCaches();
  syncUI();
  await loadChartAssets();
  save();
}
function deviceKind() {
  if (session?.settings.deviceMode && session.settings.deviceMode !== 'auto')
    return session.settings.deviceMode;
  const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0,
    ua = navigator.userAgent,
    tablet = /iPad|Tablet/i.test(ua) || (touch && Math.min(screen.width, screen.height) >= 600);
  return tablet ? 'tablet' : touch && Math.min(screen.width, screen.height) < 600 ? 'phone' : 'pc';
}
function applyDeviceLayout() {
  const device = deviceKind();
  document.documentElement.dataset.device = device;
  document.documentElement.dataset.mobilePanel = settings().mobilePanel || 'editor';
  document.documentElement.dataset.orientation =
    device === 'tablet' ? 'landscape' : innerWidth < innerHeight ? 'portrait' : 'landscape';
  $('shortcutHint').hidden = device !== 'pc' && !settings().mobileShortcuts;
  $$('[data-mobile-tab]').forEach((b) =>
    b.classList.toggle('active', b.dataset.mobileTab === settings().mobilePanel),
  );
  document.removeEventListener('keydown', keyboardHandler);
  if (device === 'pc' || settings().mobileShortcuts) document.addEventListener('keydown', keyboardHandler);
  fitLiveStage();
}
function syncExtraUI() {
  if (!session) return;
  const p = settings();
  $('fpsCounter').hidden = !p.showFps;
  $('timelineZoom').value = p.timelineZoom;
  $('timelineZoomValue').textContent = p.timelineZoom + '%';
  $('timelinePan').value = p.timelinePan;
  $('timelinePan').disabled = p.timelineZoom <= 100;
  normalizeFrequencyRange();
}
function normalizeFrequencyRange(changed) {
  if (!session) return;
  const bounds = analysis?.frequencyBounds || {
      min: 20,
      max: audioBuffer ? audioBuffer.sampleRate / 2 : 22050,
    },
    audioKey = activeSong().id + chart().audioName;
  if (analysis && frequencyAudioKey !== audioKey) {
    frequencyAudioKey = audioKey;
    settings().freqLow = activeSong().frequencyRange?.low ?? bounds.min;
    settings().freqHigh = activeSong().frequencyRange?.high ?? bounds.max;
  }
  const lo = Math.max(1, Math.floor(bounds.min)),
    hi = Math.ceil(bounds.max);
  for (const id of ['freqLow', 'freqHigh']) {
    $(id).min = lo;
    $(id).max = hi;
    settings()[id] = C.clamp(+settings()[id], lo, hi);
  }
  if (settings().freqLow > settings().freqHigh) {
    if (changed === 'freqLow') settings().freqHigh = settings().freqLow;
    else settings().freqLow = settings().freqHigh;
  }
  for (const id of ['freqLow', 'freqHigh']) $(id).value = settings()[id];
  $('frequencyRangeValue').textContent =
    Math.round(settings().freqLow) + '—' + Math.round(settings().freqHigh) + ' Hz';
  $('frequencyBounds').textContent = `本音频有效频谱边界 ${lo}—${hi} Hz`;
  if (changed) activeSong().frequencyRange = { low: settings().freqLow, high: settings().freqHigh };
}
function refreshGridOnsets() {
  if (!analysis || !session) return;
  normalizeFrequencyRange();
  const ch = chart(),
    s = settings(),
    key = JSON.stringify([
      ch.id,
      ch.bpm,
      ch.timings,
      ch.offset,
      ch.audioBeat,
      s.freqLow,
      s.freqHigh,
      s.sensitivity,
      analysis.duration,
    ]);
  if (gridSignature === key && analysis.gridOnsets) return;
  gridSignature = key;
  analysis.gridOnsets = DCRhythm.gridOnsets(ch, analysis, s);
  normalizeFrequencyRange();
}
function onsetListModal() {
  if (!analysis) {
    toast('请先分析音频');
    return;
  }
  refreshGridOnsets();
  const points = analysis.gridOnsets || [];
  openModal(
    header('自动采音候选 · 分拍定位') +
      `<div class="modal-content"><p class="modal-copy">优先 1/1、1/2、1/4 网格，其次 1/8 及更密细分；1/3、1/6 需要片段内多点支持。标记是候选，BPM / Offset 不准时应先校准。点击时间定位。</p><div class="node-scroll onset-table"><table><thead><tr><th>分拍 [大拍,分子,分母]</th><th>音频时间</th><th>误差</th><th>类型</th></tr></thead><tbody>${points
        .slice(0, 3000)
        .map(
          (o) =>
            `<tr><td>${o.label}</td><td><button data-onset-time="${o.time}">${fmt(o.time, true)}</button></td><td>${o.errorMs.toFixed(1)} ms</td><td>${o.kind}</td></tr>`,
        )
        .join(
          '',
        )}</tbody></table></div><p class="field-hint">${points.length} 个候选；分拍坐标例如 [128,3,8] 表示第 128 拍第 3 条 1/8 线。</p></div>`,
  );
  $$('[data-onset-time]').forEach(
    (b) =>
      (b.onclick = () => {
        seek(+b.dataset.onsetTime, true);
        $('modal').close();
      }),
  );
}
function renderBPMList() {
  const ch = chart();
  $('bpmList').innerHTML = [{ beat: 0, bpm: ch.bpm }, ...ch.timings]
    .map(
      (n) =>
        `<div class="bpm-list-row"><button data-bpm-edit="${n.beat}" title="修改 BPM">${beatLabel(n.beat)}<b>${n.bpm}</b></button><button data-bpm-seek="${n.beat}">${fmt(Math.max(0, C.beatToTime(ch, n.beat)), true)}</button></div>`,
    )
    .join('');
  $$('[data-bpm-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        if (!mutationAllowed()) return;
        timingModal();
        $('tempoBeat').value = '[' + C.beatParts(+b.dataset.bpmEdit).join(',') + ']';
        $('tempoBpm').value = bpmAt(+b.dataset.bpmEdit);
      }),
  );
  $$('[data-bpm-seek]').forEach((b) => (b.onclick = () => seek(C.beatToTime(ch, +b.dataset.bpmSeek), true)));
  $('timingDraftBtn').hidden = !session.timingDraft;
}
function timingModal() {
  const ch = chart(),
    current = Math.max(0, Math.round(C.timeToBeat(ch, position) * settings().snap) / settings().snap);
  openModal(
    header('BPMList与变速设定') +
      `<div class="modal-content"><p class="modal-copy">支持 MC 大拍数组输入，例如 [110,0,4]、[128,3,8]。BPMList 决定节拍时间；实际流速 = 基础流速 × Effect.scroll，不额外乘 BPM 比值。负倍率与停流保留。</p><div class="timing-section"><h4>BPMList</h4><div class="node-scroll">${[{ beat: 0, bpm: ch.bpm }, ...ch.timings].map((n) => `<div class="timing-row"><button data-tempo-edit="${n.beat}">${beatLabel(n.beat)}</button><b>${n.bpm} BPM</b>${n.beat ? `<button data-tempo-remove="${n.beat}">×</button>` : '<small>初始</small>'}</div>`).join('')}</div><form id="tempoForm" class="inline-fields">${beatInput(current, 'tempoBeat', '生效拍')}<label class="field">BPM<input id="tempoBpm" type="number" min="0.01" max="2000" step="any" value="${bpmAt(current)}" required></label><button type="submit">添加 / 更新</button></form><h4>Effect.scroll</h4><div class="node-scroll">${
        ch.effects
          .filter((e) => 'scroll' in e)
          .map(
            (e) =>
              `<div class="timing-row"><button data-effect-edit="${C.beatValue(e.beat)}">${beatLabel(C.beatValue(e.beat))}</button><b>× ${e.scroll}</b><button data-effect-remove="${C.beatValue(e.beat)}">×</button></div>`,
          )
          .join('') || '<p class="field-hint">没有节点，倍率为 1。</p>'
      }</div><form id="effectForm" class="inline-fields">${beatInput(current, 'effectBeat', '生效拍')}<label class="field">倍率<input id="effectScroll" type="number" step="any" value="1" required></label><button type="submit">添加 / 更新</button></form></div></div>`,
  );
  $$('[data-tempo-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        $('tempoBeat').value = '[' + C.beatParts(+b.dataset.tempoEdit).join(',') + ']';
        $('tempoBpm').value = bpmAt(+b.dataset.tempoEdit);
      }),
  );
  $$('[data-effect-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        $('effectBeat').value = '[' + C.beatParts(+b.dataset.effectEdit).join(',') + ']';
        $('effectScroll').value = ch.effects.find(
          (e) => C.beatValue(e.beat) === +b.dataset.effectEdit,
        ).scroll;
      }),
  );
  $$('[data-tempo-remove]').forEach(
    (b) =>
      (b.onclick = () => {
        pause();
        beforeChange();
        ch.timings = ch.timings.filter((n) => n.beat !== +b.dataset.tempoRemove);
        changed();
        timingModal();
      }),
  );
  $$('[data-effect-remove]').forEach(
    (b) =>
      (b.onclick = () => {
        pause();
        beforeChange();
        ch.effects = ch.effects
          .map((e) => {
            if (C.beatValue(e.beat) === +b.dataset.effectRemove) {
              const v = C.clone(e);
              delete v.scroll;
              return v;
            }
            return e;
          })
          .filter((e) => Object.keys(e).length > 1);
        changed();
        timingModal();
      }),
  );
  $('tempoForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      const beat = inputBeat('tempoBeat'),
        bpm = +$('tempoBpm').value;
      if (beat < 0 || !(bpm > 0 && bpm <= 2000)) throw Error('请输入有效 BPM 与非负拍数');
      pause();
      beforeChange();
      if (beat === 0) ch.bpm = bpm;
      else {
        ch.timings = ch.timings.filter((n) => Math.abs(n.beat - beat) > 1e-8);
        ch.timings.push({ beat, bpm });
        ch.timings.sort((a, b) => a.beat - b.beat);
      }
      changed();
      timingModal();
    } catch (err) {
      toast(err.message);
    }
  };
  $('effectForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      const beat = inputBeat('effectBeat'),
        scroll = +$('effectScroll').value;
      if (beat < 0 || !Number.isFinite(scroll)) throw Error('请输入有效拍数与流速倍率');
      pause();
      beforeChange();
      const existing = ch.effects.find((n) => Math.abs(C.beatValue(n.beat) - beat) < 1e-8);
      if (existing) existing.scroll = scroll;
      else ch.effects.push({ beat: C.beatArray(beat), scroll });
      ch.effects.sort((a, b) => C.beatValue(a.beat) - C.beatValue(b.beat));
      changed();
      timingModal();
    } catch (err) {
      toast(err.message);
    }
  };
}
function timelineView() {
  const duration = totalSeconds(),
    span = duration / (settings().timelineZoom / 100),
    start = C.clamp(settings().timelinePan / 1000, 0, 1) * (duration - span);
  return { duration, span, start, end: start + span };
}
function drawTimeline() {
  if (!ready) return;
  const { c, w, h } = setupCanvas($('timelineCanvas')),
    s = settings(),
    v = timelineView(),
    x = (t) => ((t - v.start) / v.span) * w,
    rows = s.sections ? 20 : s.repeats ? 9 : 0,
    cy = rows + (h - rows - 8) / 2;
  c.clearRect(0, 0, w, h);
  if (analysis) {
    if (s.sections || s.repeats)
      for (const sec of analysis.sections) {
        if (sec.end < v.start || sec.start > v.end) continue;
        const a = Math.max(0, x(sec.start)),
          b = Math.min(w, x(sec.end)),
          top = s.sections && sec.kind === 'chorus' ? 10 : 0;
        c.fillStyle = sec.color;
        c.globalAlpha = 0.45;
        c.fillRect(a, top, b - a - 1, 8);
        c.globalAlpha = 1;
        c.fillStyle = palette.text;
        c.font = '7px sans-serif';
        if (b - a > 26)
          c.fillText(s.sections ? (sec.kind === 'chorus' ? '副歌' : '主歌') : '', a + 2, top + 7);
        if (s.repeats && sec.repeat) {
          c.fillStyle = '#e8c87b';
          c.fillText(sec.repeat, Math.max(a, b - 10), top + 7);
        }
      }
    if (s.waveform || s.frequency)
      for (let px = 0; px < w; px += 2) {
        const t = v.start + (px / w) * v.span,
          f = analysis.frames[Math.min(analysis.frames.length - 1, Math.floor(t / analysis.hop))];
        if (!f) continue;
        const value = C.clamp(
            (s.frequency ? bandAmplitude(f) * 3.2 : f.rms * 2.4) * 10 ** (s.waveGain / 20),
            0.01,
            1,
          ),
          hh = value * (h - rows - 10);
        c.fillStyle = t < position ? palette.accent : palette.strongline;
        c.fillRect(px, cy - hh / 2, 1, hh);
      }
    if (s.onsets) {
      c.fillStyle = '#d0b874';
      for (const o of analysis.gridOnsets || [])
        if (o.time >= v.start && o.time <= v.end) {
          c.globalAlpha = o.strength;
          c.fillRect(x(o.time), h - 4, 1, 4);
        }
      c.globalAlpha = 1;
    }
  }
  const pos = x(position);
  if (pos >= 0 && pos <= w) {
    c.fillStyle = palette.accent;
    c.fillRect(pos, 0, 1, h);
  }
  const ticks = setupCanvas($('timeTicksCanvas'));
  ticks.c.clearRect(0, 0, ticks.w, ticks.h);
  const ideal = v.span / Math.max(2, w / 75),
    steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800],
    step = steps.find((n) => n >= ideal) || 3600;
  ticks.c.font = '8px monospace';
  ticks.c.fillStyle = palette.muted;
  ticks.c.strokeStyle = palette.gridline;
  for (let t = Math.ceil(v.start / step) * step; t <= v.end + 0.0001; t += step) {
    const px = ((t - v.start) / v.span) * ticks.w;
    ticks.c.beginPath();
    ticks.c.moveTo(px, 0);
    ticks.c.lineTo(px, 4);
    ticks.c.stroke();
    ticks.c.fillText(fmt(t, step < 1), Math.min(ticks.w - 42, Math.max(0, px + 2)), 14);
  }
}
function updatePreloadStatus(index = 0, notes = 0, textures = 0, text) {
  if (!session) return;
  const values = { index, notes, skin: textures };
  $$('[data-preload-part]').forEach((el) => {
    el.style.setProperty('--loaded', (values[el.dataset.preloadPart] || 0) * 100 + '%');
  });
  $('preloadText').textContent =
    text || (settings().preload === 'off' ? '预加载关闭 · 按需读取' : '谱面已修改 · 等待重新加载');
}
async function preparePreview() {
  if (settings().preload === 'off' || (detectedRefresh && detectedRefresh < 100)) {
    updatePreloadStatus();
    return;
  }
  if (preloadPromise) return preloadPromise;
  const index = previewIndex,
    generation = preloadGeneration,
    start = settings().preload === 'all' ? minTime() : Math.max(minTime(), position - 10),
    end = settings().preload === 'all' ? totalSeconds() : Math.min(totalSeconds(), position + 10),
    job = async () => {
      if (settings().preload === 'near')
        for (const key of index.buckets.keys())
          if (key < Math.floor(start * 4) || key > Math.ceil(end * 4)) index.buckets.delete(key);
      updatePreloadStatus(1, 0, 0, '加载谱面索引…');
      await index.preload(
        start,
        end,
        async () => {
          await new Promise((r) => setTimeout(r, 0));
          if (generation !== preloadGeneration) throw Error('谱面已变更，重新加载预览缓存');
        },
        (p) => updatePreloadStatus(1, p, 0, `谱面 ${Math.round(p * 100)}% · ${fmt(start)}—${fmt(end)}`),
      );
      if (showEngine) {
        const result = await DCShowPreview.loadSprites();
        if (generation !== preloadGeneration) throw Error('秀谱已切换，预览缓存已失效');
        updatePreloadStatus(
          1,
          1,
          0,
          '官方默认素材 ' + result.loaded + '/' + result.total + ' · 正在加载当前皮肤特效…',
        );
      }
      const names = DCPreview.skinFrames(skin);
      let i = 0;
      for (const name of names) {
        if (generation !== preloadGeneration) throw Error('谱面变更，缓存需要重新加载');
        await skin.frame(name);
        i++;
        if (i % 8 === 0) {
          updatePreloadStatus(1, 1, i / names.length, `图集 / 打击帧 ${i}/${names.length}`);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      preloadedWindow = { start, end, generation };
      updatePreloadStatus(1, 1, 1, `已加载：索引、音符与皮肤 · ${fmt(start)}—${fmt(end)}`);
    };
  preloadPromise = job().finally(() => (preloadPromise = null));
  return preloadPromise;
}
function probeRefreshRate() {
  const values = [],
    started = performance.now();
  let last = 0;
  function sample(t) {
    if (document.hidden) {
      requestAnimationFrame(sample);
      return;
    }
    if (last && t - last < 100) values.push(t - last);
    last = t;
    if (values.length < 75 && performance.now() - started < 6500) {
      requestAnimationFrame(sample);
      return;
    }
    if (!values.length) values.push(1000 / 60);
    values.sort((a, b) => a - b);
    detectedRefresh = Math.round(1000 / values[Math.floor(values.length * 0.2)]);
    if (detectedRefresh < 100 && settings().preload !== 'off') {
      settings().preload = 'off';
      updatePreloadStatus();
      save();
    }
  }
  requestAnimationFrame(sample);
}
function settingsModal() {
  DCWebSettings.open();
}
function renderMarkdown(text) {
  return DCDocs.render(text);
}
async function docsModal(file, title) {
  openModal(
    header(title) +
      `<div class="modal-content markdown-body" id="docsBody" data-file="${esc(file)}">正在读取 ${esc(file)}…</div>`,
  );
  try {
    const response = await fetch(file, { cache: 'no-cache' });
    if (!response.ok) throw Error('文档读取失败，请重试');
    const text = await response.text();
    if ($('docsBody')?.dataset.file !== file) return;
    $('docsBody').innerHTML =
      renderMarkdown(text) +
      `<p><a href="${esc(file)}" target="_blank" rel="noopener">打开原始 Markdown 文件 ↗</a></p>`;
    if (file === 'LEGAL.md') {
      const box = document.createElement('div');
      box.className = 'storage-estimate';
      box.textContent = '正在查询当前来源的浏览器存储用量…';
      $('docsBody').prepend(box);
      try {
        const value = await navigator.storage?.estimate();
        if (!box.isConnected) return;
        box.textContent = value
          ? `当前来源已用约 ${((value.usage || 0) / 1048576).toFixed(1)} MB / 浏览器配额约 ${((value.quota || 0) / 1048576).toFixed(0)} MB。配额会变化，不表示已使用的内容都能永久保留。`
          : '当前浏览器不提供来源存储用量统计。';
      } catch {
        box.textContent = '浏览器暂无法查询存储用量；请在浏览器网站设置中查看。';
      }
    }
  } catch (e) {
    if ($('docsBody')?.dataset.file === file) $('docsBody').textContent = e.message;
  }
}
function songAssets(item) {
  const prefix = item.assetPrefix || '',
    others = session.songs.filter((s) => s.id !== item.id && s.assetPrefix).map((s) => s.assetPrefix);
  return [...assets]
    .filter(([key]) => key.startsWith(prefix) && (prefix || !others.some((p) => key.startsWith(p))))
    .map(([key, value]) => [key.slice(prefix.length), value]);
}
function assetRecord(name, ch = chart()) {
  const scoped = new Map(songAssets(activeSong())),
    dir = (ch.filename || '').includes('/') ? ch.filename.slice(0, ch.filename.lastIndexOf('/') + 1) : '';
  return (
    scoped.get(dir + name) ||
    scoped.get(name) ||
    [...scoped].find(([key]) => key.split('/').pop() === name?.split('/').pop())?.[1]
  );
}
function safeName() {
  return DCProject.fileName(session.song.title);
}
function songEntries(item, charts = item.charts, folder = '', format = 'zip') {
  const files = [],
    used = new Set(),
    shows = charts.filter((ch) => ch.mode === 'show'),
    classic = charts.filter((ch) => ch.mode !== 'show');
  if (format === 'mcz')
    classic.push(
      ...shows.map(
        (ch) =>
          DCShow.classicProjection(DCShow.fromCarrier(ch), {
            name: ch.name + ' · 经典投影',
            creator: ch.creator,
          }).chart,
      ),
    );
  else if (shows.length) {
    const showFiles = DCShow.packageEntries(item.song, shows, folder);
    files.push(...showFiles);
    for (const f of showFiles) used.add(f.name.slice(folder.length));
  }
  for (const ch of classic) {
    let name = ch.filename || 'chart-' + ch.id.slice(0, 8) + '.mc';
    if (!/\.mc$/i.test(name)) name = name.replace(/\.[^.]*$/, '') + '.mc';
    if (used.has(name)) name = 'chart-' + ch.id.slice(0, 8) + '.mc';
    used.add(name);
    files.push({
      name: folder + name,
      data: new TextEncoder().encode(JSON.stringify(C.toMC(ch, item.song), null, 2)),
    });
  }
  for (const [name, value] of songAssets(item))
    if (
      !/\.mc$/i.test(name) &&
      !used.has(name) &&
      !['dc-library.json', 'dc-show.json'].includes(name) &&
      !/^show-\d+-\d+\.json$/i.test(name)
    )
      files.push({ name: folder + name, data: value.data });
  return files;
}
function scheduleNativeCache() {
  if (!nativeDirty.size || playing || nativeCacheRunning) return;
  clearTimeout(nativeCacheTimer);
  nativeCacheTimer = setTimeout(async () => {
    nativeCacheRunning = true;
    const ids = [...nativeDirty],
      revision = libraryRevision;
    for (const id of ids) {
      if (revision !== libraryRevision) break;
      nativeDirty.delete(id);
      const item = session.songs.find((s) => s.id === id);
      if (!item) continue;
      try {
        DCProject.sync(session);
        const blob = C.zipStore(songEntries(item));
        await dbPut([
          [
            'package:' + id,
            {
              format: 'zip',
              name: DCProject.fileName(item.song.title) + '-' + DCProject.timestamp() + '.zip',
              blob,
              updatedAt: Date.now(),
            },
          ],
        ]);
        $('saveState').textContent = '已自动保存 · ZIP 已同步';
      } catch (e) {
        $('saveState').textContent = '编辑已保存 · ZIP 缓存异常';
        console.warn('Native ZIP cache', e);
      }
    }
    nativeCacheRunning = false;
    if (nativeDirty.size) scheduleNativeCache();
  }, 1000);
}
function deleteLocalModal(songId, chartId = null) {
  if (!mutationAllowed()) return;
  DCProject.sync(session);
  const item = session.songs.find((s) => s.id === songId),
    ch = chartId ? item?.charts.find((c) => c.id === chartId) : null;
  if (!item || (chartId && !ch)) {
    toast('删除目标已不存在');
    return;
  }
  const whole = !chartId || item.charts.length === 1,
    title = whole ? item.song.title : ch.name;
  openModal(
    header(whole ? '删除本地歌曲' : '删除本地谱面难度') +
      `<div class="modal-content"><p class="modal-copy">确定删除 <strong>${esc(title)}</strong>？</p><p>${whole ? '将移除这首歌曲的所有难度、媒体、原生 ZIP 缓存和不再共用的采音缓存。' : '将移除这个难度，并更新歌曲 ZIP 缓存。其他难度仍引用的音乐与背景会保留。'}</p>${chartId && whole ? '<p class="notice">这是歌曲的最后一个难度，删除后会一并移除该歌曲。</p>' : ''}<p class="field-hint">为释放内存并避免撤销恢复已删除内容，本机编辑撤销 / 重做历史也会清空。此操作不能撤销，不影响官方商店、背包、账号和配方模板。删除最后一首歌曲后会留下一个无媒体的空白工作区。</p><button id="deleteLocalBackup">先下载此范围的 ZIP 备份</button><label class="check-line"><input id="deleteLocalSaved" type="checkbox"> 我已保存需要的内容，了解本机删除后不能撤销。</label><div class="modal-actions"><button data-close>取消，继续编辑</button><button id="deleteLocalConfirm" class="danger-text" disabled>确认删除并释放缓存</button></div><p id="deleteLocalState" role="status"></p></div>`,
  );
  $('deleteLocalSaved').onchange = () => {
    $('deleteLocalConfirm').disabled = !$('deleteLocalSaved').checked;
  };
  $('deleteLocalBackup').onclick = () => {
    try {
      download(
        C.zipStore(songEntries(item, ch ? [ch] : item.charts)),
        DCProject.fileName(item.song.title) + '-' + DCProject.timestamp() + '.zip',
      );
    } catch (err) {
      toast('备份未完成：' + err.message);
    }
  };
  $('deleteLocalConfirm').onclick = async () => {
    if (!$('deleteLocalSaved').checked || !mutationAllowed()) return;
    deletionBusy = true;
    libraryRevision++;
    pause();
    cancelAnalysis();
    clearTimeout(saveTimer);
    clearTimeout(nativeCacheTimer);
    $$('#modal button,#modal input').forEach((el) => (el.disabled = true));
    $('deleteLocalState').textContent = '正在删除本地文件与关联缓存…';
    try {
      await writeChain.catch(() => {});
      const plan = DCLocalLibrary.plan(session, assets, { songId, chartId });
      plan.project.savedAt = Math.max(Date.now(), (session.savedAt || 0) + 1);
      plan.project.clipboard = [];
      plan.project.view.selection = [];
      const d = await db();
      await new Promise((resolve, reject) => {
        const tx = d.transaction('store', 'readwrite'),
          store = tx.objectStore('store');
        store.put(plan.project, 'session');
        store.put([...plan.assets], 'assets');
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          const key = String(c.key);
          if (
            plan.packageIds.some((id) => key === 'package:' + id) ||
            plan.analysisPrefixes.some((prefix) => key.startsWith(prefix))
          )
            c.delete();
          c.continue();
        };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || Error('缓存删除已中断'));
      });
      session = plan.project;
      assets = plan.assets;
      history = [];
      future = [];
      selection.clear();
      clipboard = [];
      pendingTiming = null;
      timingOrigin = null;
      for (const id of [...nativeDirty]) if (!session.songs.some((s) => s.id === id)) nativeDirty.delete(id);
      if (!plan.whole) nativeDirty.add(songId);
      librarySignature = '';
      gridSignature = '';
      if (plan.activeChanged) {
        position = +session.view.position || 0;
        audioBuffer = null;
        loadedAudioName = '';
        analysis = null;
        frequencyAudioKey = '';
        backgroundImage?.close?.();
        backgroundImage = null;
        if (coverObjectURL) {
          URL.revokeObjectURL(coverObjectURL);
          coverObjectURL = null;
        }
      }
      try {
        localStorage.setItem('dc-studio-session-v2', JSON.stringify(session));
      } catch {}
      rebuildCaches();
      syncUI();
      if (plan.activeChanged) await loadChartAssets();
      else if (audioBuffer && !analysis) runAnalysis(false).catch(() => {});
      $('modal').close();
      toast(
        (plan.whole ? '歌曲及本机缓存已删除' : '难度已删除，其他难度保留') +
          (plan.mediaBytes ? ' · 移除媒体约 ' + (plan.mediaBytes / 1048576).toFixed(1) + ' MB' : ''),
      );
    } catch (err) {
      if ($('deleteLocalState')) $('deleteLocalState').textContent = '删除未完成：' + err.message;
      $$('#modal button,#modal input').forEach((el) => (el.disabled = false));
    } finally {
      deletionBusy = false;
      flushSave();
    }
  };
}
$('modal').addEventListener('cancel', (e) => {
  if (deletionBusy) e.preventDefault();
});
function exportModal() {
  if (!mutationAllowed()) return;
  DCProject.sync(session);
  openModal(
    header('导出谱面包') +
      `<div class="modal-content"><p class="modal-copy">ZIP 是本网页的通用格式，保留假键与 MCZ 原有的谱面 / 音乐 / 背景结构。MCZ 供 Malody 使用；TXT 供舞立方机台使用。</p><form id="packageExportForm"><div class="two-fields"><label class="field">格式<select id="exportFormat"><option value="zip">① ZIP · 网页原生格式（默认）</option><option value="mcz">② MCZ · Malody 格式</option><option value="txt">③ TXT · 舞立方机台包</option></select></label><label class="field">导出范围<select id="exportScope"><option value="song">当前歌曲 · 全部难度</option><option value="chart">当前难度</option><option value="library">歌曲库 · 全部歌曲</option></select></label></div><label class="check-line" id="txtMergeLabel"><input id="txtMerge" type="checkbox" checked> 合并同类项：同起同止的双押 / 多押显示黄键</label><p id="txtExportInfo" class="field-hint" hidden>TXT 按基准 BPM 折算实际时刻：经典保留 2 位小数，秀谱最多 8 位，滑条续段保持相邻。所有 TXT 一次打包并附带回读 JSON；JSON 不上传至机台。TXT 不含音频与背景，秀谱 SV 默认关闭。</p><div id="showSVOptions" class="notice" hidden><p>舞立方官方秀谱不支持变速。TXT 默认不导出秀谱 SV；需要保留完整 effect 请保存 ZIP。</p><label class="check-line"><input id="forceShowSV" type="checkbox"> 我已了解官方不支持秀谱变速，仍强制输出秀谱 -sv.txt</label></div><p id="multiPressHint" class="field-hint" hidden>提示：本次导出含 3 押或更多同时按键且等级不为 0 的谱面。玩家常用 0 级标识娱乐 / 整活 / 多押谱，请自行确认定级。</p><div id="mczShowWarning" class="notice" hidden><p>当前范围含秀谱。MCZ仅保留外框普通单点/长条及可表达的时间和SV，内框、滑条及旋转会被舍弃；原始数据备份不保证经Malody重存保留。</p><label><input id="acceptShowLoss" type="checkbox"> 我了解并接受经典六键投影损失</label></div><div id="mczFakeWarning" class="notice" hidden><p>当前范围包含假键（0 长度长条）。Malody 不支持这种写法，打开后再保存会覆盖假键配置。</p><label><input id="acceptFakeLoss" type="checkbox"> 我已了解，仍继续导出 MCZ</label></div><div class="modal-actions"><button type="submit" class="primary">准备一个下载包</button></div></form><div class="button-row"><button id="backupWorkspaceJSON">导出编辑状态 JSON（不含媒体）</button></div></div>`,
  );
  $('exportFormat').value = settings().exportFormat || 'zip';
  function selected() {
    return $('exportScope').value === 'library'
      ? session.songs
      : $('exportScope').value === 'chart'
        ? [{ ...activeSong(), charts: [chart()] }]
        : [activeSong()];
  }
  function update() {
    const format = $('exportFormat').value;
    $('showSVOptions').hidden =
      format !== 'txt' || !selected().some((s) => s.charts.some((c) => c.mode === 'show'));
    $('multiPressHint').hidden = !selected().some((s) =>
      s.charts.some((c) => c.level !== 0 && DCShow.hasMultiPress(c)),
    );
    const fake = selected().some((s) =>
      s.charts.some((c) => (c.mode === 'show' ? c.showStats.fake > 0 : c.notes.some(C.isFake))),
    );
    $('txtMergeLabel').hidden = format !== 'txt';
    $('txtExportInfo').hidden = format !== 'txt';
    $('mczFakeWarning').hidden = format !== 'mcz' || !fake;
    $('mczShowWarning').hidden =
      format !== 'mcz' || !selected().some((s) => s.charts.some((c) => c.mode === 'show'));
  }
  for (const id of ['exportFormat', 'exportScope']) $(id).onchange = update;
  update();
  $('packageExportForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      const format = $('exportFormat').value,
        list = selected(),
        scope = $('exportScope').value;
      if (
        format === 'mcz' &&
        list.some((s) =>
          s.charts.some((c) => (c.mode === 'show' ? c.showStats.fake > 0 : c.notes.some(C.isFake))),
        ) &&
        !$('acceptFakeLoss').checked
      ) {
        toast('请先确认 Malody 会覆盖假键的提示');
        return;
      }
      if (
        format === 'mcz' &&
        list.some((s) => s.charts.some((c) => c.mode === 'show')) &&
        !$('acceptShowLoss').checked
      ) {
        toast('请先确认秀谱转换为经典MCZ时会丢失特殊元素');
        return;
      }
      const files = [],
        time = DCProject.timestamp(),
        txtEntries = (item) => {
          const classic = item.charts.filter((c) => c.mode !== 'show'),
            shows = item.charts.filter((c) => c.mode === 'show'),
            out = [];
          if (classic.length)
            out.push(...DCFormats.txtPack(item.song, classic, { merge: $('txtMerge').checked }).files);
          if (shows.length)
            out.push(
              ...DCShow.txtPack(
                DCShow.manifest(item.song, shows),
                songAssets(item).map(([name, value]) => ({ name, data: value.data })),
                { includeSV: $('forceShowSV').checked, merge: $('txtMerge').checked },
              ),
            );
          return out;
        };
      if (format === 'txt') {
        if (list.length === 1) files.push(...txtEntries(list[0]));
        else
          for (const item of list) {
            const prefix = DCProject.fileName(item.song.title) + '-' + item.id.slice(0, 6) + '/';
            files.push(...txtEntries(item).map((f) => ({ ...f, name: prefix + f.name })));
          }
        download(
          C.zipStore(files),
          (scope === 'library' ? '歌曲库' : safeName()) + '-' + time + '-txtpack.zip',
        );
      } else {
        if (list.length === 1) files.push(...songEntries(list[0], list[0].charts, '', format));
        else {
          const manifest = { format: 'dc-library-1', songs: [] };
          for (const item of list) {
            const folder = DCProject.fileName(item.song.title) + '-' + item.id.slice(0, 6) + '/';
            files.push(...songEntries(item, item.charts, folder, format));
            manifest.songs.push({ folder, song: item.song });
          }
          files.push({
            name: 'dc-library.json',
            data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
          });
        }
        download(
          C.zipStore(files),
          (scope === 'library' ? '歌曲库' : safeName()) + '-' + time + '.' + format,
        );
      }
      settings().exportFormat = format;
      save();
      toast('已准备下载包；请点击下载入口保存');
    } catch (err) {
      toast('导出失败：' + err.message);
    }
  };
  $('backupWorkspaceJSON').onclick = () => {
    DCProject.sync(session);
    download(
      JSON.stringify(session, null, 2),
      'DanceCube_Workspace-' + DCProject.timestamp() + '.json',
      'application/json',
    );
  };
}
function text(data) {
  return new TextDecoder().decode(data);
}
function requestTXTparameters(files, title) {
  return new Promise((resolve, reject) => {
    let done = false;
    openModal(
      header('TXT 导入：补充时间参数') +
        `<div class="modal-content"><p class="modal-copy">纯 TXT 没有 BPM、Offset、原始变 BPM 或歌曲资料。请填写转换时使用的基准 BPM 与第一个音符的音频时刻。${esc(title)}</p><form id="txtImportParams"><label class="field">歌曲名<input id="txtImportTitle" value="${esc(title || 'Untitled')}" required></label><div class="two-fields"><label class="field">基准 BPM · 必填<input id="txtImportBpm" type="number" min="0.01" max="2000" step="any" required></label><label class="field">首音符时间 · 秒<input id="txtImportStart" type="number" step="any" value="0" required></label></div><label class="field">谱面类型<select id="txtImportType"><option value="classic">经典 6K</option><option value="show">秀谱（含 A–F / 滑条）</option></select></label><label class="field">等级<input id="txtImportLevel" type="number" min="0" max="100" value="12" required></label><div class="modal-actions"><button type="submit" class="primary">导入 TXT 谱面</button></div></form></div>`,
    );
    const onClose = () => {
      if (!done) {
        done = true;
        reject(Error('已取消 TXT 导入'));
      }
      $('modal').removeEventListener('close', onClose);
    };
    $('modal').addEventListener('close', onClose);
    $('txtImportType').value = files.some(
      (f) =>
        /\.txt$/i.test(f.name) &&
        !/-sv\.txt$/i.test(f.name) &&
        /^(?:[1-6A-F]*[A-F][1-6A-F]*-|[1-6]+\s*[LR]\s*\d)/m.test(text(f.data)),
    )
      ? 'show'
      : 'classic';
    $('txtImportParams').onsubmit = (e) => {
      e.preventDefault();
      const bpm = +$('txtImportBpm').value,
        startTime = +$('txtImportStart').value;
      if (!(bpm > 0 && bpm <= 2000) || !Number.isFinite(startTime)) return;
      done = true;
      resolve({
        bpm,
        startTime,
        title: $('txtImportTitle').value,
        level: +$('txtImportLevel').value,
        mode: $('txtImportType').value,
      });
      $('modal').close();
    };
  });
}
async function bundleFromFiles(files, title) {
  const libraryFile = files.find((f) => f.name === 'dc-library.json');
  if (libraryFile) {
    const m = JSON.parse(text(libraryFile.data));
    if (m.format !== 'dc-library-1') throw Error('歌曲库清单无效');
    const out = [];
    for (const item of m.songs) {
      const subset = files
        .filter((f) => f.name.startsWith(item.folder))
        .map((f) => ({ ...f, name: f.name.slice(item.folder.length) }));
      out.push(...(await bundleFromFiles(subset, item.song.title)));
    }
    return out;
  }
  let showBundle = null;
  if (files.some((f) => f.name === 'dc-show.json')) {
    const parsed = DCShow.readPackage(files);
    showBundle = {
      song: parsed.song,
      charts: parsed.charts.map(DCShow.carrier),
      files: files.filter((f) => !/\.mc$/i.test(f.name)),
    };
  }
  const mcFiles = files.filter((f) => /\.mc$/i.test(f.name));
  if (mcFiles.length) {
    const manifest = files.find((f) => f.name === 'dc-library.json');
    if (manifest) {
      const m = JSON.parse(text(manifest.data));
      if (m.format !== 'dc-library-1') throw Error('歌曲库清单无效');
      const out = [];
      for (const item of m.songs) {
        const subset = files
          .filter((f) => f.name.startsWith(item.folder))
          .map((f) => ({ ...f, name: f.name.slice(item.folder.length) }));
        out.push(...(await bundleFromFiles(subset, item.song.title)));
      }
      return out;
    }
    const groups = new Map();
    for (const f of mcFiles) {
      const mc = JSON.parse(text(f.data)),
        ch = C.fromMC(mc, f.name),
        song = { title: mc.meta?.song?.title || title || 'Untitled', artist: mc.meta?.song?.artist || '' },
        key = JSON.stringify([song.title, song.artist]);
      if (!groups.has(key))
        groups.set(key, { song, charts: [], files: files.filter((f) => !/\.mc$/i.test(f.name)) });
      groups.get(key).charts.push(ch);
    }
    if (showBundle) {
      const key = JSON.stringify([showBundle.song.title, showBundle.song.artist]);
      if (groups.has(key)) groups.get(key).charts.push(...showBundle.charts);
      else groups.set(key, showBundle);
    }
    return [...groups.values()];
  }
  const manifestFiles = files.filter((f) => /(^|\/)dc-txtpack.json$/i.test(f.name));
  if (manifestFiles.length) {
    const parsedBundles = manifestFiles.map((m) => {
      const prefix = m.name.slice(0, m.name.lastIndexOf('/') + 1),
        subset = files
          .filter((f) => f.name.startsWith(prefix))
          .map((f) => ({ ...f, name: f.name.slice(prefix.length) })),
        parsed = DCFormats.readTXTpack(subset);
      return { ...parsed, files: [] };
    });
    if (showBundle) {
      const found = parsedBundles.find(
        (bundle) =>
          bundle.song.title === showBundle.song.title && bundle.song.artist === showBundle.song.artist,
      );
      if (found) {
        found.charts.push(...showBundle.charts);
        found.files = showBundle.files;
      } else parsedBundles.push(showBundle);
    }
    return parsedBundles;
  }
  if (showBundle) return [showBundle];
  if (files.some((f) => /\.txt$/i.test(f.name))) {
    const options = await requestTXTparameters(files, title);
    if (options.mode === 'show') {
      const charts = files
        .filter((f) => /\.txt$/i.test(f.name) && !/-sv\.txt$/i.test(f.name))
        .map((f) =>
          DCShow.carrier({
            ...DCShow.parseTXT(text(f.data), {
              bpm: options.bpm,
              beginSeconds: options.startTime,
              slot: 105,
              level: options.level,
            }),
            name: f.name.replace(/\.txt$/i, ''),
          }),
        );
      return [{ song: { title: options.title, artist: '' }, charts, files: [] }];
    }
    const parsed = DCFormats.readTXTpack(files, options);
    return [{ ...parsed, files: [] }];
  }
  throw Error('ZIP 内没有 MC 谱面或 TXT 谱面');
}
async function handleImports(fileList) {
  if (!mutationAllowed()) return;
  pause();
  cancelAnalysis();
  const files = [...fileList],
    bundles = [],
    errors = [];
  if (files.length && files.every((f) => /\.txt$/i.test(f.name))) {
    try {
      bundles.push(
        ...(await bundleFromFiles(
          await Promise.all(
            files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })),
          ),
          files[0].name.replace(/\.txt$/i, ''),
        )),
      );
    } catch (e) {
      toast(e.message);
      return;
    }
  } else
    for (const f of files) {
      try {
        if (f.size > 150 * 1024 * 1024) throw Error('文件超过 150 MB');
        if (/\.(zip|mcz)$/i.test(f.name)) {
          bundles.push(
            ...(await bundleFromFiles(await C.unzip(await f.arrayBuffer()), f.name.replace(/\.[^.]+$/, ''))),
          );
        } else if (f.type.startsWith('audio/') || /\.(mp3|ogg|wav|flac|m4a)$/i.test(f.name)) {
          const data = new Uint8Array(await f.arrayBuffer());
          await getAudio().decodeAudioData(data.slice().buffer);
          const name = f.name.replace(/[\\/]/g, '_'),
            ch = C.validateChart({
              id: C.uid(),
              name: 'Dance Cube Lv.12',
              level: 12,
              bpm: 120,
              offset: 0,
              audioBeat: 0,
              audioName: name,
              backgroundName: '',
              timings: [],
              effects: [],
              notes: [],
            });
          bundles.push({
            song: { title: name.replace(/\.[^.]+$/, ''), artist: '' },
            charts: [ch],
            files: [{ name, data }],
            newAudio: true,
          });
        } else if (/\.txt$/i.test(f.name)) {
          bundles.push(
            ...(await bundleFromFiles(
              [{ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }],
              f.name.replace(/\.txt$/i, ''),
            )),
          );
        } else {
          const data = JSON.parse(await f.text());
          if (data.format === 'dc-studio-2' || data.format === 'dc-studio-3') {
            const next = validateSession(data);
            for (const item of next.songs)
              bundles.push({ song: item.song, charts: item.charts, files: [], missingAssets: true });
          } else if (data.format === 'dc-show-chart-2') {
            const ch = DCShow.carrier(data);
            bundles.push({
              song: { title: data.title || f.name.replace(/\.json$/i, ''), artist: '' },
              charts: [ch],
              files: [],
            });
          } else {
            const ch = C.fromMC(data, f.name);
            bundles.push({
              song: { title: data.meta?.song?.title || f.name, artist: data.meta?.song?.artist || '' },
              charts: [ch],
              files: [],
            });
          }
        }
      } catch (e) {
        errors.push(f.name + '：' + e.message);
      }
    }
  if (!bundles.length) {
    if (errors.length) toast(errors.join('；'));
    return;
  }
  beforeChange();
  DCProject.sync(session);
  for (const bundle of bundles) {
    const id = C.uid(),
      prefix = 'song-' + id + '/',
      charts = bundle.charts.map((c) => C.validateChart({ ...c, id: C.uid() }));
    for (const f of bundle.files) assets.set(prefix + f.name, { data: f.data, mime: mime(f.name) });
    session.songs.push({
      id,
      song: bundle.song,
      charts,
      activeChartId: charts[0].id,
      view: { bottomBeat: null, position: 0 },
      assetPrefix: prefix,
      expanded: true,
      chartExpanded: {},
    });
    nativeDirty.add(id);
  }
  const added = session.songs.at(-bundles.length);
  DCProject.activate(session, added.id);
  selection.clear();
  clipboard = [];
  position = 0;
  loadedAudioName = '';
  audioBuffer = null;
  analysis = null;
  gridSignature = '';
  librarySignature = '';
  rebuildCaches();
  syncUI();
  await persistAssets();
  await loadChartAssets();
  changed();
  flushSave();
  toast(
    `已添加 ${bundles.length} 首歌曲，原歌曲保留` +
      (errors.length ? '；部分文件未导入：' + errors.join('；') : ''),
  );
  if (bundles.length === 1 && bundles[0].newAudio) creationWizard(true);
  return bundles.length;
}
function newSongModal() {
  if (!mutationAllowed()) return;
  openModal(
    header('新建歌曲') +
      `<div class="modal-content"><form id="newSongForm"><label class="field">歌曲名<input id="newSongTitle" required maxlength="120"></label><label class="field">艺术家<input id="newSongArtist"></label><div class="two-fields"><label class="field">第一段 BPM · 必填<input id="newSongBpm" type="number" min="0.01" max="2000" step="any" required></label><label class="field">等级<input id="newSongLevel" type="number" min="0" max="100" value="12" required></label></div><p class="field-hint">Offset 初始为 0；创建后导入音乐并选择自动测量校准。也可直接使用“添加多个谱包 / 音乐”。</p><div class="modal-actions"><button type="submit" class="primary">创建歌曲</button></div></form></div>`,
  );
  $('newSongForm').onsubmit = async (e) => {
    e.preventDefault();
    const bpm = +$('newSongBpm').value,
      level = +$('newSongLevel').value;
    if (!(bpm > 0 && bpm <= 2000)) return;
    beforeChange();
    DCProject.sync(session);
    const id = C.uid(),
      ch = C.validateChart({
        id: C.uid(),
        name: 'Dance Cube Lv.' + level,
        level,
        bpm,
        notes: [],
        timings: [],
        effects: [],
        offset: 0,
      });
    session.songs.push({
      id,
      song: { title: $('newSongTitle').value, artist: $('newSongArtist').value },
      charts: [ch],
      activeChartId: ch.id,
      view: { position: 0, bottomBeat: null },
      expanded: true,
      chartExpanded: {},
      assetPrefix: 'song-' + id + '/',
    });
    $('modal').close();
    await switchSong(id);
    nativeDirty.add(id);
    changed();
  };
}
$('showBackground').onchange = (event) => {
  settings().showUseBackground = event.target.checked;
  drawDirty = true;
  save();
};
$('settingsBtn').onclick = settingsModal;
$('userGuideBtn').onclick = () => docsModal('README.md', '用户指南');
$('devGuideBtn').onclick = () => docsModal('DEVELOPMENT.md', '开发文档');
$('planBtn').onclick = () => docsModal('plan.MD', '计划');
$('legalBtn').onclick = () => docsModal('LEGAL.md', '法律声明与数据说明');
$('onsetListBtn').onclick = onsetListModal;
$('newSongBtn').onclick = newSongModal;
$('mergeSongsBtn').onclick = mergeSongsModal;
$('addSongsBtn').onclick = () => {
  if (mutationAllowed()) $('chartFile').click();
};
$('importBtn').onclick = () => {
  if (mutationAllowed()) $('chartFile').click();
};
$('exportBtn').onclick = exportModal;
$('chartFile').onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  handleImports(files).catch((err) => toast('导入失败：' + err.message));
};
$('timelineZoom').oninput = (e) => {
  const old = timelineView(),
    anchor = old.start + old.span / 2;
  settings().timelineZoom = +e.target.value;
  const next = timelineView();
  settings().timelinePan =
    next.duration > next.span
      ? C.clamp(((anchor - next.span / 2) / (next.duration - next.span)) * 1000, 0, 1000)
      : 0;
  syncExtraUI();
  drawTimeline();
  save();
};
$('timelinePan').oninput = (e) => {
  settings().timelinePan = +e.target.value;
  drawTimeline();
  save();
};
$('panModeBtn').onclick = () => {
  panMode = !panMode;
  $('panModeBtn').classList.toggle('active', panMode);
  $('panModeBtn').textContent = panMode ? '✋ 浏览中' : '✋ 拖动浏览';
};
for (const [id, dir] of [
  ['viewPrevBtn', -1],
  ['viewNextBtn', 1],
])
  $(id).onclick = () => {
    const g = geometry();
    session.view.bottomBeat = C.clamp(viewBottom() + ((dir * g.h) / g.px) * 0.75, minBottom(), maxBottom());
    drawDirty = true;
    save();
  };
$$('[data-nudge]').forEach(
  (b) =>
    (b.onclick = () => {
      if (!mutationAllowed() || !selection.size) return;
      applyTransform({
        deltaColumn: b.dataset.nudge === 'left' ? -1 : b.dataset.nudge === 'right' ? 1 : 0,
        deltaBeat:
          b.dataset.nudge === 'up'
            ? 1 / settings().snap
            : b.dataset.nudge === 'down'
              ? -1 / settings().snap
              : 0,
      });
    }),
);
$$('[data-mobile-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      settings().mobilePanel = b.dataset.mobileTab;
      applyDeviceLayout();
      drawDirty = true;
      drawTimeline();
      save();
    }),
);
$('mobileLibraryBtn').onclick = () => document.documentElement.classList.toggle('show-library');
$('jumpBtn').onclick = () => {
  openModal(
    header('定位到 MC 大拍 / 小节') +
      `<div class="modal-content"><form id="jumpForm"><div class="two-fields">${beatInput(C.timeToBeat(chart(), position), 'jumpBeat', 'MC 大拍或小数拍')}<label class="field">小节（从 1 开始）<input id="jumpBar" type="number" min="-3" step="1" value="${Math.max(-3, Math.floor(C.timeToBeat(chart(), position) / 4) + 1)}"></label></div><div class="modal-actions"><button type="submit" class="primary">定位</button></div></form></div>`,
  );
  $('jumpBar').oninput = () =>
    ($('jumpBeat').value = '[' + C.beatParts(Math.max(-16, (+$('jumpBar').value - 1) * 4)).join(',') + ']');
  $('jumpForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      seek(C.beatToTime(chart(), inputBeat('jumpBeat')), true);
      $('modal').close();
    } catch (err) {
      toast(err.message);
    }
  };
};

$('recipesBtn').onclick = () => {
  if (!ready || !editableChart()) return;
  DCRecipeUI.open({
    esc,
    header,
    openModal,
    toast,
    download,
    read: () => dbGet('recipes'),
    write: (records) => dbPut([['recipes', records]]),
    selection: () => C.clone(chart().notes.filter((n) => selection.has(n.id))),
    songTitle: () => session.song.title,
    source: () => ({ title: session.song.title, chart: chart().name, bpm: chart().bpm }),
    currentBeat: () => {
      const beat = C.timeToBeat(chart(), position);
      if (beat < 0) throw Error('预卷区域不能插入配方');
      return Math.round(beat * settings().snap) / settings().snap;
    },
    insert: (items) => {
      if (!mutationAllowed()) throw Error('请先完成当前任务');
      if (chart().notes.length + items.length > 200000) throw Error('谱面超过 200000 音符上限');
      if (items.some((n) => n.beat < 0)) throw Error('预卷区域不能插入配方');
      if (DCRecipes.collisions(chart().notes, items))
        throw Error('目标位置或重复边界有音符重叠，请调整拍位或空拍');
      beforeChange();
      chart().notes.push(...items);
      chart().notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
      chart().beats = Math.max(chart().beats, ...items.map((n) => (n.end ?? n.beat) + 8));
      selection = new Set(items.map((n) => n.id));
      changed();
    },
  }).catch((e) => toast(e.message));
};
DCAccount.init({
  esc,
  header,
  openModal,
  toast,
  legal: () => docsModal('LEGAL.md', '法律声明与数据说明'),
  previewCursor: (record) => DCWebSettings.previewCursor(record),
  canEdit: () => ready && mutationAllowed(),
  download,
  loadPackage: (blob, name) => handleImports([new File([blob], name, { type: 'application/zip' })]),
});
window.DC = {
  get state() {
    return session ? C.clone(session) : null;
  },
  get currentChart() {
    return session ? C.clone(chart()) : null;
  },
  get position() {
    return position;
  },
  get playing() {
    return playing;
  },
  get analysis() {
    return analysis;
  },
  get selection() {
    return [...selection];
  },
  get task() {
    return task ? { type: task.type, paused: task.paused } : null;
  },
  get assetNames() {
    return [...assets.keys()];
  },
  get audioDuration() {
    return audioBuffer?.duration || 0;
  },
  get skinTitle() {
    return skin?.title;
  },
  get timingCandidate() {
    return pendingTiming ? C.clone(pendingTiming) : null;
  },
  toMC: () => C.toMC(chart(), session.song),
  fromMC: C.fromMC,
  beatToTime: (b) => C.beatToTime(chart(), b),
  timeToBeat: (t) => C.timeToBeat(chart(), t),
  zipStore: C.zipStore,
  unzip: C.unzip,
  seek,
  flushSave,
  generatorModal,
  exportModal,
  runAnalysis,
};
boot();

/* REC Lab imports a new difficulty atomically; never edits the source charts. */
function recReviewHooks() {
  return {
    esc,
    header,
    open: openModal,
    toast,
    chart,
    update: (fn) => {
      if (!mutationAllowed()) throw Error('请先完成当前编辑任务');
      const next = C.validateChart(fn(C.clone(chart())));
      beforeChange();
      Object.assign(chart(), next);
      changed();
    },
    jump: (id) => {
      const n = chart().notes.find((n) => n.id === id);
      if (!n) return;
      selection = new Set([id]);
      seek(C.beatToTime(chart(), n.beat), true);
      setTool('select');
      updateSelectionUI();
      drawDirty = true;
    },
  };
}
$('recReviewBtn').onclick = () => DCRecLab.review(recReviewHooks());
$('recLabBtn').onclick = () => {
  if (!ready || !mutationAllowed()) return;
  pause();
  DCRecLab.open({
    esc,
    header,
    open: openModal,
    toast,
    currentSong: () => session.activeSongId,
    songs: () => session.songs.map((s) => ({ id: s.id, title: s.song.title })),
    audio: (id) => {
      const item = session.songs.find((s) => s.id === id);
      if (!item) return null;
      const media = new Map(songAssets(item));
      for (const ch of item.charts) {
        if (!ch.audioName) continue;
        const dir = (ch.filename || '').includes('/')
            ? ch.filename.slice(0, ch.filename.lastIndexOf('/') + 1)
            : '',
          name = media.has(dir + ch.audioName) ? dir + ch.audioName : ch.audioName,
          record = media.get(name);
        if (record)
          return { ...record, name, relativeName: name, scopeSong: id, backgroundName: ch.backgroundName };
      }
      return null;
    },
    decode: (bytes) => getAudio().decodeAudioData(bytes.slice().buffer),
    commit: async (result) => {
      if (!mutationAllowed()) throw Error('请先完成当前任务');
      DCProject.sync(session);
      const next = C.clone(session),
        nextAssets = new Map(assets),
        ch = C.validateChart(result.chart);
      let item = next.songs.find((s) => s.id === result.songId);
      if (result.songId !== 'new' && !item) throw Error('目标歌曲已被移除，请重新选择');
      if (!item) {
        const id = C.uid();
        item = {
          id,
          song: { title: result.title, artist: '' },
          charts: [],
          assetPrefix: 'song-' + id + '/',
          view: { position: 0, bottomBeat: null },
          expanded: true,
          chartExpanded: {},
        };
        next.songs.push(item);
      }
      let audioName;
      if (
        result.audio.scopeSong === item.id &&
        nextAssets.has(item.assetPrefix + result.audio.relativeName)
      ) {
        audioName = result.audio.relativeName;
        ch.backgroundName = result.audio.backgroundName || '';
      } else {
        const ext = result.audio.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] || '.audio';
        audioName = 'rec-audio-' + ch.id + ext;
        nextAssets.set(item.assetPrefix + audioName, { data: result.audio.data, mime: result.audio.mime });
      }
      ch.audioName = audioName;
      ch.filename = 'rec-' + ch.id + '.mc';
      item.charts.push(ch);
      item.activeChartId = ch.id;
      item.expanded = true;
      DCProject.activate(next, item.id);
      next.view = { position: 0, bottomBeat: null };
      const validated = DCProject.normalize(next);
      await dbPut([
        ['assets', [...nextAssets]],
        ['session', validated],
      ]);
      beforeChange();
      pause();
      cancelAnalysis();
      session = validated;
      assets = nextAssets;
      libraryRevision++;
      nativeDirty.add(item.id);
      librarySignature = '';
      selection.clear();
      position = 0;
      loadedAudioName = '';
      audioBuffer = null;
      analysis = null;
      gridSignature = '';
      rebuildCaches();
      await loadChartAssets();
      changed();
      flushSave();
      return ch.id;
    },
  }).catch((err) => toast('REC 实验室未能打开：' + err.message));
};

$('playLabBtn').onclick = () => {
  if (!ready || !mutationAllowed()) return;
  pause();
  DCProject.sync(session);
  DCPlayLab.open({
    esc,
    header,
    open: openModal,
    toast,
    skin: () => skin,
    audio: getAudio,
    previewPrefs: () => C.clone(settings()),
    calibrationSound: async () => ({
      buffer: await beatPlayer.prepare(settings().beatSound),
      prefs: C.clone(settings().beatSound),
    }),
    volume: () => settings().volume,
    currentSong: () => session.activeSongId,
    currentChart: () => session.activeChartId,
    songs: () => session.songs.map((s) => ({ id: s.id, title: s.song.title, charts: s.charts })),
    media: (id, ch) => {
      const item = session.songs.find((s) => s.id === id);
      if (!item) return null;
      const media = new Map(songAssets(item)),
        dir = (ch.filename || '').includes('/') ? ch.filename.slice(0, ch.filename.lastIndexOf('/') + 1) : '',
        resolve = (name) =>
          name &&
          (media.get(dir + name) ||
            media.get(name) ||
            [...media].find(([key]) => key.split('/').pop() === name.split('/').pop())?.[1]);
      return {
        audio: resolve(ch.audioName),
        background: resolve(ch.backgroundName),
        buffer: loadedAudioName === item.assetPrefix + ch.audioName ? audioBuffer : null,
      };
    },
  }).catch((e) => toast('试玩实验室无法打开：' + e.message));
};
