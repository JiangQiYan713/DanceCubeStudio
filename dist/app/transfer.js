/* Importing and exporting ZIP, MCZ, TXT and JSON. */
'use strict';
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
  for (const [name, value] of songAssets(item)) {
    if (value?.stub) throw Error('媒体尚未读入：' + name);
    if (
      !/\.mc$/i.test(name) &&
      !used.has(name) &&
      !['dc-library.json', 'dc-show.json'].includes(name) &&
      !/^show-\d+-\d+\.json$/i.test(name)
    )
      files.push({ name: folder + name, data: value.data });
  }
  return files;
}
/* chosen: the songs ticked in 整理歌曲. Without them the dialog offers the current song. */
/** 6.11.1: in a package of several songs each song has its own folder, inside its group's folder. */
function songFolder(item) {
  const group = groupName(item.groupId);
  return (
    (group ? DCProject.fileName(group) + '/' : '') +
    DCProject.fileName(item.song.title) +
    '-' +
    item.id.slice(0, 6) +
    '/'
  );
}
/** The group of a song in a package: the old manifest field, else the folder it sits in. */
function packageGroup(item) {
  if (item.group) return String(item.group);
  const parts = String(item.folder || '')
    .split('/')
    .filter(Boolean);
  return parts.length > 1 ? parts[0] : '';
}
function exportModal(chosen) {
  if (!mutationAllowed()) return;
  DCProject.sync(session);
  chosen = Array.isArray(chosen) && chosen.length ? chosen : null;
  openModal(
    header('导出谱面包') +
      `<div class="modal-content">${inEditor() || chosen ? '' : '<p class="notice">要导出部分歌曲：在本地歌曲库点 ⚙ 管理，选好歌曲后点“导出…”。</p>'}<p class="modal-copy">ZIP 是本网页的通用格式，保留假键与 MCZ 原有的谱面 / 音乐 / 背景结构。MCZ 供 Malody 使用；TXT 供舞立方机台使用。</p><form id="packageExportForm"><div class="two-fields"><label class="field">格式<select id="exportFormat"><option value="zip">① ZIP · 网页原生格式（默认）</option><option value="mcz">② MCZ · Malody 格式</option><option value="txt">③ TXT · 舞立方机台包</option></select></label><label class="field">导出范围<select id="exportScope">${chosen ? `<option value="chosen">已选的 ${chosen.length} 首歌曲</option>` : ''}${inEditor() ? '<option value="song">当前歌曲 · 全部难度</option><option value="chart">当前难度</option>' : ''}<option value="library">歌曲库 · 全部歌曲</option></select></label></div><label class="check-line" id="txtMergeLabel"><input id="txtMerge" type="checkbox" checked> 合并同类项：同起同止的双押 / 多押显示黄键</label><p id="txtExportInfo" class="field-hint" hidden>TXT 按基准 BPM 折算实际时刻：经典保留 2 位小数，秀谱最多 8 位，滑条续段保持相邻。所有 TXT 一次打包并附带回读 JSON；JSON 不上传至机台。TXT 不含音频与背景，秀谱 SV 默认关闭。</p><div id="showSVOptions" class="notice" hidden><p>舞立方官方秀谱不支持变速。TXT 默认不导出秀谱 SV；需要保留完整 effect 请保存 ZIP。</p><label class="check-line"><input id="forceShowSV" type="checkbox"> 我已了解官方不支持秀谱变速，仍强制输出秀谱 -sv.txt</label></div><p id="multiPressHint" class="field-hint" hidden>提示：本次导出含 3 押或更多同时按键且等级不为 0 的谱面。玩家常用 0 级标识娱乐 / 整活 / 多押谱，请自行确认定级。</p><div id="mczShowWarning" class="notice" hidden><p>当前范围含秀谱。MCZ仅保留外框普通单点/长条及可表达的时间和SV，内框、滑条及旋转会被舍弃；原始数据备份不保证经Malody重存保留。</p><label><input id="acceptShowLoss" type="checkbox"> 我了解并接受经典六键投影损失</label></div><div id="mczFakeWarning" class="notice" hidden><p>当前范围包含假键（0 长度长条）。Malody 不支持这种写法，打开后再保存会覆盖假键配置。</p><label><input id="acceptFakeLoss" type="checkbox"> 我已了解，仍继续导出 MCZ</label></div><div class="modal-actions"><button type="submit" class="primary">准备一个下载包</button></div></form><div class="button-row"><button id="backupWorkspaceJSON">导出编辑状态 JSON（不含媒体）</button></div></div>`,
  );
  $('exportFormat').value = settings().exportFormat || 'zip';
  function selected() {
    return $('exportScope').value === 'chosen'
      ? chosen
      : $('exportScope').value === 'library'
        ? session.songs
        : $('exportScope').value === 'chart'
          ? [{ ...activeSong(), charts: [chart()] }]
          : [activeSong()];
  }
  function update() {
    const format = $('exportFormat').value;
    $('showSVOptions').hidden =
      format !== 'txt' || !selected().some((s) => s.charts.some((c) => c.mode === 'show'));
    // 6.14.0: songs that are not loaded answer from their stubs (chartStub keeps both flags).
    $('multiPressHint').hidden = !selected().some((s) => s.charts.some(chartMultiPress));
    const fake = selected().some((s) => s.charts.some(chartHasFake));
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
    build();
  };
  /* 6.13.0: built in the task terminal, one song at a time: each song's files are read, written into the
     package and let go again, so a whole library never sits in memory at once. */
  async function build() {
    const format = $('exportFormat').value,
      list = selected(),
      scope = $('exportScope').value,
      merge = $('txtMerge').checked,
      forceSV = $('forceShowSV').checked;
    if (format === 'mcz' && list.some((s) => s.charts.some(chartHasFake)) && !$('acceptFakeLoss').checked) {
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
    const txtEntries = (item) => {
      const classic = item.charts.filter((c) => c.mode !== 'show'),
        shows = item.charts.filter((c) => c.mode === 'show'),
        out = [];
      if (classic.length) out.push(...DCFormats.txtPack(item.song, classic, { merge }).files);
      if (shows.length)
        out.push(
          ...DCShow.txtPack(
            DCShow.manifest(item.song, shows),
            songAssets(item)
              .filter(([, value]) => !DCMedia.isStub(value))
              .map(([name, value]) => ({ name, data: value.data })),
            { includeSV: forceSV, merge },
          ),
        );
      return out;
    };
    // The Android app hands a download over in one file of at most 512 MB (android.js).
    const estimate = list.reduce(
      (n, item) => n + DCMedia.keysOf(item).reduce((m, k) => m + (DCMedia.meta(assets.get(k))?.size || 0), 0),
      0,
    );
    if (window.DC_ANDROID && estimate > 500 * 1048576) {
      toast(
        '约 ' +
          Math.round(estimate / 1048576) +
          ' MB，超过安卓单个文件 512 MB 的上限：请在歌曲库 ⚙ 管理里按分组分批导出',
      );
      return;
    }
    $('modal').close();
    const multi = list.length > 1,
      result = await DCTask.run(
        '导出' +
          (multi ? ' ' + list.length + ' 首歌曲' : '《' + list[0].song.title + '》') +
          ' · ' +
          format.toUpperCase(),
        async (t) => {
          const zip = C.zipWriter(),
            manifest = { format: 'dc-library-1', songs: [] };
          for (const [i, item] of list.entries()) {
            t.check();
            t.progress(i / list.length);
            t.step(
              (multi ? '(' + (i + 1) + '/' + list.length + ') ' : '') + (item.song.title || '未命名歌曲'),
            );
            // 6.14.0: the song's charts are read for this song only, and let go again below.
            pinSong(item.id, 'export');
            let files;
            try {
              const live = await ensureCharts(item.id),
                song = scope === 'chart' ? item : { ...item, charts: live.charts };
              await DCMedia.ensureSong(live);
              const folder = multi ? songFolder(song) : '';
              files =
                format === 'txt'
                  ? txtEntries(song).map((f) => ({ ...f, name: folder + f.name }))
                  : songEntries(song, song.charts, folder, format);
              if (multi && format !== 'txt') manifest.songs.push({ folder, song: song.song });
            } finally {
              unpinSong(item.id, 'export');
            }
            for (const f of files) zip.add(f.name, f.data);
            files = null;
            trimCharts();
            DCMedia.trim(inEditor() ? [session.activeSongId] : []);
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
          if (multi && format !== 'txt')
            zip.add('dc-library.json', new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
          t.check();
          t.step('生成下载包 · ' + (zip.size / 1048576).toFixed(1) + ' MB');
          return zip.finish();
        },
      );
    if (!result.ok) return;
    const time = DCProject.timestamp();
    download(
      result.value,
      packName(list, scope) + '-' + time + (format === 'txt' ? '-txtpack.zip' : '.' + format),
    );
    settings().exportFormat = format;
    save();
    toast('已准备下载包；请点击下载入口保存');
  }
  $('backupWorkspaceJSON').onclick = () => {
    DCProject.sync(session);
    download(
      JSON.stringify(session, null, 2),
      'DanceCube_Workspace-' + DCProject.timestamp() + '.json',
      'application/json',
    );
  };
}
function packName(list, scope) {
  if (scope === 'library') return '歌曲库';
  if (list.length === 1) return DCProject.fileName(list[0].song.title);
  return `歌曲${list.length}首`;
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
        reject(new DOMException('已取消 TXT 导入', 'AbortError'));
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
      for (const bundle of await bundleFromFiles(subset, item.song.title))
        out.push({ ...bundle, group: packageGroup(item) });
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
        for (const bundle of await bundleFromFiles(subset, item.song.title))
          out.push({ ...bundle, group: packageGroup(item) });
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
    const options = await DCTask.aside(requestTXTparameters(files, title));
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
/**
 * groupId: the group for songs that do not bring their own. 6.13.0: runs in the task terminal (DCTask),
 * one step per file; a song made from one music file then opens in the editor for its beat grid.
 */
async function handleImports(fileList, groupId = '') {
  if (!mutationAllowed()) return;
  const list = [...fileList];
  if (!list.length) return;
  const result = await DCTask.run(
    '导入 ' + (list.length === 1 ? list[0].name : list.length + ' 个文件'),
    (t) => importFiles(list, groupId, t),
  );
  if (!result.ok || !result.value) return;
  const { count, wizard } = result.value;
  if (wizard) {
    if (!inEditor()) {
      await DCPages.open(wizard.songId, wizard.chartId, 'edit');
      if (!inEditor()) return count;
    }
    creationWizard(true);
  }
  return count;
}
async function importFiles(fileList, groupId, t) {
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
    for (const [i, f] of files.entries()) {
      t.check();
      t.progress(i / files.length);
      t.step('读取 ' + f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB');
      try {
        if (f.size > 150 * 1024 * 1024) throw Error('文件超过 150 MB');
        if (/\.(zip|mcz)$/i.test(f.name)) {
          bundles.push(
            ...(await bundleFromFiles(await C.unzip(await f.arrayBuffer()), f.name.replace(/\.[^.]+$/, ''))),
          );
        } else if (DCConvert.isMedia(f)) {
          // 6.13.0: music that is not MP3, or a video, can be converted to MP3 first (DCConvert).
          const music = await DCConvert.prepareMusic(f, t);
          if (!music) {
            errors.push(f.name + '：未添加');
            continue;
          }
          const data = music.data;
          await getAudio().decodeAudioData(data.slice().buffer);
          const name = music.name.replace(/[\\/]/g, '_'),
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
              bundles.push({
                song: item.song,
                charts: item.charts,
                files: [],
                missingAssets: true,
                group: next.library.groups.find((g) => g.id === item.groupId)?.name,
              });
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
        if (e?.name === 'AbortError') throw e;
        errors.push(f.name + '：' + e.message);
      }
    }
  t.check();
  if (!bundles.length) {
    if (errors.length) throw Error(errors.join('；'));
    return null;
  }
  t.commit();
  t.step('写入歌曲库 · ' + bundles.length + ' 首');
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
      groupId: bundle.group ? groupFor(bundle.group) : groupId,
    });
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
  // 6.13.0: only the editor holds a song's music; from the library page the files are only stored.
  if (inEditor()) await loadChartAssets();
  else DCMedia.trim([]);
  changed();
  flushSave();
  window.DCPages?.refresh();
  toast(
    `已添加 ${bundles.length} 首歌曲，原歌曲保留` +
      (errors.length ? '；部分文件未导入：' + errors.join('；') : ''),
  );
  for (const e of errors) t.log('未导入：' + e, 'warn');
  return {
    count: bundles.length,
    wizard:
      bundles.length === 1 && bundles[0].newAudio ? { songId: added.id, chartId: added.charts[0].id } : null,
  };
}
/** 6.13.0: the file chooser of 新建 → 从文件添加; songs go into groupId (the library page's tab). */
let importGroup = '';
/* 6.16.0: 导入谱包 and 导入音乐媒体 are two entries; the file list offers what each one takes (both still go
   through handleImports, so a file of the other kind is read all the same). */
const PICK_ACCEPT = {
  package: '.zip,.mcz,.mc,.json,.txt',
  media: 'audio/*,video/*,.ogg,.mp3,.wav,.flac,.m4a,.mp4,.webm',
  all: '.zip,.mcz,.mc,.json,.txt,audio/*,video/*',
};
function pickFiles(groupId = '', kind = 'all') {
  if (!mutationAllowed()) return;
  importGroup = groupId;
  $('chartFile').accept = PICK_ACCEPT[kind] || PICK_ACCEPT.all;
  $('chartFile').click();
}
$('chartFile').onchange = (e) => {
  const files = [...e.target.files],
    group = importGroup;
  importGroup = '';
  e.target.value = '';
  handleImports(files, group).catch((err) => toast('导入失败：' + err.message));
};
