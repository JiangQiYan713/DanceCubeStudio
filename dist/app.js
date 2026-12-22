/* Application start: main loop, boot sequence, full reset and the window.DC inspection API. Loaded last. */
'use strict';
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
    writtenCharts.clear();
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
    // 6.10.4: no saving while it plays. Saving writes the whole library (JSON, localStorage, IndexedDB) on
    // this thread, 30–250 ms even for one song; every 2 s that made the preview stall now and then. The
    // position is saved when playback pauses or stops, when the page goes to the background and on leaving.
  }
  // 0: no limit, every frame the browser gives.
  const cap = settings().targetFps,
    target = cap ? Math.min(cap, detectedRefresh || cap) : Infinity;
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
      ? `${measuredFps} FPS / ${settings().targetFps || '不限'}`
      : settings().targetFps
        ? `目标 ${settings().targetFps} FPS · 待播放`
        : '不限帧率 · 待播放';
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
  writeLocal();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushSave(false);
});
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
      savedSkin = null,
      split = null;
    const results = await Promise.allSettled([
      dbGet('session'),
      dbGet('assets'),
      dbGet('skin'),
      loadSplitSession(),
    ]);
    if (results[3].status === 'fulfilled' && results[3].value)
      try {
        split = { value: validateSession(results[3].value.value), stored: results[3].value.stored };
      } catch (e) {
        split = null;
      }
    if (results[0].status === 'fulfilled' && results[0].value)
      try {
        savedDB = validateSession(results[0].value);
      } catch (e) {
        badLocal = badLocal || JSON.stringify(results[0].value);
      }
    if (results[1].status === 'fulfilled') savedAssets = results[1].value;
    if (results[2].status === 'fulfilled') savedSkin = results[2].value;
    session =
      [split?.value, savedLS, savedDB]
        .filter(Boolean)
        .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0] || null;
    // Saved in pieces (6.10.5) and newest: only what changes is written from now on.
    const splitLoaded = !!split && session === split.value;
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
          ['session-v3', null],
          ['assets', null],
          ['skin', null],
        ]);
        localStorage.removeItem('dc-studio-session-v2');
        localStorage.removeItem('dc-studio-session-v3');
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
    rememberStored(splitLoaded ? split.stored : []);
    releaseAndroidLayout();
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
    // A save from before 6.10.5 is written once in pieces; after that a start writes only the outline.
    flushSave(!splitLoaded);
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
  // 6.10.5: what IndexedDB and localStorage hold, read back the way a start reads them.
  savedPieces: () => loadSplitSession(),
  generatorModal,
  exportModal,
  runAnalysis,
};
boot();
