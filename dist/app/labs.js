/* Hooks handed to the skin, recipe, account, REC and playtest modules. */
'use strict';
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
  previewCursor: (record) => DCCursors.addPicture(record),
  canEdit: () => ready && mutationAllowed(),
  download,
  saveImage: (blob, name) => download(blob, name, blob.type, { gallery: true }),
  onLoaded: () => showPhonePage('library'),
  loadPackage: (blob, name, meta) => loadShopPackage(blob, name, meta),
});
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
    audio: async (id) => {
      const item = session.songs.find((s) => s.id === id);
      if (!item) return null;
      await DCMedia.ensureSong(item);
      const media = new Map(songAssets(item).filter(([, r]) => !DCMedia.isStub(r)));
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
      // 6.14.0: the target song becomes the active one, so its charts must be loaded.
      if (result.songId !== 'new') await ensureCharts(result.songId);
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
      await DCMedia.persist(nextAssets);
      beforeChange();
      pause();
      cancelAnalysis();
      session = keepUnchanged(validated, [item.id]);
      assets = nextAssets;
      libraryRevision++;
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

/* 6.17.0 玩法分析 (实验室): DCHands with 大枫树·枫律 V26 by 梅普露, in a worker, and the 3D 演出. */
async function chartAudioUrl(item, ch) {
  if (!item || !ch?.audioName) return null;
  const file = DCLocalLibrary.resolve(item, ch, ch.audioName, session.songs, assets)[0],
    record = file && (DCMedia.isStub(file.value) ? await DCMedia.read(file.key) : file.value);
  return record?.data
    ? URL.createObjectURL(new Blob([record.data], { type: record.mime || 'audio/mpeg' }))
    : null;
}
/* songId / chartId: from the song window (library); without them the chart open in the editor. */
async function playAnalysis(songId, chartId) {
  if (!ready) return;
  pause();
  let item = activeSong(),
    target = () => chart();
  if (songId) {
    try {
      item = await ensureCharts(songId);
    } catch (err) {
      return toast(err.message);
    }
    const found = item.charts.find((c) => c.id === chartId);
    if (!found || found.stub) return toast('谱面还没有读入，请再试一次');
    target = () => found;
  }
  if (target().mode === 'show') return toast('玩法分析只支持经典六键谱面');
  DCHandsView.open({
    esc,
    header,
    open: openModal,
    chart: target,
    audio: () => chartAudioUrl(item, target()),
    colors: settings().armColors,
    thanks: () => docsModal('THANKS.md', '致谢'),
    jump: async (id) => {
      $('modal').close();
      if (songId && (!inEditor() || session.activeSongId !== songId || chart().id !== chartId)) {
        await DCPages.open(songId, chartId, 'edit');
        if (!inEditor()) return;
      }
      const n = chart().notes.find((n) => n.id === id);
      if (!n) return;
      selection = new Set([id]);
      seek(C.beatToTime(chart(), n.beat), true);
      setTool('select');
      updateSelectionUI();
      drawDirty = true;
    },
  });
}
$('handsBtn').onclick = () => playAnalysis();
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
    beatRecord: () => beatPlayer.record,
    beatLead: () => settings().beatSound.delay1Ms,
    volume: () => settings().volume,
    // 6.10.1: background audio analysis waits while the playtest or key test runs, so it cannot take the
    // processor (or finish and write its cache) in the middle of a song. It goes on afterwards.
    quiet: (on) => {
      if (!task || (task.type !== 'analysis' && task.type !== 'timing')) return;
      if (on && !task.paused) {
        task.paused = task.autoPaused = true;
        worker?.postMessage({ type: 'pause', value: true });
        $('taskPause').textContent = '继续';
        $('taskDetail').textContent = '试玩期间自动暂停，退出试玩后继续';
      } else if (!on && task.autoPaused) {
        task.paused = task.autoPaused = false;
        worker?.postMessage({ type: 'pause', value: false });
        $('taskPause').textContent = '暂停';
        $('taskDetail').textContent = task.type === 'analysis' ? '继续分析音频…' : '继续逐批写入音符…';
      }
    },
    currentSong: () => session.activeSongId,
    currentChart: () => session.activeChartId,
    songs: () =>
      libraryTree()
        .flatMap((t) => t.songs)
        .map((s) => ({
          id: s.id,
          title: s.song.title,
          artist: s.song.artist,
          groupId: s.groupId || '',
          // 6.13.0: a thumbnail, read only for the song shown (DCCovers).
          cover: () => songCoverURL(s),
          charts: s.charts,
        })),
    groups: () => libraryGroups().map((g) => ({ id: g.id, name: g.name })),
    media: async (id, ch) => {
      const item = session.songs.find((s) => s.id === id);
      if (!item) return null;
      // 6.11.0: a playtest is a use of the song: its media are read and it gets a backup copy.
      // 6.14.0: its charts are read too; the playtest works on the loaded chart (`chart`).
      const live = await ensureCharts(id);
      await DCMedia.ensureSong(live);
      DCBackups.ensure(id);
      const media = new Map(songAssets(item).filter(([, r]) => !DCMedia.isStub(r))),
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
        chart: live.charts.find((c) => c.id === ch.id) || null,
      };
    },
  }).catch((e) => toast('试玩实验室无法打开：' + e.message));
};
