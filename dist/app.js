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
    store.put(null, 'skin');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  writtenCharts.clear();
  DCMedia.forget();
  await DCBackups.dropAll();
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
  await persistAssets();
  changed();
  flushSave();
  $('modal').close();
  toast('已恢复初始 Crush BETA(VIP) 双难度与默认皮肤');
}
/* 6.14.0: in 设置 → 备份与恢复 (no longer at the bottom of the editor's song panel). */
window.DCResetAll = () => {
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
  // 6.13.0: the editor draws nothing while another page covers it.
  if (!ready || (window.DCPages && DCPages.current !== 'editor')) {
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
// 6.12.0: with saving every N seconds, a page that goes away writes what is waiting.
window.addEventListener('pagehide', () => {
  if (ready && saveTimer) flushSave(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushSave(false);
});
/*
 * Start, 6.11.0, in named stages (DCBoot):
 *   1 library  the outline and charts saved in pieces; a missing or broken chart is taken from the song's
 *              backup copy. Saves from before 6.10.5 are read only when there are no pieces.
 *   2 media    the names of all media files; the bytes of the song in use only. A save from before
 *              6.11.0 (all media in one record) is split once.
 *   3 skin
 *   4 editor   the interface, then the song in use (music decoded, analysis from the cache).
 *   5 tidy     in the background: leftovers of older versions, files nobody uses, backup copies of the
 *              last session, analyses saved before 6.11.0.
 */
const DCBoot = {
  /** Kept for older callers; the steps are DCStartup's since 6.12.0. */
  stage(n, text) {
    DCStartup.step(n < 3 ? 'library' : 'ui', 'run', text);
  },
  /** { value, fresh, migrated, splitLoaded, stored, repaired, lost, badLocal } */
  async library() {
    const backups = await DCBackups.readAll(),
      out = { value: null, migrated: false, splitLoaded: false, stored: [], repaired: [], lost: [], backups };
    let partial = null;
    for (const strict of [false, true]) {
      const split = await loadSplitSession(backups, strict).catch(() => null);
      if (!split) break;
      try {
        const value = validateSession(split.value),
          found = {
            value,
            splitLoaded: true,
            needMeta: split.needMeta,
            stored: split.stored,
            repaired: split.repaired,
            lost: split.lost,
          };
        if (!split.lost.length) return Object.assign(out, found);
        // Some charts could not be read: an older complete save, if there is one, is used instead.
        partial = found;
        break;
      } catch (e) {
        // One chart failed the full check: read again, checking every chart on its own.
      }
    }
    let savedLS = null,
      savedDB = null;
    try {
      const raw = localStorage.getItem('dc-studio-session-v2');
      if (raw)
        try {
          savedLS = validateSession(JSON.parse(raw));
        } catch (e) {
          out.badLocal = raw;
        }
    } catch (e) {}
    const old = await dbGet('session').catch(() => null);
    if (old)
      try {
        savedDB = validateSession(old);
      } catch (e) {
        out.badLocal = out.badLocal || JSON.stringify(old);
      }
    out.value =
      [savedLS, savedDB].filter(Boolean).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0] || null;
    if (!out.value && partial) return Object.assign(out, partial);
    if (!out.value) {
      let legacy = null;
      try {
        const raw = localStorage.getItem('dc-studio-project-v1');
        if (raw) legacy = JSON.parse(raw);
      } catch (e) {}
      if (legacy) {
        out.value = migrateLegacy(legacy);
        out.migrated = !!out.value;
        if (out.value) out.value = validateSession(out.value);
      }
    }
    return out;
  },
  /** Stage 5: runs once the editor is open. Nothing here is needed for editing. */
  async tidy(lib) {
    // 6.14.0: an outline without chart stubs is written once, so the next start reads only one song.
    if (lib.needMeta) flushSave(false);
    await writeChain.catch(() => {});
    if (!writtenCharts.size) return; // the library is not stored in pieces yet: keep the old copies
    try {
      await DCStore.write({ del: ['session', 'assets'], prefixes: ['package:'] });
      localStorage.removeItem('dc-studio-session-v2');
    } catch (e) {}
    if (lib.backups.size) {
      // Copies of the last session: kept until the repaired library is stored, then made anew.
      await DCBackups.dropAll();
      DCBackups.ensure(session.activeSongId);
    }
    await DCMedia.gc().catch(() => {});
    await DCCovers.tidy().catch(() => {});
    await DCAnalysisCache.adopt().catch(() => {});
  },
};
let bootRunning = false;
async function boot() {
  if (bootRunning) return;
  bootRunning = true;
  $('bootRetry').hidden = true;
  DCStartup.reset();
  try {
    await DCStartup.integrity().catch((e) => DCStartup.step('code', 'warn', '检查未完成：' + e.message));
    DCStartup.step('library', 'run', '读取曲库目录…');
    await DCWebSettings.loadDefaults();
    const original = await defaultSession(),
      lib = await DCBoot.library();
    if (!lib.value && lib.badLocal) {
      const badLocal = lib.badLocal;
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
    const fresh = !lib.value,
      migrated = lib.migrated,
      splitLoaded = lib.splitLoaded;
    session = lib.value || original;
    rememberStored(splitLoaded ? lib.stored : []);
    // 6.14.0: only the active song keeps its notes. A save from before 6.14.0 was read whole: the songs
    // read from IndexedDB go back to stubs at once, and the outline gets its stubs with the next save.
    if (activeSong().charts.some((c) => c.stub)) await ensureCharts(session.activeSongId);
    trimCharts();
    releaseAndroidLayout();
    position = +session.view.position || 0;

    DCStartup.step('library', 'run', '读取媒体目录…', 0.5);
    const media = await DCMedia.start();
    assets = media.map;
    if (fresh) {
      DCMedia.forget();
      assets = await defaultAssets();
    }
    if (migrated && chart().audioName) {
      const blob = await legacyAudio();
      if (blob)
        assets.set(chart().audioName, { data: new Uint8Array(await blob.arrayBuffer()), mime: blob.type });
    }
    // Recover bundled resources by exact filename only; never replace the user's chart or settings.
    if (!fresh && !assets.size && session.charts.some((c) => c.audioName === '1738076956.ogg'))
      assets = await defaultAssets();
    // 6.13.0: no song is read at start; the library page opens one when 编辑 or 试玩 is chosen.
    DCStartup.step(
      'library',
      lib.lost.length ? 'warn' : 'ok',
      session.songs.length +
        ' 首歌曲' +
        (lib.repaired.length ? ' · 已从副本恢复 ' + lib.repaired.length + ' 首' : '') +
        (lib.lost.length ? ' · ' + lib.lost.length + ' 个难度无法读取' : ''),
    );
    await DCStartup.updates();
    DCStartup.accountCheck();

    DCStartup.step('ui', 'run', '载入光标图集…', 0.2);
    const savedSkin = await dbGet('skin').catch(() => null);
    try {
      skin = await DCSkin.create(savedSkin || (await DCSkin.defaultFiles()));
    } catch (e) {
      toast('保存的皮肤无法读取，临时显示默认皮肤；原缓存仍保留');
      skin = await DCSkin.create(await DCSkin.defaultFiles());
    }
    DCStartup.step('ui', 'run', '准备编辑界面…', 0.5);
    DCPreviewAssets.load().then(() => (drawDirty = true));
    // 6.21.1 界面音效: the sounds of buttons and warnings follow 设置 › 声音
    window.DCUiSounds?.configure({ prefs: settings, record: () => beatPlayer.record });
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
    if (fresh || migrated || [...assets.values()].some((r) => !DCMedia.isStub(r)))
      await persistAssets().catch(() => toast('音乐缓存暂不可用，本次仍可编辑与导出'));
    // Writes what is not stored yet (everything after an older version, otherwise the outline).
    flushSave();
    DCStartup.step('ui', 'ok', '');
    // 6.12.0: a start (not a return from the background, which keeps the page) opens on 主页.
    DCPages.bind();
    const start = window.DC_START_PAGE || 'home';
    // A start straight into the editor (window.DC_START_PAGE, used by the tests) opens its song now.
    if (start === 'editor') {
      await DCMedia.ensureSong(activeSong());
      await loadChartAssets();
    }
    DCPages.show(start);
    $('boot').hidden = true;
    viewBottom();
    drawEditor();
    drawTimeline();
    if (migrated) toast('已恢复旧版编辑数据，并迁移键位与偏移规则');
    if (lib.repaired.length)
      toast(
        '上次保存未完成：已从副本恢复 ' +
          lib.repaired
            .map((id) => '《' + (session.songs.find((s) => s.id === id)?.song.title || id) + '》')
            .join(''),
      );
    if (lib.lost.length) toast(lib.lost.length + ' 个难度无法读取，原数据已另存，可在“存储明细”查看');
    setTimeout(() => DCBoot.tidy(lib).catch(() => {}), 1500);
    // 6.17.0: a built-in song this version brings, once (app/builtin.js).
    setTimeout(() => builtinStartup().catch(() => {}), 800);
    // 6.13.0: the converter after 24 hours unused (unless kept), converted copies after their days.
    setTimeout(() => DCConvert.tidy().catch(() => {}), 4000);
    setInterval(() => DCConvert.tidy().catch(() => {}), 3600000);
    // 6.14.0: official covers older than the chosen time.
    setTimeout(() => window.DCOfficialCovers?.tidy().catch(() => {}), 5000);
    // 6.15.0: optional components kept from another version go, unless the user keeps them.
    setTimeout(() => DCOptional.tidy().catch(() => {}), 6000);
    setInterval(() => window.DCOfficialCovers?.tidy().catch(() => {}), 3600000);
    // 6.13.0: the last page ended in the middle of a long task (closed by the system, or a crash).
    // The Android app says when it had to reopen the page (the system ended it, mostly for lack of memory).
    const lost = DCTask.interrupted();
    let gone = '';
    try {
      gone = window.DCUpdate?.lastExit?.() || '';
    } catch {}
    if (gone)
      DCTask.note(
        gone.startsWith('crash') ? '页面崩溃，应用已重新打开' : '内存不足，系统结束了页面，应用已重新打开',
      );
    if (lost || gone)
      toast(
        (gone
          ? gone.startsWith('crash')
            ? '上次页面崩溃'
            : '上次页面因内存不足被系统结束'
          : '上次应用被关闭') +
          (lost ? '，当时在“' + lost.title + (lost.step ? ' · ' + lost.step : '') + '”' : '') +
          '；详情见 应用设置 → 更新与诊断 → 运行记录',
      );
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
  /** 6.11.0: names whose bytes are in memory now (the song in use). */
  get loadedMedia() {
    return [...assets].filter(([, r]) => !DCMedia.isStub(r)).map(([k]) => k);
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
  savedPieces: async () => loadSplitSession(await DCBackups.readAll()),
  generatorModal,
  exportModal,
  runAnalysis,
};
boot();
