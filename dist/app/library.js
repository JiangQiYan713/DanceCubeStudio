/* Song and difficulty library: list, switch, merge, delete and media lookup. */
'use strict';
const activeSong = () => session.songs.find((s) => s.id === session.activeSongId);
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
  let picture = null;
  if (bg)
    try {
      picture = await createImageBitmap(new Blob([bg.data]));
    } catch (e) {}
  // The user may have switched charts while the picture was decoding.
  if (chart().id !== version) {
    picture?.close?.();
    return;
  }
  backgroundImage = picture;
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
