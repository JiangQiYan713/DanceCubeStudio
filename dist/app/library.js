/* Song and difficulty library: list, switch, merge, delete and media lookup. */
'use strict';
const activeSong = () => session.songs.find((s) => s.id === session.activeSongId);
function updateSongTitles() {
  $$('[data-song-title]').forEach((el) => {
    const s = session.songs.find((s) => s.id === el.dataset.songTitle);
    if (s) el.textContent = s.song.title;
  });
}
/* Song covers are small thumbnails since 6.13.0 (DCCovers, covers.js): a list never reads full pictures. */
function songCoverURL(item) {
  return DCCovers.url(item);
}
/* 6.14.0: the editor shows only what is being edited: the song, its group and the difficulty. Songs,
   difficulties and groups are made, sorted and deleted on the library page (pages.js). */
function renderLibrary() {
  DCProject.sync(session);
  const item = activeSong(),
    ch = chart(),
    group = libraryGroups().find((g) => g.id === item.groupId),
    fakes = ch.mode === 'show' ? ch.showStats.fake : ch.notes.filter(C.isFake).length,
    signature = JSON.stringify([
      item.id,
      item.song.title,
      item.song.artist,
      group?.name,
      ch.id,
      ch.name,
      ch.level,
      ch.tier,
      ch.mode,
      ch.backgroundName,
      ch.rec?.status,
      ch.notes.length,
      ch.shownotes?.length,
      chartUnits(ch),
      fakes,
      item.charts.length,
    ]);
  if (signature === librarySignature) return;
  librarySignature = signature;
  // 6.15.0 谱面信息: the figures of the difficulty in use sit in the song's own summary, under its name.
  $('songStats').innerHTML =
    `<span class="song-stats-level" style="--tier:${C.LEVELS[ch.tier].color}">${esc(C.LEVELS[ch.tier].name)} ${esc(String(ch.level))}</span>${ch.mode === 'show' ? '<span>秀谱</span>' : ''}<span>${esc(String(chartUnits(ch)))} 物量</span>${fakes ? `<span>${fakes} 假键</span>` : ''}<span>共 ${item.charts.length} 个难度</span><span>分组：${group ? esc(group.name) : '未分组'}</span>${ch.rec?.status === 'pending' ? '<span class="rec-badge">REC</span>' : ''}`;
}
$('startEditBtn').onclick = openWorkspace;
$('crumbBtn').onclick = openLibrary;
/* 6.15.0 合并难度: one song has one music file, one title, one artist and one cover. Merging moves the
   difficulties of the same song, kept as another library entry, into this one. Checked in three tiers:
   title, music length, BPM and Offset; then the artist; then the music and cover files (size + checksum).
   A first-tier difference must be confirmed; when the files differ the user keeps one of them. */
