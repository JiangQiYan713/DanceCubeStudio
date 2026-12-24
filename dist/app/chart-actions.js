/* New / converted show charts and replacing music or background. */
'use strict';
/* 6.14.0: started from the library page's sheet, once the song is open in the editor (pages.js). */
function addClassicChart() {
  if (mutationAllowed() && editableChart()) creationWizard();
}
function addShowChart() {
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
}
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
/* Media lookup prefers the chart's own folder, so a replacement needs a name no packaged file uses. */
function replacementName(raw, map) {
  const clean = raw.replace(/[\\/]/g, '_'),
    dot = clean.lastIndexOf('.'),
    stem = dot > 0 ? clean.slice(0, dot) : clean,
    ext = dot > 0 ? clean.slice(dot) : '',
    prefix = activeSong().assetPrefix || '',
    used = new Set(
      [...map.keys()]
        .filter((key) => key.startsWith(prefix) && key.slice(prefix.length).includes('/'))
        .map((key) => key.split('/').pop()),
    );
  let name = clean;
  for (let i = 2; used.has(name); i++) name = `${stem}-${i}${ext}`;
  return name;
}
$('audioFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !mutationAllowed()) return;
  try {
    if (f.size > 100 * 1024 * 1024 && !DCConvert.isVideo(f)) throw Error('音乐不能超过 100 MB');
    // 6.13.0: music that is not MP3, or a video, can be converted to MP3 first (DCConvert).
    const music = await DCConvert.prepareMusic(f);
    if (!music) return;
    const data = music.data;
    await getAudio().decodeAudioData(data.slice().buffer);
    const next = new Map(assets),
      name = replacementName(music.name, next);
    next.set(activeSong().assetPrefix + name, { data, mime: music.mime || mime(name) });
    await persistAssets(next);
    pause();
    cancelAnalysis();
    beforeChange();
    assets = next;
    delete activeSong().frequencyRange;
    frequencyAudioKey = '';
    for (const ch of session.charts) ch.audioName = name;
    markSongCharts();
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
      next = new Map(assets),
      name = replacementName(f.name, next);
    next.set(activeSong().assetPrefix + name, { data, mime: f.type });
    await persistAssets(next);
    beforeChange();
    assets = next;
    for (const ch of session.charts) ch.backgroundName = name;
    markSongCharts();
    activeSong().song.backgroundName = name;
    bitmap.close?.();
    await loadChartAssets();
    changed();
    toast('背景已替换并缓存');
  } catch (err) {
    toast('背景导入失败：' + err.message);
  }
};
