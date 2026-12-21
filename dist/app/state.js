/* Shared editor state and the small predicates every other file relies on. Loaded first. */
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