const mergeText = (v) =>
  String(v || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
function mergeFile(item, field) {
  const ch = item.charts.find((c) => c.id === item.activeChartId) || item.charts[0];
  if (!ch?.[field]) return null;
  const found = DCLocalLibrary.resolve(item, ch, ch[field], session.songs, assets)[0];
  return found ? { ...found, meta: DCMedia.meta(found.value), chart: ch } : null;
}
function mergeTiming(item) {
  const ch = item.charts.find((c) => c.id === item.activeChartId) || item.charts[0];
  return { bpm: Number(ch?.timings?.[0]?.bpm ?? ch?.bpm), offset: Number(ch?.offset) };
}
/** Length of a song's music in seconds (from the file's own header), or null. */
async function mergeDuration(item) {
  const file = mergeFile(item, 'audioName');
  if (!file) return null;
  const record = DCMedia.isStub(file.value) ? await DCMedia.read(file.key) : file.value;
  if (!record?.data) return null;
  const url = URL.createObjectURL(new Blob([record.data], { type: record.mime || 'audio/mpeg' }));
  try {
    return await new Promise((resolve) => {
      const a = new Audio();
      const done = (v) => {
        clearTimeout(timer);
        a.removeAttribute('src');
        resolve(v);
      };
      const timer = setTimeout(() => done(null), 4000);
      a.preload = 'metadata';
      a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : null);
      a.onerror = () => done(null);
      a.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
/* m:ss.s — 6.16.0: rounded once, so 239.96 s is 4:00.0 and never 3:60. */
function mergeClock(v) {
  if (v === null || !Number.isFinite(v)) return '无法读取';
  const tenths = Math.round(Math.max(0, v) * 10),
    sec = (tenths % 600) / 10;
  return Math.floor(tenths / 600) + ':' + (sec < 10 ? '0' : '') + sec.toFixed(1);
}
/** Same tempo, or one is twice the other (230 and 115 count the same music). */
function mergeBpm(a, b) {
  if (!(a > 0 && b > 0)) return { ok: null, note: '' };
  const r = a > b ? a / b : b / a;
  if (Math.abs(r - 1) < 1e-6) return { ok: true, note: '' };
  if (Math.abs(r - 2) < 2e-3 || Math.abs(r - 4) < 4e-3)
    return { ok: true, note: '（' + Math.round(r) + ' 倍关系，同一节奏）' };
  return { ok: false, note: '' };
}

/* ---- 6.16.0: what two recordings share, from their sound (DCAudioAlign in a worker) ---- */
const alignCache = new Map();
async function alignFeatures(file, say) {
  const key = file.meta.size + ':' + file.meta.crc;
  if (alignCache.has(key)) return alignCache.get(key);
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (typeof Worker === 'undefined' || !Offline || !window.DCAudioAlign)
    throw Error('此环境不能解码和比对音乐');
  const record = DCMedia.isStub(file.value) ? await DCMedia.read(file.key) : file.value;
  if (!record?.data) throw Error('读不到音乐文件');
  say('解码 ' + file.name.split('/').pop());
  const buffer = await new Offline(1, 1, 22050).decodeAudioData(record.data.slice().buffer),
    mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / buffer.numberOfChannels;
  }
  const worker = new Worker('js/chart/align-worker.js?v=6.18.22');
  try {
    const fx = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => {
        if (e.data.type === 'progress')
          say('分析 ' + file.name.split('/').pop() + ' · ' + Math.round(e.data.value * 100) + '%');
        if (e.data.type === 'done') resolve(e.data.fx);
        if (e.data.type === 'error') reject(Error(e.data.message));
      };
      worker.onerror = (e) => reject(Error(e.message || '分析失败'));
      worker.postMessage({ samples: mono.buffer, rate: buffer.sampleRate }, [mono.buffer]);
    });
    alignCache.set(key, fx);
    while (alignCache.size > 4) alignCache.delete(alignCache.keys().next().value);
    return fx;
  } finally {
    worker.terminate();
  }
}
/** Notes of a song's difficulties whose time has no music in the other recording. */
function mergeStranded(item, map) {
  let count = 0;
  for (const ch of item.charts) {
    if (ch.stub || !Array.isArray(ch.notes)) continue;
    for (const n of ch.notes) {
      const t = C.beatToTime(ch, C.beatValue(n.beat));
      if (Number.isFinite(t) && map(t) === null) count++;
    }
  }
  return count;
}
async function mergeAlign(target, source, report, say) {
  // Both at once: each recording is measured in its own worker.
  const [fa, fb] = await Promise.all([
    alignFeatures(report.audio.target, say),
    alignFeatures(report.audio.source, say),
  ]);
  say('比对两份音乐');
  const result = await DCAudioAlign.compare(fa, fb, () => new Promise((r) => setTimeout(r, 0)));
  const [liveTarget, liveSource] = [await ensureCharts(target.id), await ensureCharts(source.id)];
  result.strandedSource = mergeStranded(liveSource, (t) => DCAudioAlign.mapBack(result, t));
  result.strandedTarget = mergeStranded(liveTarget, (t) => DCAudioAlign.mapForward(result, t));
  result.main = DCAudioAlign.mainShift(result);
  return result;
}
/** Two bars, one per recording: the shared pieces in matching colours, the rest hatched. */
function mergeTimeline(align, names) {
  const span = Math.max(align.sound.a.end, align.sound.b.end, 1),
    pct = (t) => ((Math.max(0, t) / span) * 100).toFixed(2) + '%',
    bar = (side, end, label) =>
      `<div class="merge-bar"><span class="merge-bar-name">${esc(label)}</span><div class="merge-bar-track" style="width:${pct(end)}">${align.pieces
        .map(
          (p, i) =>
            `<i class="merge-piece" style="left:${((p[side][0] / end) * 100).toFixed(2)}%;width:${(((p[side][1] - p[side][0]) / end) * 100).toFixed(2)}%;--hue:${(i * 67) % 360}" title="${mergeClock(p[side][0])}–${mergeClock(p[side][1])}"></i>`,
        )
        .join('')}</div><small>${mergeClock(end)}</small></div>`;
  return bar('a', align.sound.a.end, names[0]) + bar('b', align.sound.b.end, names[1]);
}
const ALIGN_KIND = {
  same: '同一份音乐，时间完全对齐',
  shifted: '同一首音乐，只是开头或结尾的长短不同',
  edited: '同一首音乐的不同剪辑：有共同的段落，也有只在一边的段落',
  different: '没有找到共同的音乐段落：可能不是同一首歌',
};
async function mergeCheck(target, source) {
  const [ta, sa] = [mergeFile(target, 'audioName'), mergeFile(source, 'audioName')],
    [tc, sc] = [mergeFile(target, 'backgroundName'), mergeFile(source, 'backgroundName')],
    [tt, st] = [mergeTiming(target), mergeTiming(source)],
    [td, sd] = await Promise.all([mergeDuration(target), mergeDuration(source)]);
  const sameFile = (x, y) =>
    !x && !y ? true : !x || !y ? false : x.meta.size === y.meta.size && x.meta.crc === y.meta.crc;
  const time = mergeClock;
  const fileText = (f) =>
    f ? f.name.split('/').pop() + ' · ' + Math.max(1, Math.round(f.meta.size / 1024)) + ' KB' : '没有';
  const rows = [
    [
      1,
      '曲名',
      target.song.title,
      source.song.title,
      mergeText(target.song.title) === mergeText(source.song.title),
    ],
    [1, '音乐时长', time(td), time(sd), td === null || sd === null ? null : Math.abs(td - sd) <= 0.5],
    [1, 'BPM', String(tt.bpm), String(st.bpm) + mergeBpm(tt.bpm, st.bpm).note, mergeBpm(tt.bpm, st.bpm).ok],
    [1, 'Offset', tt.offset + ' ms', st.offset + ' ms', Math.abs(tt.offset - st.offset) < 0.5],
    [
      2,
      '艺术家',
      target.song.artist,
      source.song.artist,
      mergeText(target.song.artist) === mergeText(source.song.artist),
    ],
    [3, '音乐文件', fileText(ta), fileText(sa), sameFile(ta, sa)],
    [3, '曲绘', fileText(tc), fileText(sc), sameFile(tc, sc)],
  ];
  return {
    rows,
    audio: { target: ta, source: sa },
    cover: { target: tc, source: sc },
    durations: [td, sd],
    timing: [tt, st],
  };
}
function mergeSongsModal(targetId = session.activeSongId) {
  if (!mutationAllowed()) return;
  if (session.songs.length < 2) {
    toast('歌曲库里至少要有两首歌，才能合并同一首歌的难度');
    return;
  }
  const target = session.songs.find((s) => s.id === targetId);
  if (!target) return;
  // The same title first: those are the likely copies of this song.
  const options = session.songs
    .filter((s) => s.id !== target.id)
    .sort(
      (x, y) =>
        (mergeText(y.song.title) === mergeText(target.song.title)) -
        (mergeText(x.song.title) === mergeText(target.song.title)),
    );
  openModal(
    header('合并同一首歌的难度 · 实验室') +
      `<div class="modal-content merge-modal"><p class="notice">实验室功能：同一首歌的不同版本（不同谱师、不同剪辑）也可以作为几首歌分别保留在歌曲库里，用分组放在一起，这是更稳妥的做法。</p><p class="modal-copy">把另一条记录里<b>同一首歌</b>的难度移进“${esc(target.song.title)}”。一首歌只有一个音乐、曲名、艺术家和曲绘，不同的歌请用分组归类。可以撤销，建议先导出备份。</p><label class="field">另一条记录<select id="mergeSourceSong">${options.map((s) => `<option value="${esc(s.id)}">${mergeText(s.song.title) === mergeText(target.song.title) ? '★ ' : ''}${esc(s.song.title || '未命名歌曲')} · ${esc(s.song.artist || '未填写艺术家')} · ${s.charts.length} 个难度</option>`).join('')}</select></label><div id="mergeReport" class="merge-report"><p class="field-hint">正在核对…</p></div><div class="modal-actions"><button data-close>取消</button><button id="confirmMergeSongs" class="primary" disabled>合并难度</button></div></div>`,
  );
  let report = null,
    run = 0;
  const mark = (ok) =>
    ok === null
      ? '<i class="merge-unknown">?</i>'
      : ok
        ? '<i class="merge-ok">✓</i>'
        : '<i class="merge-bad">✗</i>';
  const tiers = {
    1: '第一级：曲名、音乐时长、BPM、Offset',
    2: '第二级：艺术家',
    3: '第三级：音乐文件与曲绘',
  };
  const chartList = (item) =>
    item.charts
      .map(
        (c) =>
          `${esc(c.name)}${c.level !== undefined ? ' ' + esc(String(c.level)) : ''}${c.creator ? ' · ' + esc(c.creator) : ''}`,
      )
      .join('<br>');
  /* The rows the music comparison can settle: the length, and whether the beat grids meet once the
     recordings are lined up. */
  const settle = (result) => {
    const rows = result.rows.map((r) => [...r]),
      al = result.align;
    if (!al) return rows;
    const [td, sd] = result.durations;
    if (rows[1][4] === false && (al.kind === 'same' || al.kind === 'shifted')) {
      rows[1][4] = true;
      rows[1][3] += '（音乐相同，只是' + (sd < td ? '更短' : '更长') + '）';
    }
    const shift = al.main;
    if (shift !== null) {
      const [tt, st] = result.timing,
        beat = 60 / Math.max(tt.bpm || 0, st.bpm || 0, 1),
        // The first beat of each chart, in the target's music.
        a0 = -(tt.offset || 0) / 1000,
        b0 = -(st.offset || 0) / 1000 - shift,
        d = ((((a0 - b0) % beat) + beat * 1.5) % beat) - beat / 2;
      rows[3][3] += ' · 对齐后节拍差 ' + Math.round(d * 1000) + ' ms';
      rows[3][4] = Math.abs(d) < 0.015;
    }
    return rows;
  };
  let alignNote = '';
  const draw = () => {
    const result = report,
      source = session.songs.find((s) => s.id === $('mergeSourceSong').value),
      rows = settle(result),
      al = result.align,
      kept = {
        mergeAudio: document.querySelector('input[name="mergeAudio"]:checked')?.value,
        mergeCover: document.querySelector('input[name="mergeCover"]:checked')?.value,
        sure: $('mergeSure')?.checked,
      };
    const firstBad = rows.some((r) => r[0] === 1 && r[4] === false),
      audioDiff = result.audio.target && result.audio.source && !rows[5][4],
      coverDiff = result.cover.target && result.cover.source && !rows[6][4];
    const choose = (name, label, options, chosen) =>
      `<fieldset class="merge-keep"><legend>${label}</legend>${options
        .map(
          ([value, text]) =>
            `<label><input type="radio" name="${name}" value="${value}" ${value === chosen ? 'checked' : ''}><span>${text}</span></label>`,
        )
        .join('')}</fieldset>`;
    const fitText = (n, whose) =>
      n
        ? `<small class="merge-warn-line">${whose}有 ${n} 个音符落在对方没有的段落，统一后这些音符没有对应的音乐。</small>`
        : '';
    const audioDefault =
      kept.mergeAudio ||
      (al && (al.kind === 'same' || al.kind === 'shifted') ? 'target' : al ? 'each' : 'target');
    const audioBox = !audioDiff
      ? ''
      : `<section class="merge-audio"><h4>音乐内容比对</h4>${
          al
            ? `<p class="merge-kind" data-kind="${al.kind}">${ALIGN_KIND[al.kind]}（共同部分约占 ${Math.round(al.shared * 100)}%）</p>${mergeTimeline(al, ['本曲', '另一条'])}<ul class="merge-pieces">${al.pieces
                .map(
                  (p) =>
                    `<li>本曲 ${mergeClock(p.a[0])}–${mergeClock(p.a[1])} = 另一条 ${mergeClock(p.b[0])}–${mergeClock(p.b[1])} · 另一条${p.shift >= 0 ? '晚' : '早'} ${Math.abs(p.shift * 1000).toFixed(1)} ms · 相似度 ${Math.round(p.likeness * 100)}%</li>`,
                )
                .join(
                  '',
                )}${al.onlyA.map((g) => `<li class="only">只在本曲：${mergeClock(g[0])}–${mergeClock(g[1])}</li>`).join('')}${al.onlyB.map((g) => `<li class="only">只在另一条：${mergeClock(g[0])}–${mergeClock(g[1])}</li>`).join('')}</ul>`
            : `<p class="field-hint" id="mergeAlignState">${esc(alignNote || '正在比对两份音乐…')}</p>`
        }${choose(
          'mergeAudio',
          '音乐文件不同，怎么处理？',
          [
            [
              'target',
              `统一用本曲的音乐${al && al.main !== null ? `，另一条的难度 Offset 自动${al.main >= 0 ? '加' : '减'} ${Math.abs(al.main * 1000).toFixed(1)} ms` : ''}${al ? fitText(al.strandedSource, '另一条的难度里') : ''}`,
            ],
            [
              'source',
              `统一用另一条的音乐${al && al.main !== null ? `，本曲的难度 Offset 自动${al.main >= 0 ? '减' : '加'} ${Math.abs(al.main * 1000).toFixed(1)} ms` : ''}${al ? fitText(al.strandedTarget, '本曲的难度里') : ''}`,
            ],
            ['each', '各难度保留自己的音乐（剪辑不同时最稳妥；歌曲下会有两个音乐文件）'],
          ],
          audioDefault,
        )}</section>`;
    $('mergeReport').innerHTML =
      `<h4>难度与谱师（谱师记录在各自的难度上，合并后不变）</h4><table class="merge-table"><thead><tr><th></th><th>本曲</th><th>另一条</th></tr></thead><tbody><tr><th>难度</th><td>${chartList(target)}</td><td>${chartList(source)}</td></tr></tbody></table>` +
      [1, 2, 3]
        .map(
          (tier) =>
            `<h4>${tiers[tier]}</h4><table class="merge-table"><thead><tr><th></th><th>本曲</th><th>另一条</th><th></th></tr></thead><tbody>${rows
              .filter((r) => r[0] === tier)
              .map(
                (r) =>
                  `<tr class="${r[4] === false ? 'differs' : ''}"><th>${r[1]}</th><td>${esc(r[2] || '—')}</td><td>${esc(r[3] || '—')}</td><td>${mark(r[4])}</td></tr>`,
              )
              .join('')}</tbody></table>`,
        )
        .join('') +
      audioBox +
      (firstBad
        ? `<p class="merge-warning">第一级有不一致：看起来不是同一首歌（或音乐、BPM、Offset 不同，合并后部分难度可能对不上拍）。不同的歌请用分组归类。</p><label class="check-line"><input type="checkbox" id="mergeSure" ${kept.sure ? 'checked' : ''}> 我确认这是同一首歌，仍要合并</label>`
        : '') +
      (coverDiff
        ? choose(
            'mergeCover',
            '曲绘不同，保留哪个？',
            [
              ['target', `本曲（${esc(target.song.title)}）`],
              ['source', `另一条（${esc(source.song.title)}）`],
            ],
            kept.mergeCover || 'target',
          )
        : '') +
      `<p class="field-hint">合并后保留本曲的曲名和艺术家；另一条记录的难度移入后，这条记录从歌曲库移除。</p>`;
    const sure = $('mergeSure');
    $('confirmMergeSongs').disabled = !!sure && !sure.checked;
    if (sure) sure.onchange = () => ($('confirmMergeSongs').disabled = !sure.checked);
  };
  const update = async () => {
    const mine = ++run,
      source = session.songs.find((s) => s.id === $('mergeSourceSong').value);
    $('confirmMergeSongs').disabled = true;
    $('mergeReport').innerHTML = '<p class="field-hint">正在核对…</p>';
    const result = await mergeCheck(target, source).catch((e) => ({ error: e }));
    if (mine !== run || !$('mergeReport')) return;
    if (result.error) {
      $('mergeReport').innerHTML = `<p class="field-hint">无法核对：${esc(result.error.message)}</p>`;
      return;
    }
    report = result;
    alignNote = '';
    draw();
    if (!result.audio.target || !result.audio.source || result.rows[5][4]) return;
    // The music differs as a file: whether it is the same music is measured on its sound.
    try {
      const al = await mergeAlign(target, source, result, (text) => {
        if (mine !== run) return;
        alignNote = '正在比对两份音乐：' + text + '…';
        if ($('mergeAlignState')) $('mergeAlignState').textContent = alignNote;
      });
      if (mine !== run || !$('mergeReport')) return;
      report.align = al;
    } catch (e) {
      if (mine !== run || !$('mergeReport')) return;
      alignNote = '无法比对音乐内容：' + e.message + '。仍可按上面的核对结果合并。';
    }
    draw();
  };
  $('mergeSourceSong').onchange = update;
  update();
  $('confirmMergeSongs').onclick = async () => {
    if (!mutationAllowed() || !report) return;
    const sourceId = $('mergeSourceSong').value,
      keepAudio = document.querySelector('input[name="mergeAudio"]:checked')?.value || 'target',
      keepCover = document.querySelector('input[name="mergeCover"]:checked')?.value || 'target';
    try {
      pause();
      cancelAnalysis();
      // Both songs' charts and files go into the merged song, so they are read first.
      await ensureCharts(target.id);
      await ensureCharts(sourceId);
      await DCMedia.ensureSongs(session.songs.filter((s) => s.id === target.id || s.id === sourceId));
      const source = session.songs.find((s) => s.id === sourceId),
        movedIds = new Set(source.charts.map((c) => c.id)),
        result = DCProject.mergeSongs(session, assets, target.id, sourceId),
        merged = result.project.songs.find((s) => s.id === target.id);
      // One music file and one cover for every difficulty: the one the user kept (or the same file).
      const unify = (field, keep, files) => {
        const own = files.target,
          other = files.source;
        if (!own && !other) return;
        const keptName = keep === 'source' || !own ? null : own.name;
        const sourceFolder = 'merged-' + sourceId + '/';
        for (const ch of merged.charts) {
          const fromSource = movedIds.has(ch.id) || ch.filename?.startsWith(sourceFolder);
          if (keptName) {
            if (fromSource) ch[field] = keptName;
          } else if (other) {
            if (!fromSource) ch[field] = sourceFolder + other.name;
          }
        }
      };
      // 6.16.0: the music the difficulties now share is lined up with the one each was written for.
      const shift = report.align?.main;
      if (keepAudio !== 'each' && report.audio.target && report.audio.source && Number.isFinite(shift)) {
        const sourceFolder = 'merged-' + sourceId + '/';
        for (const ch of merged.charts) {
          const fromSource = movedIds.has(ch.id) || ch.filename?.startsWith(sourceFolder);
          if (keepAudio === 'target' && fromSource)
            ch.offset = Math.round(((ch.offset || 0) + shift * 1000) * 10) / 10;
          if (keepAudio === 'source' && !fromSource)
            ch.offset = Math.round(((ch.offset || 0) - shift * 1000) * 10) / 10;
        }
      }
      if (keepAudio !== 'each') unify('audioName', keepAudio, report.audio);
      unify('backgroundName', keepCover, report.cover);
      deletionBusy = true;
      await DCMedia.persist(result.assets);
      deletionBusy = false;
      beforeChange();
      session = keepUnchanged(result.project, [target.id]);
      assets = result.assets;
      libraryRevision++;
      librarySignature = '';
      selection.clear();
      audioBuffer = null;
      loadedAudioName = '';
      analysis = null;
      position = session.view.position || 0;
      rebuildCaches();
      if (inEditor()) await loadChartAssets();
      else DCMedia.trim([]);
      changed();
      flushSave();
      $('modal').close();
      window.DCPages?.refresh();
      toast('已把难度合并进《' + target.song.title + '》，可撤销');
    } catch (error) {
      deletionBusy = false;
      toast('合并失败：' + error.message);
    }
  };
}
async function switchSong(id, { load = true } = {}) {
  DCShowEdit.cancel();
  drag = null;
  if (id === session.activeSongId) return;
  if (!mutationAllowed()) return;
  // 6.14.0: the song's notes are read before it becomes the active one.
  await ensureCharts(id);
  if (id === session.activeSongId || !mutationAllowed()) return;
  pause();
  cancelAnalysis();
  if (saveTimer) flushSave(false); // 6.12.0: what waits for the autosave goes before the song changes
  DCProject.sync(session);
  DCProject.activate(session, id);
  DCHistory.own(activeSong());
  position = session.view.position || 0;
  selection.clear();
  clipboard = [];
  audioBuffer = null;
  loadedAudioName = '';
  analysis = null;
  gridSignature = '';
  librarySignature = '';
  rebuildCaches();
  syncUI();
  if (load) await loadChartAssets();
  save();
}
/** 6.13.0: the editor is the page in use (other pages never load a song's music or pictures). */
const inEditor = () => !window.DCPages || DCPages.current === 'editor';
/**
 * 6.13.0: opens one song at one difficulty, before the library page shows 编辑 or 试玩. Reads the song's
 * files and decodes its music; t is the DCTask that shows the steps (its 停止 ends the wait).
 */
async function openChart(songId, chartId, t) {
  if (!mutationAllowed()) throw Error('请先完成或取消当前任务');
  if (songId !== session.activeSongId) {
    t?.step('切换歌曲');
    await switchSong(songId, { load: false });
    if (session.activeSongId !== songId) throw Error('歌曲未能切换');
  }
  if (session.activeChartId !== chartId) {
    session.activeChartId = chartId;
    selection.clear();
    rebuildCaches();
  }
  const item = activeSong(),
    bytes = DCMedia.keysOf(item).reduce((n, k) => n + (DCMedia.meta(assets.get(k))?.size || 0), 0);
  t?.step('读取音乐与图片 · ' + (bytes / 1048576).toFixed(1) + ' MB');
  await DCMedia.ensureSong(item);
  t?.check();
  t?.step('解码音乐');
  await loadChartAssets();
  t?.check();
  syncUI();
  save();
  if (!audioBuffer && chart().audioName) toast('对应音乐未在缓存中找到，请重新导入音乐');
}
/** 6.13.0: leaving the editor lets go of the song's decoded music, pictures and file bytes. */
function releaseSong() {
  pause();
  cancelAnalysis();
  audioBuffer = null;
  loadedAudioName = '';
  analysis = null;
  frequencyAudioKey = '';
  backgroundImage?.close?.();
  backgroundImage = null;
  shownBackground = null;
  DCMedia.trim([]);
}
/* The background and cover shown now, by file, so a new song never shows the previous picture. */
let shownBackground = null;
function showBackground(key, picture, record) {
  backgroundImage?.close?.();
  backgroundImage = picture;
  shownBackground = key;
  if (coverObjectURL) {
    URL.revokeObjectURL(coverObjectURL);
    coverObjectURL = null;
  }
  if (picture && record) {
    const url = URL.createObjectURL(new Blob([record.data], { type: record.mime || 'image/jpeg' }));
    coverObjectURL = url;
    $('songCover').style.backgroundImage = `url("${url}")`;
    $('songCover').textContent = '';
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } else {
    $('songCover').style.backgroundImage = '';
    $('songCover').textContent = 'DC';
  }
  drawDirty = true;
}
async function loadChartAssets() {
  // 6.11.1: a different picture is taken down at once, before anything is read or decoded.
  const first = chart(),
    backgroundKey = activeSong().assetPrefix + (first.backgroundName || '');
  if (backgroundKey !== shownBackground) showBackground(backgroundKey, null, null);
  // 6.11.0: only the song in use holds its media in memory; it gets its backup copy now.
  const using = session.activeSongId;
  await DCMedia.ensureSong(activeSong());
  if (session.activeSongId !== using) return;
  DCMedia.trim();
  DCBackups.ensure(using);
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
    audioKey = activeSong().assetPrefix + ch.audioName,
    pictureKey = activeSong().assetPrefix + (ch.backgroundName || '');
  // The picture first: it decodes in a moment, the music takes seconds.
  if (pictureKey !== shownBackground || !backgroundImage) {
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
    showBackground(pictureKey, picture, bg);
  }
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
  position = C.clamp(position, minTime(), totalSeconds());
  syncUI();
  // 6.11.1: without 自动分析 nothing is read or worked out until 分析当前歌曲 is pressed.
  if (audioBuffer && !autoAnalysis()) showAnalysisState();
  else if (audioBuffer) {
    const id = ch.audioName + ':' + DCMedia.meta(record).crc + ':' + ch.bpm;
    analysisCacheId = id;
    try {
      const cached = await DCAnalysisCache.get(id);
      if (cached?.version === 4) {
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
/** The media record of a chart's file; null when it is missing or its bytes are not loaded (DCMedia). */
function assetRecord(name, ch = chart(), item = activeSong()) {
  const scoped = new Map(songAssets(item)),
    dir = (ch.filename || '').includes('/') ? ch.filename.slice(0, ch.filename.lastIndexOf('/') + 1) : '',
    found =
      scoped.get(dir + name) ||
      scoped.get(name) ||
      [...scoped].find(([key]) => key.split('/').pop() === name?.split('/').pop())?.[1];
  return found && !DCMedia.isStub(found) ? found : null;
}
function safeName() {
  return DCProject.fileName(session.song.title);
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
  $('deleteLocalBackup').onclick = async () => {
    try {
      const live = await ensureCharts(item.id),
        one = ch && live.charts.find((c) => c.id === ch.id);
      await DCMedia.ensureSong(live);
      download(
        C.zipStore(songEntries(live, one ? [one] : live.charts)),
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
    saveTimer = null;
    $$('#modal button,#modal input').forEach((el) => (el.disabled = true));
    $('deleteLocalState').textContent = '正在删除本地文件与关联缓存…';
    try {
      await writeChain.catch(() => {});
      const plan = DCLocalLibrary.plan(session, assets, { songId, chartId });
      await applyDeletion(plan, [songId]);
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
/** Commits a deletion plan (DCLocalLibrary.plan): the library first, then the files nobody uses. */
async function applyDeletion(plan, songIds) {
  plan.project.savedAt = Math.max(Date.now(), (session.savedAt || 0) + 1);
  plan.project.clipboard = [];
  plan.project.view.selection = [];
  // 6.14.0: the song that becomes active (the old one was deleted) is loaded before it takes over;
  // keepUnchanged then carries its loaded charts into the new library.
  const nextActive = plan.project.songs.find((s) => s.id === plan.project.activeSongId);
  if (nextActive?.charts.some((c) => c.stub)) await ensureCharts(nextActive.id);
  session = keepUnchanged(plan.project, songIds);
  assets = plan.assets;
  // The library is saved first; the files and analyses nobody uses any more go afterwards.
  deletionBusy = false;
  flushSave();
  await writeChain.catch(() => {});
  await DCMedia.drop(plan.removedKeys);
  await DCAnalysisCache.forget(plan.analysisPrefixes, true);
  if (plan.whole) await DCStore.write({ del: songIds.map((id) => 'backup:' + id) }).catch(() => {});
  history = [];
  future = [];
  selection.clear();
  clipboard = [];
  pendingTiming = null;
  timingOrigin = null;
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
  writeLocal();
  rebuildCaches();
  syncUI();
  if (plan.activeChanged && inEditor()) await loadChartAssets();
  else if (audioBuffer && !analysis && autoAnalysis()) runAnalysis(false).catch(() => {});
  window.DCPages?.refresh();
}
/** Deletes whole songs at once in the task terminal, without asking (the callers ask first). 6.18.6: also for
    replacing an unchanged built-in song with its new version. */
async function deleteSongsNow(ids, title = '删除 ' + ids.length + ' 首歌曲') {
  return DCTask.run(title, async (t) => {
    deletionBusy = true;
    libraryRevision++;
    pause();
    cancelAnalysis();
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      await writeChain.catch(() => {});
      t.step('整理要删除的文件');
      let plan = null;
      for (const [i, id] of ids.entries()) {
        t.check();
        t.progress(i / ids.length);
        const next = DCLocalLibrary.plan(plan ? plan.project : session, plan ? plan.assets : assets, {
          songId: id,
        });
        plan = plan
          ? {
              ...next,
              activeChanged: plan.activeChanged || next.activeChanged,
              removedKeys: [...plan.removedKeys, ...next.removedKeys],
              analysisPrefixes: [...plan.analysisPrefixes, ...next.analysisPrefixes],
              mediaBytes: plan.mediaBytes + next.mediaBytes,
            }
          : next;
      }
      t.commit();
      t.step('写入歌曲库并移除 ' + plan.removedKeys.length + ' 个文件');
      await applyDeletion(plan, ids);
      return plan;
    } finally {
      deletionBusy = false;
      flushSave();
    }
  });
}
/** 6.13.0 管理 → 删除: several whole songs at once, in the task terminal. */
function deleteSongsModal(songs, done) {
  if (!mutationAllowed() || !songs.length) return;
  const bytes = songs.reduce(
    (n, item) => n + DCMedia.keysOf(item).reduce((m, k) => m + (DCMedia.meta(assets.get(k))?.size || 0), 0),
    0,
  );
  openModal(
    header('删除 ' + songs.length + ' 首歌曲') +
      `<div class="modal-content"><p class="modal-copy">将删除下列歌曲的全部难度、音乐、图片与备份副本，约 ${(bytes / 1048576).toFixed(1)} MB。此操作不能撤销，不影响官方商店、背包与账号。</p><ul class="delete-list">${songs
        .slice(0, 40)
        .map((s) => `<li>${esc(s.song.title || '未命名歌曲')}<small>${s.charts.length} 个难度</small></li>`)
        .join(
          '',
        )}${songs.length > 40 ? `<li>…另外 ${songs.length - 40} 首</li>` : ''}</ul><button type="button" id="deleteManyBackup">先导出这些歌曲作备份…</button><label class="check-line"><input id="deleteManySaved" type="checkbox"> 我已保存需要的内容，了解删除后不能撤销。</label><div class="modal-actions"><button data-close>取消</button><button id="deleteManyConfirm" class="danger-text" disabled>删除 ${songs.length} 首</button></div></div>`,
  );
  $('deleteManySaved').onchange = () => ($('deleteManyConfirm').disabled = !$('deleteManySaved').checked);
  $('deleteManyBackup').onclick = () => exportModal(songs);
  $('deleteManyConfirm').onclick = async () => {
    if (!$('deleteManySaved').checked || !mutationAllowed()) return;
    $('modal').close();
    const ids = songs.map((s) => s.id).filter((id) => session.songs.some((s) => s.id === id));
    const result = await deleteSongsNow(ids);
    if (result.ok) {
      toast(
        '已删除 ' +
          ids.length +
          ' 首歌曲' +
          (result.value.mediaBytes
            ? ' · 移除媒体约 ' + (result.value.mediaBytes / 1048576).toFixed(1) + ' MB'
            : ''),
      );
      done?.();
      window.DCPages?.refresh();
    }
  };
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
    changed();
  };
}
