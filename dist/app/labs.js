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
  // 6.17.7: after a store package is loaded, the song library opens with that song's difficulty sheet (it
  // used to go back to the home page).
  onLoaded: () => {
    showPhonePage('library');
    DCPages.show('library');
    const id = loadShopPackage.last;
    if (id) DCPages.pick?.(id);
  },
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
// 6.17.13: REC 实验室 is an optional component, asked for and downloaded the first time (app/optional.js).
// (Already loaded: at once, in the same click.)
const withRec = (go) =>
  window.DCRecLab
    ? go()
    : DCOptional.ensure('rec').then(
        (ok) => ok && go(),
        (err) => toast(err.message),
      );
$('recReviewBtn').onclick = () => withRec(() => DCRecLab.review(recReviewHooks()));
$('recLabBtn').onclick = () => {
  if (!ready || !mutationAllowed()) return;
  withRec(openRecLab);
};
function openRecLab() {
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
}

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
/*
 * The 3D panel of 玩法分析 (js/chart/hands-stage.js) shows our own 2D preview of the analysed chart: the
 * current skin, notes, hit effects, combo and the 键位状态提示区 (lit while a limb holds the lane). Its
 * caches are built here for that chart, so the editor's own preview is left alone.
 */
function handsPanel(ch) {
  const s = { ...settings(), auto: true },
    nodes = C.scrollNodes(ch),
    items = ch.notes.map((n) => {
      const time = C.beatToTime(ch, n.beat),
        end = n.end === null ? null : C.beatToTime(ch, n.end);
      return {
        n,
        time,
        end,
        scroll: C.scrollIntegral(nodes, 0, time),
        endScroll: end === null ? null : C.scrollIntegral(nodes, 0, end),
      };
    }),
    view = {
      nodes,
      index: new DCRhythm.PreviewIndex(items, nodes, DCPreview.motionRate(s.noteSpeed)),
      units: chartUnitIndex(ch),
      chords: ch.txtMerge === false ? new Set() : C.chordHighlights(ch.notes),
      playing: true, // hit effects follow the clock even while paused, so a paused frame shows them too
    },
    status = DCPlayStatus.settings({ ...(DCPlayLab.prefs?.() || {}), statusShow: true }),
    shapes = (w, h) => DCPlayStatus.shapes(DCPreview.layout(w, h, skin, s), status);
  return {
    /** Contact points: the geometric centre of each lane's 键位状态提示区, as an outer-key player hits it. */
    lanes(w, h) {
      return shapes(w, h).map(({ points }) => {
        let a = 0,
          x = 0,
          y = 0;
        points.forEach(([x0, y0], i) => {
          const [x1, y1] = points[(i + 1) % points.length],
            k = x0 * y1 - x1 * y0;
          a += k;
          x += (x0 + x1) * k;
          y += (y0 + y1) * k;
        });
        return [x / (3 * a), y / (3 * a)];
      });
    },
    /** The box around frame and 键位状态提示区: the visible part of the hologram. */
    bounds(w, h) {
      const all = shapes(w, h).flatMap((shape) => shape.points),
        l = DCPreview.layout(w, h, skin, s),
        frame = l.boundary.map(([x, y]) => [l.cx + x * l.scale, l.cy + y * l.scale]);
      all.push(...frame);
      const xs = all.map((p) => p[0]),
        ys = all.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    },
    /** 6.18.19: the preview's pictures (holds, hit effects) loaded and decoded before playing. */
    async prepare() {
      await DCPreviewAssets.load?.();
      await Promise.all(
        [...(DCPreviewAssets.sprites?.values() || [])].map((img) => img.decode?.().catch(() => {})),
      );
    },
    paint(c, w, h, time, held, marks = null) {
      const l = classicFrame(c, w, h, s, { ...view, position: time, marks });
      DCPlayStatus.draw(c, l, status, held);
    },
  };
}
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
  // 6.18.7: 玩法分析 is an optional component (设置 → 可选组件), downloaded the first time
  try {
    if (!(await DCOptional.ensure('hands'))) return;
  } catch (err) {
    return toast('玩法分析组件未能载入：' + err.message);
  }
  DCHandsView.open({
    esc,
    header,
    open: openModal,
    chart: target,
    audio: () => chartAudioUrl(item, target()),
    colors: settings().armColors,
    outline: settings().handsOutline !== false,
    // 6.21.1: the 3D 演出 plays 正解音 and 节拍音 (count-in) as set in 设置 › 声音, as the editor does.
    answer: () => {
      const prefs = soundPrefs('answerSound');
      return {
        prefs,
        record: beatPlayer.record,
        times: DCBeatSound.answers(target(), { holdTails: prefs.holdTails }),
      };
    },
    metronome: () => {
      const prefs = soundPrefs('beatSound');
      return {
        prefs,
        record: beatPlayer.record,
        times: DCBeatSound.metronome(target(), { everyBeat: prefs.everyBeat }),
      };
    },
    // 6.18.7: the song and 正解音 of the 3D stage go through the main volume, as in the editor
    volume: () => settings().volume,
    panel: () => handsPanel(target()),
    // 6.21.4 演出视频: what is written on it, and where the file goes
    download: (blob, name) => download(blob, name),
    info: async () => {
      const ch = target(),
        file = ch.backgroundName
          ? DCLocalLibrary.resolve(item, ch, ch.backgroundName, session.songs, assets)[0]
          : null;
      let cover = null;
      try {
        const record = file && (DCMedia.isStub(file.value) ? await DCMedia.read(file.key) : file.value);
        if (record?.data)
          cover = await createImageBitmap(new Blob([record.data], { type: record.mime || 'image/jpeg' }));
      } catch {}
      return {
        title: item.song.title || '未命名歌曲',
        artist: item.song.artist || '',
        level: String(ch.level),
        tier: C.LEVELS[ch.tier]?.name || '',
        color: C.LEVELS[ch.tier]?.color || '#6b6480',
        name: ch.name === item.song.title ? '' : ch.name || '',
        creator: ch.creator || '',
        cover,
      };
    },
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
/* 6.18.7: 键位测试 alone (设置 → 游玩与判定) is the same window with only the layout pages (mode 'keytest'). */
window.DCKeyTest = () => openPlayLab('keytest');
$('playLabBtn').onclick = () => openPlayLab();
function openPlayLab(mode) {
  if (!ready || !mutationAllowed()) return;
  pause();
  DCProject.sync(session);
  DCPlayLab.open({
    mode,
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
    // 6.21.1: 节拍音 / 正解音 / 打击音 are the website's (设置 › 声音); the playtest reads and writes them
    sounds: () => ({
      metronome: soundPrefs('beatSound'),
      answer: soundPrefs('answerSound'),
      hit: soundPrefs('hitSound'),
    }),
    setSounds: (patch) => {
      for (const [key, value] of Object.entries(patch))
        if (settings()[key]) Object.assign(settings()[key], value);
      settings().metronome = settings().beatSound.enabled;
      syncUI();
      save();
    },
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
}
