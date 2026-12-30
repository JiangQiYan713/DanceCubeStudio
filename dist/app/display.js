/* Copies project state into the form fields, counters and labels. */
'use strict';
function applyTheme() {
  DCWebSettings.theme(settings());
  DCWebSettings.apply();
  // 6.18.24: the tab / launcher icon in the theme's colours
  globalThis.DCAppIcon?.apply(settings());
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
  $('stageTitle').textContent = session.song.title;
  $('stageLevel').textContent = `${C.LEVELS[ch.tier].name} Lv.${ch.level}`;
  $('stageLevel').style.color = C.LEVELS[ch.tier].color;
  $('waveTitle').textContent = session.song.title;
  $('crumbSong').textContent = session.song.title;
  $('audioName').textContent = ch.audioName || '导入 / 替换音乐';
  $('bpmCount').textContent = String(ch.timings.length + 1);
  $('effectCount').textContent = String(ch.effects.filter((e) => 'scroll' in e).length);
  renderBPMList();
  $('noteCount').textContent = ch.notes.filter((n) => !C.isFake(n)).length.toLocaleString();
  $('holdCount').textContent = ch.notes.filter((n) => n.end !== null && !C.isFake(n)).length;
  $('fakeCount').textContent = ch.notes.filter(C.isFake).length;
  $('undoBtn').disabled = panMode || !history.length;
  $('redoBtn').disabled = panMode || !future.length;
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
  // (6.18.7: 主音量 can now also be set in 设置 → 声音)
  if (typeof masterGain !== 'undefined' && masterGain) masterGain.gain.value = p.volume / 100;
  $('lineHeight').value = p.lineRatio * 100;
  $('lineValue').textContent = Math.round(p.lineRatio * 100) + '%';
  $('zoomValue').textContent = p.zoom + '%';
  $('gainValue').textContent = p.waveGain + ' dB';
  $('sensitivityValue').textContent = p.sensitivity + '%';
  setField('beatDelay', p.beatSound.delay2Ms);
  $('metronomeBtn').classList.toggle('active', p.beatSound.enabled || p.answerSound.enabled);
  $('duration').textContent = fmt(totalSeconds());
  $('totalTime').textContent = '/ ' + fmt(totalSeconds());
  $('stageSkin').textContent = skin?.title || '默认皮肤';
  syncExtraUI();
  const show = isShow();
  $('stageStatus').textContent = show ? 'SHOW · OUTER / INNER / SLIDE' : 'CLASSIC 6K';
  $('showBackgroundLabel').hidden = !show;
  $('showBackground').checked = !!p.showUseBackground;
  $('useBackground').closest('label').hidden = show;
  document.body.classList.toggle('show-editing', show);
  document.querySelector('.workspace-heading > .pill').textContent = show ? '秀谱编辑' : '经典六键';
  document.querySelector('.song-summary .tiny-tag').textContent = show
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
  const level = $('stageLevel').textContent;
  $('crumbChart').textContent = level;
  $('chartGroupHint').textContent = level;
  $('startEditBtn').querySelector('span').textContent = '开始制谱 · ' + level;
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
  document.documentElement.classList.toggle('has-selection', !!selection.size);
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
    `基准到线 ${duration.toFixed(4)} 秒（3 ÷ 流速）；内外圈同时出现、反向等距运动。${s.rate !== 1 ? '当前 ' + s.rate + '× 播放时约 ' + (duration / s.rate).toFixed(4) + ' 秒。' : ''}变速按 Effect 分段积分。`;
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
